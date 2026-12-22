use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use adblock::resources::{MimeType, Resource, ResourceType};
use adblock::url_parser::{set_domain_resolver, ResolvesDomain};
use adblock::Engine;
use base64::prelude::{Engine as _, BASE64_STANDARD};
use cxx::{CxxString, CxxVector};
use std::collections::HashSet;

const RAIL_RULES: &str = include_str!("rules/rail.txt");
const PRUNE_JSON: &str = include_str!("rules/prune_json.js");
const REQUEST_WITHOUT_ADS: &str = include_str!("rules/request_without_ads.js");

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

        fn build_filter_engine(lists: &CxxVector<CxxString>) -> Box<RustFilterEngine>;
        fn should_block(self: &RustFilterEngine, request: &NetworkRequest) -> bool;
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
}

fn scriptlet(name: &str, source: &str) -> Resource {
    Resource {
        name: name.to_string(),
        aliases: vec![],
        kind: ResourceType::Mime(MimeType::ApplicationJavascript),
        content: BASE64_STANDARD.encode(source),
        dependencies: vec![],
        permission: Default::default(),
    }
}

fn build_filter_engine(lists: &CxxVector<CxxString>) -> Box<RustFilterEngine> {
    let _ = set_domain_resolver(Box::new(ChromiumDomainResolver));
    let mut filters = FilterSet::new(false);
    for list in lists {
        filters.add_filter_list(list.to_string_lossy().into_owned(), ParseOptions::default());
    }
    filters.add_filter_list(RAIL_RULES.to_string(), ParseOptions::default());
    let mut engine = Engine::new_with_filter_set(filters);
    engine.use_resources([
        scriptlet("prune-json.js", PRUNE_JSON),
        scriptlet("request-without-ads.js", REQUEST_WITHOUT_ADS),
    ]);
    Box::new(RustFilterEngine { engine })
}

impl RustFilterEngine {
    fn should_block(&self, request: &ffi::NetworkRequest) -> bool {
        let request = Request::preparsed(
            request.url,
            request.host,
            request.source_host,
            request.resource_type,
            request.third_party,
            request.method,
        );
        self.engine.check_network_request(&request).should_block()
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
            script: resources.injected_script,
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
