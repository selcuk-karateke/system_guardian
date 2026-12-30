import { Camera, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Attachment } from '../data/hud';
import { snapshot } from './attach';
import { tr, useT } from './settings';

/** Camera preview with a shutter button; the picture goes into the chat input. */
export function CameraDialog({ onTake, onClose }: { onTake: (photo: Attachment) => void; onClose: () => void }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((s) => {
        if (gone) return s.getTracks().forEach((track) => track.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch((e: Error) => setError(e.name === 'NotAllowedError' ? tr('Kamera nicht erlaubt. Erlaube sie oben in der Adressleiste.', 'Camera not allowed. Allow it in the address bar.') : tr('Keine Kamera gefunden.', 'No camera found.')));
    if (!navigator.mediaDevices) setError(tr('Kamera geht nur über https.', 'The camera only works over https.'));
    return () => {
      gone = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="modal panel camera-dialog" role="dialog" aria-modal="true" aria-label={t('Foto aufnehmen', 'Take photo')}>
        <header className="modal-head">
          <Camera size={16} />
          <h3>{t('Foto aufnehmen', 'Take photo')}</h3>
          <button className="icon-btn" onClick={onClose} aria-label={t('Schließen', 'Close')}>
            <X size={15} />
          </button>
        </header>
        <div className="camera-view">
          {error ? <p className="view-note is-error">{error}</p> : <video ref={video} autoPlay playsInline muted onPlaying={() => setReady(true)} />}
        </div>
        <footer className="modal-foot">
          <span />
          <button className="btn" onClick={onClose}>
            {t('Abbrechen', 'Cancel')}
          </button>
          <button
            className="btn is-primary"
            autoFocus
            disabled={!ready}
            onClick={() => {
              if (!video.current) return;
              onTake(snapshot(video.current));
              onClose();
            }}
          >
            {t('Auslösen', 'Take it')}
          </button>
        </footer>
      </div>
    </div>,
    document.querySelector('.hud') ?? document.body,
  );
}
