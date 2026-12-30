import { AnimatePresence, motion } from 'motion/react';
import type { FeedItem } from '../data/types';
import { ICONS } from '../ui/icons';
import { IconBox, Panel } from '../ui/primitives';
import { txt } from '../ui/format';
import { href, navigate } from '../ui/router';
import { useT } from '../ui/settings';

/** Repeated events (the same automation over and over) become one row with a count. */
function grouped(items: FeedItem[]): (FeedItem & { count: number })[] {
  const out: (FeedItem & { count: number })[] = [];
  const seen = new Map<string, FeedItem & { count: number }>();
  for (const it of items) {
    const key = `${it.tag}|${txt(it.title)}`;
    const g = seen.get(key);
    if (g) g.count++;
    else {
      const first = { ...it, count: 1 };
      seen.set(key, first);
      out.push(first);
    }
  }
  return out;
}

/** `max`: how many rows fit (fewer in the hologram view, where the panels float around the ring). */
export function LiveFeed({ items, max = 6 }: { items: FeedItem[]; max?: number }) {
  const t = useT();
  return (
    <Panel
      title={t('Live-Feed', 'Live Intelligence Feed')}
      className="feed"
      href={href('feed')}
      right={
        <span className="live-badge">
          <span className="dot pulse" />
          Live
        </span>
      }
    >
      <ul className="feed-list">
        <AnimatePresence initial={false}>
          {grouped(items).slice(0, max).map((it) => {
            const Icon = ICONS[it.icon];
            return (
              <motion.li
                key={it.id}
                layout
                className={`feed-row tone-${it.tone} is-link`}
                onClick={() => navigate('feed')}
                initial={{ opacity: 0, x: 40, scale: 0.97 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: -30 }}
                transition={{ type: 'spring', stiffness: 260, damping: 26 }}
              >
                <IconBox tone={it.tone} size={26}>
                  <Icon size={14} strokeWidth={1.8} />
                </IconBox>
                <div className="feed-text">
                  <strong>{txt(it.title)}</strong>
                  <span>{it.count > 1 ? `${it.count}× · ${txt(it.sub)}` : txt(it.sub)}</span>
                </div>
                {/* Only what needs a look gets a badge; done and info is the normal case. */}
                {(it.tag === 'WARN' || it.tag === 'ERROR') && (
                  <em className="feed-tag">{it.tag === 'WARN' ? t('Warnung', 'Warn') : t('Fehler', 'Error')}</em>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </Panel>
  );
}
