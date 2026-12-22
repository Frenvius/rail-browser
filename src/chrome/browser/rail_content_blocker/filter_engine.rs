use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use adblock::resources::{MimeType, Resource, ResourceType};
use adblock::url_parser::{set_domain_resolver, ResolvesDomain};
use adblock::Engine;
use base64::prelude::{Engine as _, BASE64_STANDARD};
use cxx::{CxxString, CxxVector};
use std::collections::HashSet;

const RULES_VERSION: &str = include_str!("rules/version.txt");
const RAIL_RULES: &str = include_str!("rules/rail.txt");
const RAIL_ALIASES: &str = include_str!("rules/aliases.txt");
const SHARED_SCRIPT: &str = "shared.js";

macro_rules! rail_scripts {
    ($($name:literal),+ $(,)?) => {
        [$(($name, include_str!(concat!("rules/", $name, ".js")))),+]
    };
}

const RAIL_SCRIPTS: &[(&str, &str)] = &rail_scripts![
    "abort_current_script",
    "abort_on_property_read",
    "abort_on_property_write",
    "abort_on_stack_trace",
    "adjust_set_interval",
    "adjust_set_timeout",
    "close_window",
    "disable_newtab_links",
    "href_sanitizer",
    "json_prune",
    "json_prune_fetch_response",
    "json_prune_xhr_response",
    "m3u_prune",
    "prevent_add_event_listener",
    "prevent_eval_if",
    "prevent_fetch",
    "prevent_inner_html",
    "prevent_refresh",
    "prevent_request_animation_frame",
    "prevent_set_interval",
    "prevent_set_timeout",
    "prevent_window_open",
    "prevent_xhr",
    "remove_attr",
    "remove_class",
    "remove_cookie",
    "remove_node_text",
    "request_without_ads",
    "set_attr",
    "set_constant",
    "set_cookie",
    "set_cookie_reload",
    "set_local_storage_item",
    "set_session_storage_item",
    "shared",
    "spoof_css",
    "xml_prune",
];

const PROCEDURAL_OPERATORS: &[&str] = &[
    ":-abp-",
    ":contains(",
    ":has-text(",
    ":if(",
    ":if-not(",
    ":matches-attr(",
    ":matches-css(",
    ":matches-css-after(",
    ":matches-css-before(",
    ":matches-media(",
    ":matches-path(",
    ":min-text-length(",
    ":nth-ancestor(",
    ":others(",
    ":upward(",
    ":watch-attr(",
    ":xpath(",
];

macro_rules! rail_replacements {
    ($($name:literal),+ $(,)?) => {
        [$(($name, include_bytes!(concat!("rules/replacements/", $name)) as &[u8])),+]
    };
}

const RAIL_REPLACEMENTS: &[(&str, &[u8])] = &rail_replacements![
    "1x1.gif",
    "2x2.png",
    "32x32.png",
    "amazon_apstag.js",
    "chartbeat.js",
    "fingerprint2.js",
    "google-analytics_analytics.js",
    "google-ima.js",
    "googlesyndication_adsbygoogle.js",
    "googletagmanager_gtm.js",
    "googletagservices_gpt.js",
    "nofab.js",
    "noop-0.1s.mp3",
    "noop-1s.mp4",
    "noop-vmap1.0.xml",
    "noop.css",
    "noop.html",
    "noop.js",
    "noop.json",
    "noop.txt",
    "noopvast-2.0.xml",
    "noopvast-3.0.xml",
    "noopvast-4.0.xml",
    "prebid-ads.js",
];

const POPUP_OPTION: &str = "popup";
const TYPE_OPTIONS: &[&str] = &[
    "beacon",
    "css",
    "doc",
    "document",
    "font",
    "frame",
    "image",
    "media",
    "object",
    "other",
    "ping",
    "script",
    "stylesheet",
    "subdocument",
    "websocket",
    "xhr",
    "xmlhttprequest",
];

#[cxx::bridge(namespace = "rail")]
mod ffi {
    unsafe extern "C++" {
        include!("chrome/browser/rail_content_blocker/domain_resolver.h");

        fn RegistrableDomainOffset(host: &str) -> usize;
        fn IsPublicSuffix(domain: &str) -> bool;
    }

