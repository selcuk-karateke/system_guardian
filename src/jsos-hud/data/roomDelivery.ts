/** Include whole messages, oldest first, and acknowledge only that contiguous prefix. */
export function deliveryBatch<T extends { seq: number; text: string }>(news: T[], budget: number, render: (m: T) => string) {
  const lines: string[] = [];
  let used = 0;
  let seenSeq: number | undefined;
  for (const m of news) {
    const line = render(m);
    if (used + line.length + 2 > budget) {
      if (!lines.length) throw new Error('Nachricht #' + m.seq + ' passt nicht vollständig in das Eingabebudget. Sie bleibt im Raum erhalten und wird nicht als gelesen markiert.');
      break;
    }
    lines.push(line); used += line.length + 2; seenSeq = m.seq;
  }
  return { lines, seenSeq, remaining: news.length - lines.length };
}
