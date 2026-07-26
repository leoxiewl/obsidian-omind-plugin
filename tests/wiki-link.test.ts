import { describe, expect, it } from "vitest";
import { tokenizeWikiLinks } from "../src/links/wiki-link";

describe("Wiki-link tokenizer", () => {
  it("supports aliases and mixed text", () => {
    expect(tokenizeWikiLinks("讨论 [[产品路线图|路线图]] 与 [[发布#第一阶段]]")).toEqual([
      { type: "text", value: "讨论 " },
      {
        type: "wiki-link",
        raw: "[[产品路线图|路线图]]",
        target: "产品路线图",
        label: "路线图",
      },
      { type: "text", value: " 与 " },
      {
        type: "wiki-link",
        raw: "[[发布#第一阶段]]",
        target: "发布#第一阶段",
        label: "发布#第一阶段",
      },
    ]);
  });
});