    struct NetworkRequest<'a> {
        url: &'a str,
        host: &'a str,
        source_host: &'a str,
        resource_type: &'a str,
        method: &'a str,
        third_party: bool,
    }

    struct RailScript {
        name: String,
        source: String,
    }

    struct RailReplacement {
        name: String,
        content: String,
    }

    struct RailRules {
        version: i32,
        filters: String,
        aliases: String,
        scripts: Vec<RailScript>,
        replacements: Vec<RailReplacement>,
    }

    struct RustDecision {
        blocked: bool,
        replacement: String,
    }

    struct RustPageRules {
        style_sheet: String,
        procedural_selectors: Vec<String>,
        actions: Vec<String>,
        exceptions: Vec<String>,
        script: String,
        uses_generic_rules: bool,
    }

    extern "Rust" {
        type RustFilterEngine;

        fn built_in_rules() -> RailRules;
        fn build_filter_engine(
            lists: &CxxVector<CxxString>,
            rail_rules: &RailRules,
        ) -> Box<RustFilterEngine>;
        fn check(self: &RustFilterEngine, request: &NetworkRequest) -> RustDecision;
        fn blocks_popup(self: &RustFilterEngine, request: &NetworkRequest) -> bool;
        fn page_rules(self: &RustFilterEngine, url: &str) -> RustPageRules;
        fn hidden_style_sheet(
            self: &RustFilterEngine,
            classes: &CxxVector<CxxString>,
            ids: &CxxVector<CxxString>,
            exceptions: &CxxVector<CxxString>,
        ) -> String;
    }
}

struct ChromiumDomainResolver;

impl ResolvesDomain for ChromiumDomainResolver {
    fn get_host_domain(&self, host: &str) -> (usize, usize) {
        (ffi::RegistrableDomainOffset(host), host.len())
    }

    fn is_public_suffix(&self, domain: &str) -> bool {
        ffi::IsPublicSuffix(domain)
    }
}

pub struct RustFilterEngine {
    engine: Engine,
    popups: Engine,
}

fn built_in_rules() -> ffi::RailRules {
    ffi::RailRules {
        version: RULES_VERSION.trim().parse().expect("rules/version.txt is not a number"),
        filters: RAIL_RULES.to_string(),
        aliases: RAIL_ALIASES.to_string(),
        scripts: RAIL_SCRIPTS
            .iter()
            .map(|(name, source)| ffi::RailScript {
                name: format!("{}.js", name.replace('_', "-")),
                source: source.to_string(),
            })
            .collect(),
        replacements: RAIL_REPLACEMENTS
            .iter()
            .map(|(name, content)| ffi::RailReplacement {
                name: name.to_string(),
                content: BASE64_STANDARD.encode(content),
            })
            .collect(),
    }
}

fn aliases_of<'a>(name: &str, aliases: &'a str) -> impl Iterator<Item = &'a str> {
    aliases
        .lines()
        .map(str::split_whitespace)
        .find_map(|mut words| (words.next()? == name).then_some(words))
        .into_iter()
        .flatten()
}

fn scriptlet(script: &ffi::RailScript, aliases: &str) -> Resource {
    let is_shared = script.name == SHARED_SCRIPT;
    Resource {
        name: script.name.clone(),
        aliases: aliases_of(script.name.trim_end_matches(".js"), aliases)
            .map(|alias| format!("{alias}.js"))
            .collect(),
        kind: ResourceType::Mime(if is_shared {
            MimeType::FnJavascript
        } else {
            MimeType::ApplicationJavascript
        }),
        content: BASE64_STANDARD.encode(&script.source),
        dependencies: if is_shared { vec![] } else { vec![SHARED_SCRIPT.to_string()] },
        permission: Default::default(),
    }
}

fn replacement(replacement: &ffi::RailReplacement, aliases: &str) -> Resource {
    Resource {
        name: replacement.name.clone(),
        aliases: aliases_of(&replacement.name, aliases).map(str::to_string).collect(),
        kind: ResourceType::Mime(MimeType::from_extension(&replacement.name)),
        content: replacement.content.clone(),
        dependencies: vec![],
        permission: Default::default(),
    }
}

struct SplitRules {
    network: String,
    popups: String,
}

fn split_popup_rules(list: &str) -> SplitRules {
    let mut rules = SplitRules { network: String::with_capacity(list.len()), popups: String::new() };
    let add = |target: &mut String, pattern: &str, options: &[String]| {
        target.push_str(pattern);
        if !options.is_empty() {
            target.push('$');
            target.push_str(&options.join(","));
        }
        target.push('\n');
    };
    for line in list.lines() {
        let line = line.trim();
        let Some((pattern, options)) = popup_options(line) else {
            rules.network.push_str(line);
            rules.network.push('\n');
            continue;
        };
        let has_popup = options.iter().any(|option| option == POPUP_OPTION);
        let is_type = |option: &String| TYPE_OPTIONS.contains(&option.trim_start_matches('~'));
        let network: Vec<String> = options
            .iter()
            .filter(|option| option.trim_start_matches('~') != POPUP_OPTION)
            .cloned()
            .collect();
        if !has_popup || network.iter().any(is_type) {
            add(&mut rules.network, pattern, &network);
        }
        if has_popup {
            let mut popup: Vec<String> = network
                .into_iter()
                .filter(|option| !is_type(option) && !option.starts_with("redirect") && !option.starts_with("rewrite"))
                .collect();
            popup.push("document".to_string());
            add(&mut rules.popups, pattern, &popup);
        }
    }
    rules
}

