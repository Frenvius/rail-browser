#include "chrome/browser/rail_content_blocker/filter_engine.h"

#include <string>
#include <vector>

#include "chrome/browser/rail_content_blocker/domain_resolver.h"
#include "testing/gtest/include/gtest/gtest.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace rail {

namespace {

bool Blocks(const FilterEngine& engine,
            const char* url,
            const char* source,
            const char* type) {
  return engine.Check(GURL(url), url::Origin::Create(GURL(source)), type, "GET")
      .blocked;
}

bool BlocksPopup(const FilterEngine& engine,
                 const char* url,
                 const char* source) {
  return engine.BlocksPopup(GURL(url), url::Origin::Create(GURL(source)));
}

std::string ReplacementFor(const FilterEngine& engine,
                           const char* url,
                           const char* type) {
  return engine
      .Check(GURL(url), url::Origin::Create(GURL("https://news.test/")), type,
             "GET")
      .replacement;
}

}

TEST(FilterEngineTest, BlocksMatchingHostAndKeepsOthers) {
  const FilterEngine engine({"||ads.example^\n"});
  EXPECT_TRUE(Blocks(engine, "https://cdn.ads.example/a.js",
                     "https://news.test/", "script"));
  EXPECT_FALSE(Blocks(engine, "https://cdn.good.example/a.js",
                      "https://news.test/", "script"));
}

TEST(FilterEngineTest, HonorsExceptionsAcrossLists) {
  const FilterEngine engine(
      {"||ads.example^\n", "@@||ads.example^$domain=news.test\n"});
  EXPECT_FALSE(Blocks(engine, "https://ads.example/a.js", "https://news.test/",
                      "script"));
  EXPECT_TRUE(Blocks(engine, "https://ads.example/a.js", "https://blog.test/",
                     "script"));
}

TEST(FilterEngineTest, HonorsResourceTypeAndThirdParty) {
  const FilterEngine engine({"||tracker.co.uk^$third-party,image\n"});
  EXPECT_TRUE(Blocks(engine, "https://a.tracker.co.uk/p.gif",
                     "https://news.co.uk/", "image"));
  EXPECT_FALSE(Blocks(engine, "https://a.tracker.co.uk/p.gif",
                      "https://news.co.uk/", "script"));
  EXPECT_FALSE(Blocks(engine, "https://a.tracker.co.uk/p.gif",
                      "https://www.tracker.co.uk/", "image"));
}

TEST(FilterEngineTest, SurvivesMalformedLists) {
  const FilterEngine engine(
      {std::string("\xff\xfe\n/[/\n||a^$domain=..|*.|%%|[::1]\n") +
       "example.com##.ad\n||ads.example^\n"});
  EXPECT_TRUE(
      Blocks(engine, "https://ads.example/", "https://news.test/", "image"));
}

TEST(FilterEngineTest, HidesElementsOnTheSitesARuleNames) {
  const FilterEngine engine(
      {"news.test##.sponsored\n###global-ad\n"
       "##a[href^=\"https://ads.example\"]\n"});
  const PageRules news = engine.GetPageRules(GURL("https://www.news.test/a"));
  EXPECT_TRUE(news.style_sheet.contains(".sponsored{display:none!important}"));
  EXPECT_TRUE(news.style_sheet.contains("a[href^=\"https://ads.example\"]{"));
  EXPECT_TRUE(news.uses_generic_rules);
  EXPECT_FALSE(engine.GetPageRules(GURL("https://blog.test/"))
                   .style_sheet.contains(".sponsored"));
  EXPECT_EQ(engine.GetHiddenStyleSheet({"text"}, {"global-ad", "main"}, {}),
            "#global-ad{display:none!important}\n");
}

TEST(FilterEngineTest, HonorsHidingExceptions) {
  const FilterEngine engine(
      {"##.banner\nnews.test#@#.banner\n"
       "@@||quiet.test^$generichide\n"});
  const PageRules news = engine.GetPageRules(GURL("https://news.test/"));
  EXPECT_EQ(engine.GetHiddenStyleSheet({"banner"}, {}, news.exceptions), "");
  EXPECT_FALSE(
      engine.GetPageRules(GURL("https://quiet.test/")).uses_generic_rules);
}

TEST(FilterEngineTest, SeparatesProceduralRulesFromTheStyleSheet) {
  const FilterEngine engine(
      {"news.test#?#.card:has-text(Sponsored)\n"
       "news.test##.card:has(> .ad)\n"
       "news.test##.wall:remove()\n"});
  const PageRules rules = engine.GetPageRules(GURL("https://news.test/"));
  EXPECT_EQ(rules.procedural_selectors,
            std::vector<std::string>({".card:has-text(Sponsored)"}));
  EXPECT_EQ(rules.actions.size(), 1u);
  EXPECT_TRUE(rules.style_sheet.contains(".card:has(> .ad){"));
}

TEST(FilterEngineTest, DropsSelectorsThatWouldBreakTheStyleSheet) {
  const FilterEngine engine(
      {"news.test##.a:not(.b\nnews.test##[x=\"y]\n"
       "news.test##.c/*\nnews.test##.good\n"});
  EXPECT_EQ(engine.GetPageRules(GURL("https://news.test/")).style_sheet,
            ".good{display:none!important}\n");
}

