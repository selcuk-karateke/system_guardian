/** Python protocol offsets count Unicode code points, not JavaScript UTF-16 units. */
export interface TextParts { id: string; revision: string; offset: number; text: string; length: number }
export function appendTextPart(current: TextParts, part: { offset: number; text: string; revision: string; textLength: number; nextOffset: number | null; complete: boolean }): TextParts {
  if (current.revision !== part.revision || current.offset !== part.offset || current.length !== part.textLength) throw new Error('Textteile gehören nicht zu derselben Nachricht.');
  const end = part.offset + Array.from(part.text).length;
  if (end > current.length || (part.complete ? end !== current.length || part.nextOffset !== null : part.nextOffset !== end || end <= current.offset)) throw new Error('Textteil unvollständig oder Nachladeposition ungültig.');
  return { ...current, offset: end, text: current.text + part.text };
}
