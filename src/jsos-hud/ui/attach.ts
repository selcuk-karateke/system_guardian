import type { Attachment } from '../data/hud';
import { MAX_FILE_BYTES } from '../data/composerDraft';
import { tr } from './settings';

// Photos and files for the chat input. Big photos are made smaller first (at most 2048 px on the long
// side), which is plenty for the model and keeps the upload quick; other files go as they are.

const MAX_SIDE = 2048;
const SHRINKABLE = /^image\/(jpeg|png|webp)$/;

let seq = 0;

const readDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });

const bytesOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
}

/** A photo as JPEG, at most MAX_SIDE on the long side. */
function toJpeg(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.86);
}

async function shrink(file: File, dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl).catch(() => null);
  if (!img || (Math.max(img.naturalWidth, img.naturalHeight) <= MAX_SIDE && file.size < 1.5 * 1024 * 1024)) return dataUrl;
  const jpeg = toJpeg(img, img.naturalWidth, img.naturalHeight);
  return bytesOf(jpeg) < file.size ? jpeg : dataUrl;
}

export async function readAttachment(file: File): Promise<Attachment> {
  let dataUrl = await readDataUrl(file);
  const mimeType = file.type || 'application/octet-stream';
  if (SHRINKABLE.test(mimeType)) dataUrl = await shrink(file, dataUrl);
  const size = bytesOf(dataUrl);
  if (size > MAX_FILE_BYTES) throw new Error(tr(`„${file.name}“ ist größer als 10 MB.`, `“${file.name}” is larger than 10 MB.`));
  const type = dataUrl.slice(5, dataUrl.indexOf(';'));
  const name = type === 'image/jpeg' && !/\.jpe?g$/i.test(file.name) ? `${file.name.replace(/\.[^.]+$/, '')}.jpg` : file.name;
  return { id: ++seq, name: name || tr('Anhang', 'attachment'), mimeType: type || mimeType, size, dataUrl };
}

/** A picture from the camera, taken in a small dialog (see CameraDialog). */
export function snapshot(video: HTMLVideoElement): Attachment {
  const dataUrl = toJpeg(video, video.videoWidth, video.videoHeight);
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '-');
  return { id: ++seq, name: `foto-${stamp}.jpg`, mimeType: 'image/jpeg', size: bytesOf(dataUrl), dataUrl };
}

export const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
