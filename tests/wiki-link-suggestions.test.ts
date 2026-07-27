import { describe, expect, it } from "vitest";
import {
  findWikiLinkQuery,
  rankWikiLinkCandidates,
} from "../src/links/wiki-link-suggestions";

const files = [
  { basename: "产品路线图", path: "产品/产品路线图.md" },
  { basename: "产品规划", path: "规划/产品规划.md" },
  { basename: "会议记录", path: "团队/会议记录.md" },
  { basename: "路线复盘", path: "复盘/路线复盘.md" },
];

describe("Wiki-link suggestions", () => {
  it("detects the active unclosed wiki-link at the caret", () => {
    expect(findWikiLinkQuery("讨论 [[产品", 7)).toEqual({
      start: 3,
      end: 7,
      query: "产品",
      trigger: "[[",
    });
  });

  it("recognizes Chinese full-width brackets", () => {
    expect(findWikiLinkQuery("讨论 【【路线", 7)).toEqual({
      start: 3,
      end: 7,
      query: "路线",
      trigger: "【【",
    });
    expect(findWikiLinkQuery("【【路线】】", 6)).toBeNull();
  });

  it("ignores closed links and aliases or headings", () => {
    expect(findWikiLinkQuery("[[产品]]", 6)).toBeNull();
    expect(findWikiLinkQuery("[[产品|路线", 7)).toBeNull();
    expect(findWikiLinkQuery("[[产品#阶段", 7)).toBeNull();
  });

  it("shows all files alphabetically for an empty query", () => {
    expect(rankWikiLinkCandidates(files, "", 20)).toHaveLength(files.length);
  });

  it("ranks filename prefix matches ahead of path matches", () => {
    expect(rankWikiLinkCandidates(files, "产品").map((file) => file.basename)).toEqual([
      "产品规划",
      "产品路线图",
    ]);
  });

  it("supports fuzzy ordered-character matching", () => {
    expect(rankWikiLinkCandidates(files, "会记")[0]?.basename).toBe("会议记录");
  });
});
