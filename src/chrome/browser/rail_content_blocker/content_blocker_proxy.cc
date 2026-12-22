#include "chrome/browser/rail_content_blocker/content_blocker_proxy.h"

#include <algorithm>
#include <array>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/byte_size.h"
#include "base/containers/span.h"
#include "base/functional/bind.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/self_deleting.h"
#include "base/memory/weak_ptr.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/rail_content_blocker/content_blocker.h"
#include "chrome/browser/rail_content_blocker/page_block_counter.h"
#include "content/public/browser/global_routing_id.h"
#include "content/public/browser/render_frame_host.h"
#include "extensions/browser/extension_registry.h"
#include "mojo/public/cpp/base/big_buffer.h"
#include "mojo/public/cpp/bindings/remote.h"
#include "mojo/public/cpp/bindings/self_owned_receiver.h"
#include "mojo/public/cpp/system/data_pipe.h"
#include "net/base/data_url.h"
#include "net/base/isolation_info.h"
#include "net/base/net_errors.h"
#include "net/http/http_request_headers.h"
#include "net/http/http_response_headers.h"
#include "net/url_request/redirect_info.h"
#include "services/network/public/cpp/resource_request.h"
#include "services/network/public/cpp/self_deleting_url_loader_factory.h"
#include "services/network/public/cpp/url_loader_completion_status.h"
#include "services/network/public/cpp/url_loader_factory_builder.h"
#include "services/network/public/mojom/early_hints.mojom.h"
#include "services/network/public/mojom/fetch_api.mojom.h"
#include "services/network/public/mojom/http_raw_headers.mojom.h"
#include "services/network/public/mojom/url_loader.mojom.h"
#include "services/network/public/mojom/url_loader_factory.mojom.h"
#include "services/network/public/mojom/url_response_head.mojom.h"
#include "third_party/blink/public/mojom/loader/resource_load_info.mojom-shared.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace rail {

