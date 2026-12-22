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
  return engine.ShouldBlock(GURL(url), url::Origin::Create(GURL(source)), type,
                            "GET");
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
  EXPECT_TRUE(script.contains("pruneJson(\""));
  EXPECT_TRUE(script.contains("requestWithoutAds(\""));
  EXPECT_EQ(engine.GetPageRules(GURL("https://news.test/")).script, "");
}

TEST(FilterEngineTest, BlocksWebSockets) {
  const FilterEngine engine({"||ads.example^$websocket\n"});
  EXPECT_TRUE(
      Blocks(engine, "wss://ads.example/s", "https://news.test/", "websocket"));
  EXPECT_FALSE(
      Blocks(engine, "https://ads.example/s", "https://news.test/", "script"));
}

TEST(DomainResolverTest, UsesPublicSuffixList) {
  EXPECT_EQ(RegistrableDomainOffset("a.b.co.uk"), 2u);
  EXPECT_EQ(RegistrableDomainOffset("127.0.0.1"), 0u);
  EXPECT_TRUE(IsPublicSuffix("co.uk"));
  EXPECT_FALSE(IsPublicSuffix("example.com"));
  EXPECT_FALSE(IsPublicSuffix(""));
}

}
