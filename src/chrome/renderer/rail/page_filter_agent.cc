#include "chrome/renderer/rail/page_filter_agent.h"

#include <utility>

#include "base/functional/bind.h"
#include "chrome/common/chrome_isolated_world_ids.h"
#include "chrome/grit/renderer_resources.h"
#include "content/public/renderer/render_frame.h"
#include "gin/converter.h"
#include "gin/dictionary.h"
#include "gin/function_template.h"
#include "third_party/blink/public/platform/scheduler/web_agent_group_scheduler.h"
#include "third_party/blink/public/platform/web_string.h"
#include "third_party/blink/public/web/web_css_origin.h"
#include "third_party/blink/public/web/web_document.h"
#include "third_party/blink/public/web/web_element.h"
#include "third_party/blink/public/web/web_local_frame.h"
#include "third_party/blink/public/web/web_script_source.h"
#include "ui/base/resource/resource_bundle.h"
#include "v8/include/v8-context.h"
#include "v8/include/v8-function.h"
#include "v8/include/v8-microtask-queue.h"

namespace rail {

namespace {

constexpr char kBridgeName[] = "railPageFilter";

template <typename Signature>
v8::Local<v8::Function> ToFunction(v8::Local<v8::Context> context,
                                   base::RepeatingCallback<Signature> target) {
  return gin::CreateFunctionTemplate(v8::Isolate::GetCurrent(),
                                     std::move(target))
      ->GetFunction(context)
      .ToLocalChecked();
}

}

PageFilterAgent::PageFilterAgent(content::RenderFrame* render_frame,
                                 blink::AssociatedInterfaceRegistry* registry)
    : content::RenderFrameObserver(render_frame),
      content::RenderFrameObserverTracker<PageFilterAgent>(render_frame) {
  registry->AddInterface<mojom::PageFilter>(
      base::BindRepeating(&PageFilterAgent::Bind, base::Unretained(this)));
}

PageFilterAgent::~PageFilterAgent() = default;

void PageFilterAgent::RunAtDocumentStart(content::RenderFrame* render_frame) {
  PageFilterAgent* agent = Get(render_frame);
  if (agent && agent->rules_) {
    agent->FilterDocument();
  }
}

void PageFilterAgent::OnDestruct() {
  delete this;
}

void PageFilterAgent::ReadyToCommitNavigation(
    blink::WebDocumentLoader* document_loader) {
  Activate(std::move(next_rules_), std::move(next_host_));
}

void PageFilterAgent::PrepareRules(
    mojom::PageRulesPtr rules,
    mojo::PendingRemote<mojom::PageFilterHost> host) {
  next_rules_ = std::move(rules);
  next_host_ = std::move(host);
}

void PageFilterAgent::ApplyRules(
    mojom::PageRulesPtr rules,
    mojo::PendingRemote<mojom::PageFilterHost> host) {
  Activate(std::move(rules), std::move(host));
  if (!render_frame()
           ->GetWebFrame()
           ->GetDocument()
           .DocumentElement()
           .IsNull()) {
    FilterDocument();
  }
}

void PageFilterAgent::Bind(
    mojo::PendingAssociatedReceiver<mojom::PageFilter> receiver) {
  receiver_.reset();
  receiver_.Bind(std::move(receiver));
}

void PageFilterAgent::Activate(
    mojom::PageRulesPtr rules,
    mojo::PendingRemote<mojom::PageFilterHost> host) {
  document_weak_factory_.InvalidateWeakPtrs();
  host_.reset();
  rules_ = std::move(rules);
  if (host) {
    host_.Bind(std::move(host));
  }
}

void PageFilterAgent::FilterDocument() {
  const mojom::PageRulesPtr rules = std::move(rules_);
  AddStyle(rules->style_sheet);
  if (rules->uses_generic_rules || !rules->procedural_selectors.empty() ||
      !rules->actions.empty()) {
    StartWatching(*rules);
  }
  if (!rules->script.empty()) {
    render_frame()->GetWebFrame()->ExecuteScript(
        blink::WebScriptSource(blink::WebString::FromUtf8(rules->script)));
  }
}

void PageFilterAgent::StartWatching(const mojom::PageRules& rules) {
  blink::WebLocalFrame* frame = render_frame()->GetWebFrame();
  v8::Isolate* isolate = frame->GetAgentGroupScheduler()->Isolate();
  v8::HandleScope handles(isolate);
  v8::Local<v8::Context> context = frame->GetScriptContextFromWorldId(
      isolate, ISOLATED_WORLD_ID_CHROME_INTERNAL);
  if (context.IsEmpty()) {
    return;
  }
  {
    v8::MicrotasksScope microtasks(isolate, context->GetMicrotaskQueue(),
                                   v8::MicrotasksScope::kDoNotRunMicrotasks);
    v8::Context::Scope scope(context);
    const base::WeakPtr<PageFilterAgent> agent =
        document_weak_factory_.GetWeakPtr();
    gin::Dictionary bridge = gin::Dictionary::CreateEmpty(isolate);
    bridge.Set("usesGenericRules", rules.uses_generic_rules);
    bridge.Set("proceduralSelectors", rules.procedural_selectors);
    bridge.Set("actions", rules.actions);
    bridge.Set("addStyle",
               ToFunction(context, base::BindRepeating(
                                       &PageFilterAgent::AddStyle, agent)));
    bridge.Set(
        "findHiddenElements",
        ToFunction(context, base::BindRepeating(
                                &PageFilterAgent::FindHiddenElements, agent)));
    context->Global()
        ->Set(context, gin::StringToV8(isolate, kBridgeName),
              gin::ConvertToV8(isolate, bridge))
        .Check();
  }
  frame->ExecuteScriptInIsolatedWorld(
      ISOLATED_WORLD_ID_CHROME_INTERNAL,
      blink::WebScriptSource(blink::WebString::FromUtf8(
          ui::ResourceBundle::GetSharedInstance().LoadDataResourceString(
              IDR_RAIL_PAGE_FILTER_JS))),
      blink::BackForwardCacheAware::kAllow);
}

void PageFilterAgent::FindHiddenElements(
    const std::vector<std::string>& classes,
    const std::vector<std::string>& ids) {
  if (host_) {
    host_->FindHiddenElements(
        classes, ids,
        base::BindOnce(&PageFilterAgent::AddStyle,
                       document_weak_factory_.GetWeakPtr()));
  }
}

void PageFilterAgent::AddStyle(const std::string& style_sheet) {
  if (!style_sheet.empty()) {
    render_frame()->GetWebFrame()->GetDocument().InsertStyleSheet(
        blink::WebString::FromUtf8(style_sheet), nullptr,
        blink::WebCssOrigin::kUser, blink::BackForwardCacheAware::kAllow);
  }
}

}