namespace {

constexpr auto kUblockOriginIds = std::to_array<std::string_view>({
    "fkgkibajhfbepljeaefdnfnegdcjomkh",
    "cjpalhdlnbpafiamejdnhcphjbkeiagm",
    "ddkjiahejlhfcafbddmgiahcphecmpfh",
});

struct BlockingScope {
  base::WeakPtr<Profile> profile;
  std::optional<url::Origin> top_frame;
  content::GlobalRenderFrameHostId main_frame;
};

struct PendingRequest {
  mojo::PendingReceiver<network::mojom::URLLoader> loader;
  int32_t request_id;
  uint32_t options;
  network::ResourceRequest request;
  mojo::PendingRemote<network::mojom::URLLoaderClient> client;
  net::MutableNetworkTrafficAnnotationTag traffic_annotation;
};

bool IsWebOrigin(const url::Origin& origin) {
  return origin.scheme() == url::kHttpScheme ||
         origin.scheme() == url::kHttpsScheme;
}

bool IsMainFrameLoad(const network::ResourceRequest& request) {
  using blink::mojom::ResourceType;
  const auto type = static_cast<ResourceType>(request.resource_type);
  return type == ResourceType::kMainFrame ||
         type == ResourceType::kNavigationPreloadMainFrame;
}

url::Origin SourceOf(const url::Origin& initiator) {
  return url::Origin::Create(
      initiator.GetTupleOrPrecursorTupleIfOpaque().GetURL());
}

BlockingDecision Check(const BlockingScope& scope,
                       const network::ResourceRequest& request) {
  if (!ContentBlocker::Get().enabled() || !scope.profile ||
      !request.url.SchemeIsHTTPOrHTTPS() || !request.request_initiator ||
      IsMainFrameLoad(request)) {
    return {};
  }
  const url::Origin source = SourceOf(*request.request_initiator);
  if (!IsWebOrigin(source)) {
    return {};
  }
  BlockingDecision decision = ContentBlocker::Get().Check(request, source);
  return decision.blocked &&
                 IsFilteringActive(scope.profile.get(),
                                   scope.top_frame.value_or(source).host())
             ? decision
             : BlockingDecision();
}

network::mojom::FetchResponseType ResponseTypeFor(
    const network::ResourceRequest& request) {
  using network::mojom::FetchResponseType;
  using network::mojom::RequestMode;
  if (request.mode == RequestMode::kNavigate ||
      request.request_initiator->IsSameOriginWith(request.url)) {
    return FetchResponseType::kBasic;
  }
  return request.mode == RequestMode::kNoCors ? FetchResponseType::kOpaque
                                              : FetchResponseType::kCors;
}

bool Replace(const network::ResourceRequest& request,
             const std::string& replacement,
             network::mojom::URLLoaderClient& client) {
  std::string mime_type;
  std::string charset;
  std::string content;
  mojo::ScopedDataPipeProducerHandle producer;
  mojo::ScopedDataPipeConsumerHandle consumer;
  if (!net::DataURL::Parse(GURL(replacement), &mime_type, &charset, &content) ||
      mojo::CreateDataPipe(std::max<size_t>(content.size(), 1), producer,
                           consumer) != MOJO_RESULT_OK ||
      (!content.empty() &&
       producer->WriteAllData(base::as_byte_span(content)) != MOJO_RESULT_OK)) {
    return false;
  }
  auto head = network::mojom::URLResponseHead::New();
  head->headers = net::HttpResponseHeaders::TryToCreate("HTTP/1.1 200 OK");
  head->headers->SetHeader("Content-Type", mime_type);
  head->mime_type = mime_type;
  head->content_length = content.size();
  head->response_type = ResponseTypeFor(request);
  client.OnReceiveResponse(std::move(head), std::move(consumer), std::nullopt);
  network::URLLoaderCompletionStatus status(net::OK);
  status.decoded_body_length = base::ByteSize(content.size());
  client.OnComplete(status);
  return true;
}

void Block(const BlockingScope& scope,
           const network::ResourceRequest& request,
           const BlockingDecision& decision,
           network::mojom::URLLoaderClient& client) {
  PageBlockCounter::Record(scope.main_frame);
  if (!decision.replacement.empty() &&
      Replace(request, decision.replacement, client)) {
    return;
  }
  network::URLLoaderCompletionStatus status(net::ERR_BLOCKED_BY_CLIENT);
  status.should_collapse_initiator = true;
  client.OnComplete(status);
}

class RedirectFilter : public network::mojom::URLLoaderClient {
 public:
  RedirectFilter(BlockingScope scope,
                 network::ResourceRequest request,
                 mojo::PendingRemote<network::mojom::URLLoaderClient> client)
      : scope_(std::move(scope)),
        request_(std::move(request)),
        client_(std::move(client)) {}
  RedirectFilter(const RedirectFilter&) = delete;
  RedirectFilter& operator=(const RedirectFilter&) = delete;
  ~RedirectFilter() override = default;

  void OnReceiveEarlyHints(network::mojom::EarlyHintsPtr hints) override {
    client_->OnReceiveEarlyHints(std::move(hints));
  }

  void OnReceiveResponse(
      network::mojom::URLResponseHeadPtr head,
      mojo::ScopedDataPipeConsumerHandle body,
      std::optional<mojo_base::BigBuffer> cached_metadata) override {
    client_->OnReceiveResponse(std::move(head), std::move(body),
                               std::move(cached_metadata));
  }

  void OnReceiveRedirect(const net::RedirectInfo& redirect,
                         network::mojom::URLResponseHeadPtr head) override {
    request_.url = redirect.new_url;
    request_.method = redirect.new_method;
    if (const BlockingDecision decision = Check(scope_, request_);
        decision.blocked) {
      blocked_ = true;
      Block(scope_, request_, decision, *client_);
      return;
    }
    client_->OnReceiveRedirect(redirect, std::move(head));
  }

  void OnUploadProgress(int64_t position,
                        int64_t total,
                        OnUploadProgressCallback callback) override {
    client_->OnUploadProgress(position, total, std::move(callback));
  }

  void OnTransferSizeUpdated(int32_t difference) override {
    client_->OnTransferSizeUpdated(difference);
  }

