import type { MindNode } from "../core/model";

export type BranchSide = -1 | 0 | 1;

export interface PositionedNode {
  node: MindNode;
  parentId: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  side: BranchSide;
}

const HORIZONTAL_GAP = 262;
const VERTICAL_GAP = 96;

function visibleLeafCount(node: MindNode): number {
  if (node.collapsed || node.children.length === 0) {
    return 1;
  }
  return node.children.reduce((total, child) => total + visibleLeafCount(child), 0);
}

function estimatedWidth(node: MindNode, root: boolean): number {
  const characters = Array.from(node.text || "Untitled").length;
  return Math.min(root ? 224 : 248, Math.max(root ? 164 : 142, characters * 10 + 52));
}

export function layoutMindMap(root: MindNode): PositionedNode[] {
  const positioned: PositionedNode[] = [
    {
      node: root,
      parentId: null,
      x: 0,
      y: 0,
      width: estimatedWidth(root, true),
      height: 56,
      side: 0,
    },
  ];
  const totalLeaves = root.children.reduce((total, node) => total + visibleLeafCount(node), 0);
  let cursor = -((totalLeaves - 1) * VERTICAL_GAP) / 2;

  const visit = (node: MindNode, depth: number, parentId: string): number => {
    let y: number;
    if (node.collapsed || node.children.length === 0) {
      y = cursor;
      cursor += VERTICAL_GAP;
    } else {
      const childYs = node.children.map((child) => visit(child, depth + 1, node.id));
      y = ((childYs[0] ?? cursor) + (childYs.at(-1) ?? cursor)) / 2;
    }

    positioned.push({
      node,
      parentId,
      x: depth * HORIZONTAL_GAP,
      y,
      width: estimatedWidth(node, false),
      height: 50,
      side: 1,
    });
    return y;
  };

  root.children.forEach((node) => visit(node, 1, root.id));
  return positioned;
}

export function findDirectionalNode(
  nodes: PositionedNode[],
  sourceId: string,
  direction: "up" | "down" | "left" | "right",
): PositionedNode | null {
  const source = nodes.find((entry) => entry.node.id === sourceId);
  if (!source) {
    return null;
  }

  const candidates = nodes.filter((candidate) => {
    if (candidate.node.id === sourceId) {
      return false;
    }
    if (direction === "up") return candidate.y < source.y - 4;
    if (direction === "down") return candidate.y > source.y + 4;
    if (direction === "left") return candidate.x < source.x - 4;
    return candidate.x > source.x + 4;
  });

  candidates.sort((a, b) => {
    const score = (candidate: PositionedNode): number => {
      const dx = Math.abs(candidate.x - source.x);
      const dy = Math.abs(candidate.y - source.y);
      return direction === "up" || direction === "down" ? dy + dx * 0.45 : dx + dy * 0.45;
    };
    return score(a) - score(b);
  });
  return candidates[0] ?? null;
}
