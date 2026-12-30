import { HudGlobe } from '@/components/hud/hud-globe';
import type { DashboardState } from '../data/types';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { JarvisCore } from '../ui/JarvisCore';
import { useSettings, useT } from '../ui/settings';
import { toggleTalk, useVoice } from '../voice/voice';

/**
 * KIBO himself: the ring is also the talk button, with captions under his name. No label below
 * the ring; the talk state shows in the ring itself, the bottom bar and the voice box.
 */
export function CorePanel({ activity, alert }: { activity: number; alert: boolean; connection?: DashboardState['connection'] }) {
  const v = useVoice();
  const t = useT();
  const settings = useSettings();
  const talking = v.mode !== 'idle';
  return (
    <section className={`panel core-panel ${talking ? `is-talking is-${v.mode}` : ''}`}>
      {PORTABLE_HUD ? (
        <JarvisCore activity={activity} alert={alert} voice />
      ) : (
        <HudGlobe alert={alert} powerSave={settings.powerSave} />
      )}
      <button
        className="core-hit"
        onClick={toggleTalk}
        aria-label={talking ? t('Gespräch beenden', 'End conversation') : t('Mit KIBO sprechen', 'Talk to KIBO')}
        title={talking ? t('Tippen: Gespräch beenden', 'Tap: end conversation') : t('Tippen: mit KIBO sprechen', 'Tap: talk to KIBO')}
      />
      <div className="core-title" aria-hidden="true">
        <div className="core-name">K.I.B.O.</div>
        <div className="core-sub">Betrieb · Observability</div>
        {v.caption && <div className={`core-caption is-${v.caption.who}`}>{v.caption.text}</div>}
      </div>
    </section>
  );
}