  void OnComplete(const network::URLLoaderCompletionStatus& status) override {
    if (!blocked_) {
      client_->OnComplete(status);
    }
  }

 private:
  const BlockingScope scope_;
  network::ResourceRequest request_;
  mojo::Remote<network::mojom::URLLoaderClient> client_;
  bool blocked_ = false;
};

mojo::PendingRemote<network::mojom::URLLoaderClient> FilterRedirects(
    const BlockingScope& scope,
    const network::ResourceRequest& request,
    mojo::PendingRemote<network::mojom::URLLoaderClient> client) {
  mojo::PendingRemote<network::mojom::URLLoaderClient> filtered;
  mojo::MakeSelfOwnedReceiver(
      std::make_unique<RedirectFilter>(scope, request, std::move(client)),
      filtered.InitWithNewPipeAndPassReceiver());
  return filtered;
}

void Forward(network::mojom::URLLoaderFactory* target,
             const BlockingScope& scope,
             PendingRequest pending) {
  if (const BlockingDecision decision = Check(scope, pending.request);
      decision.blocked) {
    mojo::Remote<network::mojom::URLLoaderClient> client(
        std::move(pending.client));
    Block(scope, pending.request, decision, *client);
    return;
  }
  if (!IsMainFrameLoad(pending.request)) {
    pending.client =
        FilterRedirects(scope, pending.request, std::move(pending.client));
  }
  target->CreateLoaderAndStart(
      std::move(pending.loader), pending.request_id, pending.options,
      pending.request, std::move(pending.client), pending.traffic_annotation);
}

class ContentBlockerProxy : public network::SelfDeletingURLLoaderFactory {
 public:
  ContentBlockerProxy(
      mojo::PendingReceiver<network::mojom::URLLoaderFactory> receiver,
      mojo::PendingRemote<network::mojom::URLLoaderFactory> target,
      BlockingScope scope,
      base::SelfDeletingPassKey pass_key)
      : network::SelfDeletingURLLoaderFactory(std::move(receiver), pass_key),
        target_(std::move(target)),
        scope_(std::move(scope)) {
    target_.set_disconnect_handler(
        base::BindOnce(&ContentBlockerProxy::DisconnectReceiversAndDestroy,
                       base::Unretained(this)));
  }

  ContentBlockerProxy(const ContentBlockerProxy&) = delete;
  ContentBlockerProxy& operator=(const ContentBlockerProxy&) = delete;

  void CreateLoaderAndStart(
      mojo::PendingReceiver<network::mojom::URLLoader> loader,
      int32_t request_id,
      uint32_t options,
      const network::ResourceRequest& request,
      mojo::PendingRemote<network::mojom::URLLoaderClient> client,
      const net::MutableNetworkTrafficAnnotationTag& traffic_annotation)
      override {
    PendingRequest pending{std::move(loader), request_id,
                           options,           request,
                           std::move(client), traffic_annotation};
    if (ContentBlocker::Get().is_ready()) {
      Forward(target_.get(), scope_, std::move(pending));
      return;
    }
    mojo::Remote<network::mojom::URLLoaderFactory> target;
    target_->Clone(target.BindNewPipeAndPassReceiver());
    ContentBlocker::Get().RunWhenReady(base::BindOnce(
        [](mojo::Remote<network::mojom::URLLoaderFactory> target,
           const BlockingScope& scope, PendingRequest pending) {
          Forward(target.get(), scope, std::move(pending));
        },
        std::move(target), scope_, std::move(pending)));
  }

 private:
  ~ContentBlockerProxy() override = default;

  mojo::Remote<network::mojom::URLLoaderFactory> target_;
  const BlockingScope scope_;
};

std::string SiteOf(content::RenderFrameHost& frame) {
  return SourceOf(frame.GetOutermostMainFrame()->GetLastCommittedOrigin())
      .host();
}

std::optional<url::Origin> TopFrameOrigin(
    content::RenderFrameHost* frame,
    const net::IsolationInfo& isolation_info) {
  if (isolation_info.top_frame_origin()) {
    return isolation_info.top_frame_origin();
  }
  if (frame) {
    return frame->GetOutermostMainFrame()->GetLastCommittedOrigin();
  }
  return std::nullopt;
}

}