TEST(FilterEngineTest, InjectsTheYouTubeScriptsOnlyThere) {
  const FilterEngine engine({"||ads.example^\n"});
  const std::string script =
      engine.GetPageRules(GURL("https://www.youtube.com/watch?v=a")).script;
  EXPECT_TRUE(script.contains("jsonPrune(\""));
  EXPECT_TRUE(script.contains("requestWithoutAds(\""));
  EXPECT_EQ(engine.GetPageRules(GURL("https://news.test/")).script, "");
}

TEST(FilterEngineTest, RunsTheScriptsAListNames) {
  const FilterEngine engine(
      {"site.test##+js(aopr, adsBlocked)\nsite.test##+js(set, canRunAds, "
       "true)\n"
       "site.test##+js(trusted-set-cookie, a, b)\n"
       "quiet.site.test#@#+js(aopr, adsBlocked)\n"});
  const std::string script =
      engine.GetPageRules(GURL("https://site.test/")).script;
  EXPECT_TRUE(script.starts_with("(() => {"));
  EXPECT_TRUE(script.contains("abortOnPropertyRead(\"adsBlocked\")"));
  EXPECT_TRUE(script.contains("setConstant(\"canRunAds\", \"true\")"));
  EXPECT_TRUE(script.contains("function whenOwnerExists("));
  EXPECT_FALSE(script.contains("trusted"));
  EXPECT_FALSE(engine.GetPageRules(GURL("https://quiet.site.test/"))
                   .script.contains("abortOnPropertyRead(\"adsBlocked\")"));
}

TEST(FilterEngineTest, BlocksWebSockets) {
  const FilterEngine engine({"||ads.example^$websocket\n"});
  EXPECT_TRUE(
      Blocks(engine, "wss://ads.example/s", "https://news.test/", "websocket"));
  EXPECT_FALSE(
      Blocks(engine, "https://ads.example/s", "https://news.test/", "script"));
}

TEST(FilterEngineTest, BlocksPopupsOnlyWithPopupRules) {
  const FilterEngine engine(
      {"||pop.example^$popup\n||both.example^$script,popup,third-party\n"
       "||ads.example^\n/click?$popup,domain=news.test\n"
       "@@||pop.example/ok$popup\n"});
  EXPECT_TRUE(BlocksPopup(engine, "https://pop.example/a", "https://a.test/"));
  EXPECT_FALSE(
      BlocksPopup(engine, "https://pop.example/ok", "https://a.test/"));
  EXPECT_FALSE(BlocksPopup(engine, "https://ads.example/", "https://a.test/"));
  EXPECT_TRUE(
      BlocksPopup(engine, "https://x.test/click?1", "https://news.test/"));
  EXPECT_FALSE(
      BlocksPopup(engine, "https://x.test/click?1", "https://a.test/"));
  EXPECT_TRUE(BlocksPopup(engine, "https://both.example/", "https://a.test/"));
  EXPECT_FALSE(BlocksPopup(engine, "https://both.example/",
                           "https://www.both.example/"));
  EXPECT_TRUE(
      Blocks(engine, "https://both.example/a.js", "https://a.test/", "script"));
  EXPECT_FALSE(
      Blocks(engine, "https://pop.example/a.js", "https://a.test/", "script"));
}

TEST(FilterEngineTest, ReplacesBlockedRequests) {
  const FilterEngine engine(
      {"||ads.example/ima3.js$script,redirect=google-ima.js\n"
       "||ads.example/a.mp4$media,rewrite=abp-resource:blank-mp4\n"
       "||ads.example/x$redirect=noopjs:10\n"
       "*$script,redirect-rule=noop.js,domain=news.test\n"
       "||plain.example^\n||plain.example/gone$redirect=missing\n"});
  EXPECT_TRUE(Blocks(engine, "https://ads.example/ima3.js",
                     "https://news.test/", "script"));
  EXPECT_TRUE(Blocks(engine, "https://ads.example/a.mp4", "https://news.test/",
                     "media"));
  EXPECT_TRUE(ReplacementFor(engine, "https://ads.example/ima3.js", "script")
                  .starts_with("data:application/javascript;base64,"));
  EXPECT_TRUE(ReplacementFor(engine, "https://ads.example/a.mp4", "media")
                  .starts_with("data:video/mp4;base64,"));
  EXPECT_NE(ReplacementFor(engine, "https://ads.example/x", "script"), "");
  EXPECT_NE(ReplacementFor(engine, "https://plain.example/a.js", "script"), "");
  EXPECT_FALSE(Blocks(engine, "https://fine.example/a.js", "https://news.test/",
                      "script"));
  EXPECT_EQ(ReplacementFor(engine, "https://plain.example/gone", "image"), "");
  EXPECT_TRUE(Blocks(engine, "https://plain.example/gone", "https://news.test/",
                     "image"));
}

TEST(DomainResolverTest, UsesPublicSuffixList) {
  EXPECT_EQ(RegistrableDomainOffset("a.b.co.uk"), 2u);
  EXPECT_EQ(RegistrableDomainOffset("127.0.0.1"), 0u);
  EXPECT_TRUE(IsPublicSuffix("co.uk"));
  EXPECT_FALSE(IsPublicSuffix("example.com"));
  EXPECT_FALSE(IsPublicSuffix(""));
}

}
