import type { ReactNode } from 'react';
import { tokenizeInline } from './richTextInline';

function inline(text: string, keyBase: string): ReactNode[] {
  return Array.from(tokenizeInline(text), (token, i) => {
    const key = `${keyBase}-${i}`;
    // [text](target): a web link opens; a file path shows its name, the full path on hover.
    if (token.kind === 'link') {
      return /^https?:\/\//.test(token.target) ? (
        <a key={key} href={token.target} target="_blank" rel="noreferrer">
          {token.text}
        </a>
      ) : (
        <code key={key} title={token.target}>
          {token.text}
        </code>
      );
    }
    if (token.kind === 'strong') return <strong key={key}>{token.text}</strong>;
    if (token.kind === 'code') return <code key={key}>{token.text}</code>;
    if (token.kind === 'url') {
      return (
        <a key={key} href={token.text} target="_blank" rel="noreferrer">
          {token.text.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}
        </a>
      );
    }
    return token.text;
  });
}

/** Minimal, safe markdown: paragraphs, bullet lists, headings, code blocks, bold, inline code and links ([text](url) too). No raw HTML. */
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = (key: string) => {
    if (!list.length) return;
    blocks.push(
      <ul key={key}>
        {list.map((item, i) => (
          <li key={i}>{inline(item, `${key}-${i}`)}</li>
        ))}
      </ul>,
    );
    list = [];
  };
  let code: string[] | null = null;
  text.split('\n').forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      if (code) {
        blocks.push(
          <pre key={i} className="rt-code">
            <code>{code.join('\n')}</code>
          </pre>,
        );
        code = null;
      } else {
        flush(`l${i}`);
        code = [];
      }
      return;
    }
    if (code) {
      code.push(line);
      return;
    }
    const bullet = line.match(/^\s*(?:[*\-•]|\d+\.)\s+(.*)$/);
    if (bullet) {
      list.push(bullet[1]);
      return;
    }
    flush(`l${i}`);
    const heading = line.match(/^\s*#{1,4}\s+(.*)$/);
    if (heading) blocks.push(<p key={i} className="rt-h">{inline(heading[1], `h${i}`)}</p>);
    else if (line.trim()) blocks.push(<p key={i}>{inline(line, `p${i}`)}</p>);
  });
  flush('end');
  // An unclosed block (e.g. while an answer is still coming in) is shown as code too.
  if (code) {
    blocks.push(
      <pre key="code-end" className="rt-code">
        <code>{(code as string[]).join('\n')}</code>
      </pre>,
    );
  }
  return <div className="rich">{blocks}</div>;
}