bool HasUblockOrigin(Profile* profile) {
  const extensions::ExtensionSet& enabled =
      extensions::ExtensionRegistry::Get(profile)->enabled_extensions();
  for (std::string_view id : kUblockOriginIds) {
    if (enabled.Contains(std::string(id))) {
      return true;
    }
  }
  return false;
}

bool IsFilteringActive(Profile* profile, std::string_view site) {
  return ContentBlocker::Get().enabled() &&
         !ContentBlocker::Get().IsSiteAllowed(site) &&
         !HasUblockOrigin(profile);
}

bool ShouldFilterWebSockets(content::RenderFrameHost* frame) {
  return frame && IsWebOrigin(SourceOf(frame->GetLastCommittedOrigin())) &&
         IsFilteringActive(
             Profile::FromBrowserContext(frame->GetBrowserContext()),
             SiteOf(*frame));
}

bool ShouldBlockSocket(content::RenderFrameHost* frame, const GURL& url) {
  if (!ShouldFilterWebSockets(frame) ||
      !ContentBlocker::Get().ShouldBlockSocket(
          url, SourceOf(frame->GetLastCommittedOrigin()))) {
    return false;
  }
  PageBlockCounter::Record(frame->GetOutermostMainFrame()->GetGlobalId());
  return true;
}

bool MaybeBlockWebSocket(
    content::RenderFrameHost* frame,
    const GURL& url,
    mojo::PendingRemote<network::mojom::WebSocketHandshakeClient>& client) {
  if (!ShouldBlockSocket(frame, url)) {
    return false;
  }
  mojo::Remote<network::mojom::WebSocketHandshakeClient>(std::move(client))
      ->OnFailure("", net::ERR_BLOCKED_BY_CLIENT, -1);
  return true;
}

void ConnectWebSocket(
    content::ContentBrowserClient::WebSocketFactory factory,
    const GURL& url,
    const std::optional<std::string>& user_agent,
    mojo::PendingRemote<network::mojom::WebSocketHandshakeClient> client,
    content::ContentBrowserClient::WebSocketOptions options) {
  std::vector<network::mojom::HttpHeaderPtr> headers;
  if (user_agent) {
    headers.push_back(network::mojom::HttpHeader::New(
        net::HttpRequestHeaders::kUserAgent, *user_agent));
  }
  std::move(factory).Run(url, std::move(headers), std::move(client),
                         mojo::NullRemote(), std::move(options.header_client));
}

bool MaybeBlockWebTransport(
    content::RenderFrameHost* frame,
    const GURL& url,
    mojo::PendingRemote<network::mojom::WebTransportHandshakeClient>& client,
    content::ContentBrowserClient::WillCreateWebTransportCallback& callback) {
  if (!ShouldBlockSocket(frame, url)) {
    return false;
  }
  auto error = network::mojom::WebTransportError::New();
  error->net_error = net::ERR_BLOCKED_BY_CLIENT;
  std::move(callback).Run(std::move(client), std::move(error));
  return true;
}

void MaybeProxyForContentBlocker(
    content::BrowserContext* browser_context,
    content::RenderFrameHost* frame,
    content::ContentBrowserClient::URLLoaderFactoryType type,
    const net::IsolationInfo& isolation_info,
    network::URLLoaderFactoryBuilder& factory_builder) {
  if (!ContentBlocker::Get().enabled() ||
      type == content::ContentBrowserClient::URLLoaderFactoryType::kDownload) {
    return;
  }
  auto [receiver, target] = factory_builder.Append();
  base::MakeSelfDeleting<ContentBlockerProxy>(
      std::move(receiver), std::move(target),
      BlockingScope{Profile::FromBrowserContext(browser_context)->GetWeakPtr(),
                    TopFrameOrigin(frame, isolation_info),
                    frame ? frame->GetOutermostMainFrame()->GetGlobalId()
                          : content::GlobalRenderFrameHostId()});
}

}