fn popup_options(line: &str) -> Option<(&str, Vec<String>)> {
    if line.starts_with('!') || !line.contains(POPUP_OPTION) {
        return None;
    }
    let (pattern, options) = line.rsplit_once('$')?;
    if pattern.contains("##") || pattern.contains("#@#") {
        return None;
    }
    let options: Vec<String> = options.split(',').map(|option| option.trim().to_string()).collect();
    options
        .iter()
        .any(|option| option.trim_start_matches('~') == POPUP_OPTION)
        .then_some((pattern, options))
}

fn to_request(request: &ffi::NetworkRequest) -> Request {
    Request::preparsed(
        request.url,
        request.host,
        request.source_host,
        request.resource_type,
        request.third_party,
        request.method,
    )
}

fn build_filter_engine(
    lists: &CxxVector<CxxString>,
    rail_rules: &ffi::RailRules,
) -> Box<RustFilterEngine> {
    let _ = set_domain_resolver(Box::new(ChromiumDomainResolver));
    let mut filters = FilterSet::new(false);
    let mut popup_filters = FilterSet::new(false);
    for list in lists {
        let rules = split_popup_rules(&list.to_string_lossy());
        filters.add_filter_list(rules.network, ParseOptions::default());
        popup_filters.add_filter_list(rules.popups, ParseOptions::default());
    }
    filters.add_filter_list(rail_rules.filters.clone(), ParseOptions::default());
    let mut engine = Engine::new_with_filter_set(filters);
    engine.use_resources(
        rail_rules
            .scripts
            .iter()
            .map(|script| scriptlet(script, &rail_rules.aliases))
            .chain(
                rail_rules
                    .replacements
                    .iter()
                    .map(|content| replacement(content, &rail_rules.aliases)),
            ),
    );
    Box::new(RustFilterEngine { engine, popups: Engine::new_with_filter_set(popup_filters) })
}

impl RustFilterEngine {
    fn check(&self, request: &ffi::NetworkRequest) -> ffi::RustDecision {
        let result = self.engine.check_network_request(&to_request(request));
        ffi::RustDecision {
            blocked: result.should_block(),
            replacement: result.redirect.unwrap_or_default(),
        }
    }

    fn blocks_popup(&self, request: &ffi::NetworkRequest) -> bool {
        self.popups.check_network_request(&to_request(request)).should_block()
    }

    fn page_rules(&self, url: &str) -> ffi::RustPageRules {
        let resources = self.engine.url_cosmetic_resources(url);
        let (procedural_selectors, plain): (Vec<String>, Vec<String>) =
            resources.hide_selectors.into_iter().partition(|selector| is_procedural(selector));
        ffi::RustPageRules {
            style_sheet: hiding_style_sheet(plain.iter()),
            procedural_selectors,
            actions: resources.procedural_actions.into_iter().collect(),
            exceptions: resources.exceptions.into_iter().collect(),
            script: isolated(resources.injected_script),
            uses_generic_rules: !resources.generichide,
        }
    }

    fn hidden_style_sheet(
        &self,
        classes: &CxxVector<CxxString>,
        ids: &CxxVector<CxxString>,
        exceptions: &CxxVector<CxxString>,
    ) -> String {
        let exceptions: HashSet<String> =
            exceptions.iter().map(|selector| selector.to_string_lossy().into_owned()).collect();
        let selectors = self.engine.hidden_class_id_selectors(
            classes.iter().map(CxxString::to_string_lossy),
            ids.iter().map(CxxString::to_string_lossy),
            &exceptions,
        );
        hiding_style_sheet(selectors.iter().filter(|selector| !is_procedural(selector)))
    }
}

fn isolated(script: String) -> String {
    if script.is_empty() {
        return script;
    }
    format!("(() => {{\n{script}\n}})();")
}

fn is_procedural(selector: &str) -> bool {
    selector.contains(':')
        && PROCEDURAL_OPERATORS.iter().any(|operator| selector.contains(operator))
}

fn hiding_style_sheet<'a>(selectors: impl Iterator<Item = &'a String>) -> String {
    let mut sheet = String::new();
    for selector in selectors.filter(|selector| is_self_contained(selector)) {
        sheet.push_str(selector);
        sheet.push_str("{display:none!important}\n");
    }
    sheet
}

fn is_self_contained(selector: &str) -> bool {
    let mut closers = vec![];
    let mut quote = None;
    let mut characters = selector.chars().peekable();
    while let Some(character) = characters.next() {
        match (character, quote) {
            ('\n' | '\r' | '\x0c', _) => return false,
            ('\\', _) => {
                if characters.next().is_none() {
                    return false;
                }
            }
            (_, Some(open)) => {
                if character == open {
                    quote = None;
                }
            }
            ('"' | '\'', None) => quote = Some(character),
            ('(', None) => closers.push(')'),
            ('[', None) => closers.push(']'),
            (')' | ']', None) => {
                if closers.pop() != Some(character) {
                    return false;
                }
            }
            ('{' | '}' | ';' | '@', None) => return false,
            ('/', None) if characters.peek() == Some(&'*') => return false,
            _ => {}
        }
    }
    quote.is_none() && closers.is_empty() && !selector.is_empty()
}
