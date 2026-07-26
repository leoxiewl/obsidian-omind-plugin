import { describe, expect, it } from "vitest";
import {
  isOMindMarkdown,
  parseOMindMarkdown,
  serializeOMindMarkdown,
} from "../src/persistence/markdown";

const example = `---
omind: true
omindVersion: 1
---

- 产品规划
  - 用户研究
  - [[产品路线图|路线图]]
    - 第一阶段
`;

describe("OMind Markdown", () => {
  it("recognizes and parses OMind documents", () => {
    expect(isOMindMarkdown(example)).toBe(true);
    const document = parseOMindMarkdown(example);
    expect(document.root.text).toBe("产品规划");
    expect(document.root.children[1]?.text).toBe("[[产品路线图|路线图]]");
  });

  it("round-trips nested lists", () => {
    const first = parseOMindMarkdown(example);
    const serialized = serializeOMindMarkdown(first);
    const second = parseOMindMarkdown(serialized);
    expect(second.root.text).toBe(first.root.text);
    expect(second.root.children.map((node) => node.text)).toEqual(
      first.root.children.map((node) => node.text),
    );
    expect(second.root.children[1]?.children[0]?.text).toBe("第一阶段");
  });

  it("preserves explicit topic line breaks", () => {
    const document = parseOMindMarkdown(`---
omind: true
---

- Root
  First continuation
  Second continuation
  - Child
`);
    expect(document.root.text).toBe("Root\nFirst continuation\nSecond continuation");
    expect(document.root.children[0]?.text).toBe("Child");
    expect(parseOMindMarkdown(serializeOMindMarkdown(document)).root.text).toBe(document.root.text);
  });

  it("keeps empty topics parseable after whitespace trimming", () => {
    const document = parseOMindMarkdown(`---
omind: true
---
- Root
  -
`);
    expect(document.root.children[0]?.text).toBe("");
    expect(() => parseOMindMarkdown(serializeOMindMarkdown(document).trimEnd())).not.toThrow();
  });

  it("rejects multiple top-level roots", () => {
    expect(() =>
      parseOMindMarkdown(`---
omind: true
---
- One
- Two
`),
    ).toThrow(/one top-level root/i);
  });
});
