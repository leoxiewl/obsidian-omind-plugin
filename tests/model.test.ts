import { describe, expect, it } from "vitest";
import {
  createNode,
  deleteSingleNode,
  insertChild,
  insertParent,
  insertSibling,
  moveAsChild,
  moveSibling,
} from "../src/core/model";

describe("mind tree operations", () => {
  it("inserts siblings, children, and parents", () => {
    const root = createNode("Root");
    const first = insertChild(root, root.id, createNode("First"));
    expect(first?.text).toBe("First");

    const second = insertSibling(root, first!.id, "after", createNode("Second"));
    expect(root.children.map((node) => node.text)).toEqual(["First", "Second"]);

    const parent = insertParent(root, second!.id, createNode("Group"));
    expect(parent?.children[0]?.text).toBe("Second");
  });

  it("moves nodes without allowing cycles", () => {
    const root = createNode("Root");
    const left = insertChild(root, root.id, createNode("Left"))!;
    const right = insertChild(root, root.id, createNode("Right"))!;
    const leaf = insertChild(root, left.id, createNode("Leaf"))!;

    expect(moveAsChild(root, left.id, leaf.id)).toBe(false);
    expect(moveAsChild(root, leaf.id, right.id)).toBe(true);
    expect(right.children[0]?.text).toBe("Leaf");
    expect(moveSibling(root, right.id, -1)).toBe(true);
    expect(root.children[0]?.text).toBe("Right");
  });

  it("deletes a single node while preserving its children", () => {
    const root = createNode("Root");
    const group = insertChild(root, root.id, createNode("Group"))!;
    insertChild(root, group.id, createNode("Child"));

    expect(deleteSingleNode(root, group.id)).toBe(true);
    expect(root.children[0]?.text).toBe("Child");
  });
});
