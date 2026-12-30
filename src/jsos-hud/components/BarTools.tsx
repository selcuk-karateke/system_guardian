import { Bell, Mic, MicOff, Music2, Play, SkipForward, Square } from 'lucide-react';
import { useEffect } from 'react';
import type { DashboardState } from '../data/types';
import { ago, txt } from '../ui/format';
import { removeLocalTrack, chooseLocalTracks, loadTracks, nextTrack, playTrack, stopMusic, useMusic } from '../ui/music';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { Popover } from '../ui/Popover';
import { href } from '../ui/router';
import { useSettings, useT } from '../ui/settings';
import { tagWord } from '../ui/words';
import { setMicOff } from '../voice/voice';

// Music, the microphone switch and the warnings, at the right of the bottom bar.

/** Play or stop your music, skip to the next track, choose which one plays at start-up. */
function MusicControl() {
  const music = useMusic();
  const t = useT();
  useEffect(() => {
    void loadTracks();
  }, []);
  if (!PORTABLE_HUD && !music.tracks.length) return null;
  return (
    <div className={`music ${music.playing ? 'is-playing' : ''}`}>
      <Popover
        up
        align="right"
        label={t('Musik', 'Music')}
        trigger={
          music.playing ? (
            <span className="eq" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          ) : (
            <Music2 size={16} strokeWidth={1.7} />
          )
        }
      >
        {() => (
          <>
            <div className="pop-title">{t('Musik', 'Music')}</div>
            {PORTABLE_HUD && <label className="pop-item">
              <span>{t('Musik in diesem Browser speichern', 'Save music in this browser')}</span>
              <input type="file" accept="audio/*" multiple style={{maxWidth: '100%'}} onChange={event => {
                if (event.target.files?.length) chooseLocalTracks(Array.from(event.target.files));
                event.target.value = '';
              }}/>
            </label>}
            {music.storageError&&<span role="alert">{t('Bibliothek konnte nicht gespeichert oder gelesen werden.','Unable to save or read library.')}</span>}
            {PORTABLE_HUD&&music.current&&<button className="btn small" onClick={()=>removeLocalTrack(music.current!)}>{t('Gewählten Titel entfernen','Remove selected track')}</button>}
            {music.tracks.map((tr) => (
              <button key={tr.id} className={`pop-item as-button ${tr.id === music.current ? 'is-on' : ''}`} onClick={() => void playTrack(tr.id)}>
                <Music2 size={14} />
                <div>
                  <strong>{tr.title}</strong>
                  <span>{tr.artist ?? ''}</span>
                </div>
                {tr.id === music.current && <em>{music.playing ? t('läuft', 'playing') : t('gewählt', 'selected')}</em>}
              </button>
            ))}
            {!!music.tracks.length && <div className="music-actions">
              <button className="btn small" onClick={() => (music.playing ? stopMusic() : void playTrack())}>
                {music.playing ? <Square size={11} fill="currentColor" /> : <Play size={12} fill="currentColor" />} {music.playing ? t('Stopp', 'Stop') : t('Abspielen', 'Play')}
              </button>
              {music.tracks.length > 1 && (
                <button className="btn small" onClick={() => void nextTrack()}>
                  <SkipForward size={13} /> {t('Nächster Titel', 'Next track')}
                </button>
              )}
            </div>}
            <div className="pop-foot">{PORTABLE_HUD ? t('Die Dateien bleiben auf diesem Gerät.', 'Files stay on this device.') : t('Der gewählte Titel spielt beim nächsten Start.', 'The selected track plays at the next start.')}</div>
          </>
        )}
      </Popover>
    </div>
  );
}

/** Music, microphone master switch and warnings, beside the system values. */
export function BarTools({ state }: { state: DashboardState }) {
  const settings = useSettings();
  const t = useT();
  const alerts = state.warningFeed ?? state.feed.filter((f) => f.tag === 'WARN' || f.tag === 'ERROR');
  return (
    <div className="bar-tools">
      <MusicControl />
      <button
        className={`icon-btn mic-switch ${settings.micOff ? 'is-off' : ''}`}
        onClick={() => setMicOff(!settings.micOff)}
        aria-label={settings.micOff ? t('Mikrofon einschalten', 'Turn microphone on') : t('Mikrofon ausschalten', 'Turn microphone off')}
        title={
          settings.micOff
            ? t('Mikrofon ist aus: KIBO hört nicht zu. Klicken zum Einschalten.', 'Microphone is off: KIBO is not listening. Click to turn it on.')
            : t('Mikrofon aus: KIBO hört gar nicht mehr zu', 'Microphone off: KIBO stops listening completely')
        }
      >
        {settings.micOff ? <MicOff size={16} strokeWidth={1.8} /> : <Mic size={16} strokeWidth={1.7} />}
      </button>
      <Popover up align="right" label={t('Benachrichtigungen', 'Notifications')} trigger={<>
        <Bell size={16} strokeWidth={1.7} />
        {alerts.length > 0 && <i className="badge-dot" />}
      </>}>
        {(close) => (
          <>
            <div className="pop-title">{t('Warnungen und Fehler', 'Warnings and errors')}</div>
            {alerts.length === 0 && <div className="pop-empty">{t('Alles ruhig. Keine Warnungen.', 'All quiet. No warnings.')}</div>}
            {alerts.map((f) => (
              <a key={f.id} className={`pop-item tone-${f.tone}`} href={href('alerts')} onClick={close}>
                <em>{tagWord(f.tag)}</em>
                <div>
                  <strong>{txt(f.title)}</strong>
                  <span>
                    {txt(f.sub)} · {ago(f.at)}
                  </span>
                </div>
              </a>
            ))}
            <a className="pop-foot" href={href('alerts')} onClick={close}>
              {t('Alle Warnungen', 'All warnings')} ›
            </a>
          </>
        )}
      </Popover>
    </div>
  );
}
