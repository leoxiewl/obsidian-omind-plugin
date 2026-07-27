export interface WikiLinkCandidate {
  basename: string;
  path: string;
}

export interface WikiLinkQuery {
  start: number;
  end: number;
  query: string;
  trigger: "[[" | "【【";
}

export function findWikiLinkQuery(
  value: string,
  caret: number,
): WikiLinkQuery | null {
  const beforeCaret = value.slice(0, caret);
  const asciiStart = beforeCaret.lastIndexOf("[[");
  const fullWidthStart = beforeCaret.lastIndexOf("【【");
  const start = Math.max(asciiStart, fullWidthStart);
  const trigger = asciiStart >= fullWidthStart ? "[[" : "【【";
  const lastClose = Math.max(
    beforeCaret.lastIndexOf("]]"),
    beforeCaret.lastIndexOf("】】"),
  );
  if (start < 0 || lastClose > start) {
    return null;
  }

  const query = beforeCaret.slice(start + 2);
  if (/[\n\r|#\[\]【】]/.test(query)) {
    return null;
  }
  return { start, end: caret, query, trigger };
}

function subsequencePenalty(value: string, query: string): number | null {
  let queryIndex = 0;
  let firstMatch = -1;
  let lastMatch = -1;
  let gaps = 0;

  for (let valueIndex = 0; valueIndex < value.length; valueIndex += 1) {
    if (value[valueIndex] !== query[queryIndex]) continue;
    if (firstMatch < 0) firstMatch = valueIndex;
    if (lastMatch >= 0) gaps += valueIndex - lastMatch - 1;
    lastMatch = valueIndex;
    queryIndex += 1;
    if (queryIndex === query.length) {
      return firstMatch + gaps * 2;
    }
  }
  return null;
}

export function rankWikiLinkCandidates<T extends WikiLinkCandidate>(
  candidates: readonly T[],
  rawQuery: string,
  limit = 12,
): T[] {
  const query = rawQuery.trim().toLocaleLowerCase();
  const scored = candidates.flatMap((candidate) => {
    const basename = candidate.basename.toLocaleLowerCase();
    const path = candidate.path.toLocaleLowerCase().replace(/\.md$/i, "");
    let score = 0;

    if (query) {
      const basenameIndex = basename.indexOf(query);
      const pathIndex = path.indexOf(query);
      if (basename === query) {
        score = 0;
      } else if (basename.startsWith(query)) {
        score = 10 + basename.length - query.length;
      } else if (path.startsWith(query)) {
        score = 30 + path.length - query.length;
      } else if (basenameIndex >= 0) {
        score = 50 + basenameIndex;
      } else if (pathIndex >= 0) {
        score = 80 + pathIndex;
      } else {
        const penalty = subsequencePenalty(`${basename} ${path}`, query);
        if (penalty === null) return [];
        score = 120 + penalty;
      }
    }

    return [{ candidate, score }];
  });

  return scored
    .sort(
      (left, right) =>
        left.score - right.score ||
        left.candidate.basename.localeCompare(right.candidate.basename) ||
        left.candidate.path.localeCompare(right.candidate.path),
    )
    .slice(0, limit)
    .map(({ candidate }) => candidate);
}
