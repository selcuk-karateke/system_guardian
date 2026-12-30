import type { ChatMessage } from './apiTypes';
import type { BridgeMessage } from './codexBridge';
import type { RoomMessage } from './warRoom';

export interface HandoffRow { author: string; text: string; at?: number }
export interface HandoffSource { title: string; reference: string; rows: HandoffRow[] }

function excerpt(text: string) {
  if (text.length <= 600) return text;
  const prefix = text.slice(0, 599).replace(/[\uD800-\uDBFF]$/, '');
  return prefix + '…';
}
export function sessionRows(messages: ChatMessage[], operator: string, agent: string): HandoffRow[] {
  return messages.filter(m => (m.role === 'user' || m.role === 'assistant') && m.text.trim() && !m.truncated && !m.stale)
    .map(m => ({ author: m.role === 'user' ? operator : agent, text: excerpt(m.text), at: m.at }));
}
export function bridgeRows(messages: BridgeMessage[], operator: string, agent: string): HandoffRow[] {
  return messages.filter(m => m.role !== 'note' && !m.incomplete && !m.id?.startsWith('pending:') && m.text.trim())
    .map(m => ({ author: m.role === 'user' ? operator : agent, text: excerpt(m.text), at: m.at }));
}
export function roomRows(messages: RoomMessage[], name: (id: string) => string, english: boolean): HandoffRow[] {
  return messages.filter(m => (m.kind === 'msg' || m.kind === 'summary') && m.text.trim())
    .map(m => ({ author: name(m.from), text: excerpt((english && m.en) || m.text), at: m.at }));
}
/** Generate from the opened selection in chat order, including the actual source and speaker. */
export function handoffBlock(source: HandoffSource, selected: ReadonlySet<number>, date: (at: number) => string) {
  const quotes = source.rows.flatMap((row, index) => {
    if (!selected.has(index)) return [];
    const when = row.at ? ' · ' + date(row.at) : '';
    return [row.author + when + '\n' + row.text.split(/\r?\n/).map(line => '> ' + line).join('\n')];
  });
  return quotes.length ? [source.title, source.reference, '', quotes.join('\n\n')].join('\n') : '';
}
