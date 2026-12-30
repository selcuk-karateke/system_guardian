import { tr } from '../settings';

const brainUrl = '/jsos-hud/brain-points.bin';

/**
 * Real brain surface as points (see scripts/brain-points.mjs).
 * Model: "Detailed Human Brain Model" by Johnson J, NIH 3D (3DPX-021161), CC BY 4.0, turned into points.
 */
export interface BrainModel {
  count: number;
  positions: Float32Array;
  normals: Float32Array;
  /** 1 on fold crests, 0 deep in the furrows. */
  crest: Float32Array;
}

let pending: Promise<BrainModel> | null = null;

export function loadBrainModel(): Promise<BrainModel> {
  if (!pending) {
    pending = fetch(brainUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`${tr('Gehirnmodell', 'Brain model')}: HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then(parse);
    pending.catch(() => {
      pending = null;
    });
  }
  return pending;
}

function parse(buf: ArrayBuffer): BrainModel {
  const view = new DataView(buf);
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (magic !== 'BRN1') throw new Error(tr('Gehirnmodell: unbekanntes Format', 'Brain model: unknown format'));
  const count = view.getUint32(4, true);
  const q = view.getFloat32(8, true);
  const p16 = new Int16Array(buf, 12, count * 3);
  const n8 = new Int8Array(buf, 12 + count * 6, count * 3);
  const c8 = new Uint8Array(buf, 12 + count * 9, count);
  return {
    count,
    positions: Float32Array.from(p16, (v) => v * q),
    normals: Float32Array.from(n8, (v) => v / 127),
    crest: Float32Array.from(c8, (v) => v / 255),
  };
}
