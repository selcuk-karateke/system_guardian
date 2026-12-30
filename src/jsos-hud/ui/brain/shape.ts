import * as THREE from 'three';

// Brain geometry in scene units: about 2.1 long (z, front is +z), 1.8 wide (x), 1.5 high (y).

/** Small seeded PRNG (mulberry32) so every memory keeps its place across reloads. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a. */
export function hashStr(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const HEMI_X = 0.44;
const HEMI_Y = 0.08;
const CEREBELLUM = new THREE.Vector3(0, -0.46, -0.66);

/** Folds of the cortex: a smooth pseudo-noise in -1..1. */
export function gyri(x: number, y: number, z: number): number {
  return (
    (Math.sin(x * 13 + 2.2 * Math.sin(z * 6.1)) +
      Math.sin(y * 11.5 + 2.4 * Math.sin(x * 7.3)) +
      Math.sin(z * 12.7 + 2 * Math.sin(y * 5.2))) /
    3
  );
}

/**
 * Surface point of one hemisphere in direction `d` (local: +x points away from the midline).
 * Flat on the inside (the fissure), temporal lobe hanging down at the side, narrower at the back.
 */
function hemiSurface(d: THREE.Vector3): THREE.Vector3 {
  let rx = d.x > 0 ? 0.47 : 0.39;
  let ry = d.y > 0 ? 0.68 : 0.5;
  const rz = 1.03;
  if (d.y < 0 && d.x > 0.25 && d.z > -0.35 && d.z < 0.6) ry = 0.64; // temporal lobe
  if (d.z > 0.55) ry *= 0.9; // frontal lobe a little lower
  if (d.z < -0.55) rx *= 0.88; // occipital lobe narrower
  const r = 1 / Math.sqrt((d.x / rx) ** 2 + (d.y / ry) ** 2 + (d.z / rz) ** 2);
  const p = d.clone().multiplyScalar(r);
  return p.multiplyScalar(1 + 0.05 * gyri(p.x, p.y, p.z));
}

/** Point of the left (-1) or right (+1) hemisphere at `depth` (1 = cortex) in local direction `d`. */
export function hemiPoint(d: THREE.Vector3, side: -1 | 1, depth: number): THREE.Vector3 {
  const p = hemiSurface(d.clone().normalize()).multiplyScalar(depth);
  return new THREE.Vector3(side * (HEMI_X + p.x), HEMI_Y + p.y, p.z);
}

function cerebellumPoint(d: THREE.Vector3, depth: number): THREE.Vector3 {
  const n = d.clone().normalize();
  const r = 1 / Math.sqrt((n.x / 0.6) ** 2 + (n.y / 0.26) ** 2 + (n.z / 0.34) ** 2);
  const folia = 1 + 0.06 * Math.sin(n.y * 34 + n.z * 6);
  return n.multiplyScalar(r * folia * depth).add(CEREBELLUM);
}

function randomDir(rand: () => number): THREE.Vector3 {
  const u = rand() * 2 - 1;
  const t = rand() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return new THREE.Vector3(s * Math.cos(t), u, s * Math.sin(t));
}

/** 16 regions per hemisphere (local directions, +x = outwards); the last one is the cerebellum. */
const REGIONS: [number, number, number, number][] = [
  [0.3, 0.55, 0.78, 0.8], // frontal, top
  [0.75, 0.2, 0.62, 0.8], // frontal, side
  [0.35, -0.2, 0.92, 0.8], // frontal, bottom
  [0.2, 0.9, 0.35, 0.8], // top, front
  [0.35, 0.9, -0.25, 0.8], // parietal, top
  [0.8, 0.5, -0.3, 0.8], // parietal, side
  [0.6, 0.75, 0.15, 0.8], // central
  [0.92, 0.3, 0.1, 0.8], // central, side
  [0.95, -0.35, 0.3, 0.8], // temporal, front
  [0.9, -0.45, -0.25, 0.8], // temporal, back
  [0.4, 0.35, -0.85, 0.8], // occipital, top
  [0.6, -0.15, -0.8, 0.8], // occipital, bottom
  [0.5, 0.05, 0.2, 0.45], // deep (insula)
  [-0.7, 0.5, 0.3, 0.75], // inner face, front
  [-0.7, 0.4, -0.4, 0.75], // inner face, back
  [0, 0, 0, 0], // cerebellum
];

export const SLOT_COUNT = REGIONS.length * 2;

/** Regions on the inner face between the hemispheres; everything else lies on the outer cortex. */
export function isInnerRegion(slot: number): boolean {
  const s = ((slot % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
  return REGIONS[Math.floor(s / 2)][0] < 0;
}

export interface Region {
  center: THREE.Vector3;
  place: (rand: () => number, spread: number) => THREE.Vector3;
}

/** Where a topic slot lives. Even slots are on the left, odd ones on the right. */
export function region(slot: number): Region {
  const s = ((slot % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
  const side: -1 | 1 = s % 2 === 0 ? -1 : 1;
  const [x, y, z, depth] = REGIONS[Math.floor(s / 2)];
  if (depth === 0) {
    const base = new THREE.Vector3(side * 0.55, -0.1, -0.3).normalize();
    return {
      center: cerebellumPoint(base, 0.7),
      place: (rand, spread) => {
        const d = base.clone().add(randomDir(rand).multiplyScalar(spread * 1.2)).normalize();
        if (d.z > 0.3) d.z = -d.z;
        return cerebellumPoint(d, 0.45 + 0.5 * rand());
      },
    };
  }
  const dir = new THREE.Vector3(x, y, z).normalize();
  return {
    center: hemiPoint(dir, side, depth),
    place: (rand, spread) => {
      const d = dir.clone().add(randomDir(rand).multiplyScalar(spread * Math.sqrt(rand()))).normalize();
      // Stay on the own hemisphere side of the midline.
      if (dir.x > 0 && d.x < -0.2) d.x = -d.x;
      return hemiPoint(d, side, Math.min(0.97, depth * (0.7 + 0.42 * rand())));
    },
  };
}
