export interface TextToken {
  type: "text";
  value: string;
}

export interface WikiLinkToken {
  type: "wiki-link";
  raw: string;
  target: string;
  label: string;
}

export type NodeTextToken = TextToken | WikiLinkToken;

export function tokenizeWikiLinks(text: string): NodeTextToken[] {
  const tokens: NodeTextToken[] = [];
  const pattern = /\[\[([^\[\]]+)\]\]/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) {
      tokens.push({ type: "text", value: text.slice(cursor, match.index) });
    }

    const raw = match[0];
    const inner = match[1] ?? "";
    const separator = inner.indexOf("|");
    const target = (separator >= 0 ? inner.slice(0, separator) : inner).trim();
    const label = (separator >= 0 ? inner.slice(separator + 1) : inner).trim() || target;
    tokens.push({ type: "wiki-link", raw, target, label });
    cursor = match.index + raw.length;
  }

  if (cursor < text.length) {
    tokens.push({ type: "text", value: text.slice(cursor) });
  }
  if (tokens.length === 0) {
    tokens.push({ type: "text", value: text });
  }
  return tokens;
}
