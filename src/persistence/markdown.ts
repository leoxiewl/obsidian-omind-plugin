import { createNode, type MindDocument, type MindNode } from "../core/model";

const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const LIST_ITEM_PATTERN = /^([ \t]*)[-*+](?:\s+(.*))?$/;

export class OMindParseError extends Error {}

function indentationWidth(value: string): number {
  return [...value].reduce((total, character) => total + (character === "\t" ? 2 : 1), 0);
}

function hasOMindFrontmatter(frontmatter: string): boolean {
  return frontmatter
    .split(/\r?\n/)
    .some((line) => /^omind\s*:\s*(true|yes|1)\s*$/i.test(line.trim()));
}

export function isOMindMarkdown(markdown: string): boolean {
  const match = markdown.replace(/^\uFEFF/, "").match(FRONTMATTER_PATTERN);
  return Boolean(match?.[1] && hasOMindFrontmatter(match[1]));
}

export function parseOMindMarkdown(markdown: string): MindDocument {
  const normalized = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const frontmatterMatch = normalized.match(FRONTMATTER_PATTERN);
  if (!frontmatterMatch?.[1] || !hasOMindFrontmatter(frontmatterMatch[1])) {
    throw new OMindParseError("This Markdown file is not marked with “omind: true”.");
  }

  const body = normalized.slice(frontmatterMatch[0].length);
  const stack: Array<{ indent: number; node: MindNode }> = [];
  let root: MindNode | null = null;
  let previousNode: MindNode | null = null;
  let previousIndent = -1;

  for (const line of body.split("\n")) {
    if (line.trim() === "") {
      continue;
    }
    const match = line.match(LIST_ITEM_PATTERN);
    if (!match) {
      const indent = indentationWidth(line.match(/^([ \t]*)/)?.[1] ?? "");
      if (previousNode && indent > previousIndent) {
        previousNode.text += `\n${line.trimStart()}`;
        continue;
      }
      throw new OMindParseError(
        "OMind files currently support one nested Markdown list and no free-standing body text.",
      );
    }

    const indent = indentationWidth(match[1] ?? "");
    const node = createNode(match[2] ?? "");
    while ((stack.at(-1)?.indent ?? -1) >= indent) {
      stack.pop();
    }

    const parent = stack.at(-1)?.node;
    if (!root) {
      root = node;
    } else if (!parent) {
      throw new OMindParseError("An OMind file must contain exactly one top-level root node.");
    } else {
      parent.children.push(node);
    }
    stack.push({ indent, node });
    previousNode = node;
    previousIndent = indent;
  }

  if (!root) {
    root = createNode("Central topic");
  }
  return { root };
}

function serializeNode(node: MindNode, depth: number, lines: string[]): void {
  const indentation = "  ".repeat(depth);
  const [firstLine = "", ...continuationLines] = node.text.replace(/\r\n/g, "\n").split("\n");
  lines.push(`${indentation}- ${firstLine.trimEnd()}`);
  continuationLines.forEach((line) => {
    lines.push(`${"  ".repeat(depth + 1)}${line.trimEnd()}`);
  });
  node.children.forEach((child) => serializeNode(child, depth + 1, lines));
}

export function serializeOMindMarkdown(document: MindDocument): string {
  const lines = ["---", "omind: true", "omindVersion: 1", "---", ""];
  serializeNode(document.root, 0, lines);
  return `${lines.join("\n")}\n`;
}

export function createInitialOMindMarkdown(title: string): string {
  return serializeOMindMarkdown({ root: createNode(title) });
}
