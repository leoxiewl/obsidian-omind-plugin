import { describe, expect, it } from "vitest";
import { createNode, insertChild } from "../src/core/model";
import { findDirectionalNode, layoutMindMap } from "../src/views/layout";

describe("mind-map layout", () => {
  it("lays every branch out from left to right", () => {
    const root = createNode("Root");
    insertChild(root, root.id, createNode("One"));
    insertChild(root, root.id, createNode("Two"));
    insertChild(root, root.id, createNode("Three"));

    const positions = layoutMindMap(root);
    expect(positions.filter((entry) => entry.node.id !== root.id).every((entry) => entry.x > 0)).toBe(
      true,
    );
  });

  it("finds the nearest topic in a visual direction", () => {
    const root = createNode("Root");
    const right = insertChild(root, root.id, createNode("Right"))!;
    insertChild(root, right.id, createNode("Leaf"));
    const positions = layoutMindMap(root);
    expect(findDirectionalNode(positions, root.id, "right")?.node.id).toBe(right.id);
  });
});
