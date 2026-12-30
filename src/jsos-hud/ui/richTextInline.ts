type InlineToken =
  | { kind: 'link'; text: string; target: string }
  | { kind: 'plain' | 'strong' | 'code' | 'url'; text: string };

export function* tokenizeInline(text: string): Generator<InlineToken> {
  const tokens = /\[|\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+/g;
  const targetBoundary = /[\s)]/g;
  let plainStart = 0;
  let labelEnd = -1;
  let targetEnd = -1;

  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    const part = match[0];
    let token: InlineToken;
    if (part === '[') {
      const labelStart = tokens.lastIndex;
      // Reuse the next delimiter until the scan passes it. Malformed markup can
      // contain many opening brackets before the same closing delimiter.
      if (labelEnd < labelStart) {
        const index = text.indexOf(']', labelStart);
        labelEnd = index < 0 ? text.length : index;
      }
      if (labelEnd <= labelStart || !text.startsWith('](', labelEnd)) continue;

      const targetStart = labelEnd + 2;
      if (targetEnd < targetStart) {
        targetBoundary.lastIndex = targetStart;
        targetEnd = targetBoundary.exec(text)?.index ?? text.length;
      }
      if (targetEnd <= targetStart || text[targetEnd] !== ')') continue;
      token = {
        kind: 'link',
        text: text.slice(labelStart, labelEnd),
        target: text.slice(targetStart, targetEnd),
      };
      tokens.lastIndex = targetEnd + 1;
    } else if (part.startsWith('**')) {
      token = { kind: 'strong', text: part.slice(2, -2) };
    } else if (part.startsWith('`')) {
      token = { kind: 'code', text: part.slice(1, -1) };
    } else {
      token = { kind: 'url', text: part };
    }

    if (match.index > plainStart) yield { kind: 'plain', text: text.slice(plainStart, match.index) };
    yield token;
    plainStart = tokens.lastIndex;
  }

  if (plainStart < text.length) yield { kind: 'plain', text: text.slice(plainStart) };
}
