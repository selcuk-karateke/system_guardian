import * as THREE from 'three';
import type { BrainGraph } from '../../data/apiTypes';
import type { BrainModel } from './brainModel';
import { hashStr, isInnerRegion, region, rng, SLOT_COUNT } from './shape';

export interface Link {
  a: number;
  b: number;
  w: number;
  curve: THREE.Curve<THREE.Vector3>;
}

/** Everything the scene draws. */
export interface SceneLayout {
  cloud: {
    positions: Float32Array;
    normals: Float32Array;
    /** Brightness of the body: fold crests (brain). */
    crest: Float32Array;
    /** 0..1: lit up by memories nearby. */
    glow: Float32Array;
    /** 0..1 from the ground up; energy runs along it. */
    flow: Float32Array;
  };
  /** How strongly silhouettes light up (brain) and how much energy flows. */
  rim: number;
  flowAmount: number;
  /** Brightness of the links when nothing is selected. */
  quietLinks: number;
  nodes: THREE.Vector3[];
  links: Link[];
  anchors: Map<number, THREE.Vector3>;
  home: { x: number; y: number };
  radius: number;
  target: THREE.Vector3;
  /** How far the view sways around its home angle when idle (radians). */
  sway: number;
}

const DAY = 86_400_000;

/** 0..1: how fresh each memory is (a week old is about a third). */
export function freshness(graph: BrainGraph | undefined): number[] {
  const now = Date.now();
  return (graph?.nodes ?? []).map((n) => (n.at ? Math.exp(-Math.max(0, now - n.at) / (7 * DAY)) : 0.2));
}

function links(graph: BrainGraph | undefined, pos: THREE.Vector3[], bend: (mid: THREE.Vector3) => THREE.Vector3): Link[] {
  return (graph?.edges ?? [])
    .filter(([a, b]) => pos[a] && pos[b])
    .map(([a, b, w]) => ({ a, b, w, curve: new THREE.QuadraticBezierCurve3(pos[a], bend(pos[a].clone().add(pos[b]).multiplyScalar(0.5)), pos[b]) }));
}

/** Small spatial hash for "which point is near here" (number keys: string keys made the start slow). */
class Grid {
  private cells = new Map<number, number[]>();
  constructor(
    private positions: Float32Array,
    count: number,
    private size: number,
  ) {
    for (let i = 0; i < count; i++) {
      const k = Grid.key(Math.floor(positions[i * 3] / size), Math.floor(positions[i * 3 + 1] / size), Math.floor(positions[i * 3 + 2] / size));
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    }
  }
  /** One number per cell (cells run from -1024 to 1023 on each axis, far more than the scene needs). */
  private static key(x: number, y: number, z: number) {
    return ((x + 1024) * 2048 + (y + 1024)) * 2048 + (z + 1024);
  }
  nearest(p: THREE.Vector3, maxRing = 12): number {
    const cx = Math.floor(p.x / this.size);
    const cy = Math.floor(p.y / this.size);
    const cz = Math.floor(p.z / this.size);
    let best = -1;
    let bestD = Infinity;
    for (let ring = 0; ring <= maxRing && best < 0; ring++) {
      for (let x = cx - ring; x <= cx + ring; x++)
        for (let y = cy - ring; y <= cy + ring; y++) {
          // Only the shell of this ring: inside it, z jumps straight from the front face to the back one.
          const side = ring === 0 || x === cx - ring || x === cx + ring || y === cy - ring || y === cy + ring;
          for (let z = cz - ring; z <= cz + ring; z += side ? 1 : 2 * ring) {
            const list = this.cells.get(Grid.key(x, y, z));
            if (!list) continue;
            for (const i of list) {
              const d = (this.positions[i * 3] - p.x) ** 2 + (this.positions[i * 3 + 1] - p.y) ** 2 + (this.positions[i * 3 + 2] - p.z) ** 2;
              if (d < bestD) {
                bestD = d;
                best = i;
              }
            }
          }
        }
    }
    return best;
  }
  /** Every point within `radius` of p, with its squared distance. */
  each(p: THREE.Vector3, radius: number, visit: (i: number, d: number) => void) {
    const r = Math.ceil(radius / this.size);
    const cx = Math.floor(p.x / this.size);
    const cy = Math.floor(p.y / this.size);
    const cz = Math.floor(p.z / this.size);
    const max = radius * radius;
    for (let x = cx - r; x <= cx + r; x++)
      for (let y = cy - r; y <= cy + r; y++)
        for (let z = cz - r; z <= cz + r; z++) {
          const list = this.cells.get(Grid.key(x, y, z));
          if (!list) continue;
          for (const i of list) {
            const d = (this.positions[i * 3] - p.x) ** 2 + (this.positions[i * 3 + 1] - p.y) ** 2 + (this.positions[i * 3 + 2] - p.z) ** 2;
            if (d <= max) visit(i, d);
          }
        }
  }
}

/** How much each body point lights up from the memories around it: each memory lights up the points
 *  near it (beyond `reach` its light is below a hundred-thousandth), which is far cheaper than every
 *  body point looking for its nearest memory. */
function glowAround(positions: Float32Array, count: number, pos: THREE.Vector3[], spread: number): Float32Array {
  const glow = new Float32Array(count);
  if (!pos.length) return glow;
  const reach = Math.sqrt(spread * 11.5);
  const body = new Grid(positions, count, reach / 3);
  for (const m of pos)
    body.each(m, reach, (i, d) => {
      const g = Math.exp(-d / spread);
      if (g > glow[i]) glow[i] = g;
    });
  return glow;
}

function centroids(graph: BrainGraph | undefined, pos: THREE.Vector3[], fallback: (slot: number) => THREE.Vector3, push: (c: THREE.Vector3, slot: number) => THREE.Vector3) {
  const nodes = graph?.nodes ?? [];
  const anchors = new Map<number, THREE.Vector3>();
  for (const t of graph?.topics ?? []) {
    const members = pos.filter((_, i) => nodes[i]?.t === t.id);
    const c = new THREE.Vector3();
    members.forEach((p) => c.add(p));
    anchors.set(t.id, push(members.length ? c.divideScalar(members.length) : fallback(t.slot), t.slot));
  }
  return anchors;
}

/** Memories sit on the real brain surface, each topic in its own region. */
export function brainLayout(model: BrainModel, graph: BrainGraph | undefined, budget: number): SceneLayout {
  const count = Math.min(model.count, budget);
  const positions = model.positions.subarray(0, count * 3);
  const surface = new Grid(model.positions, model.count, 0.07);
  const nodes = graph?.nodes ?? [];
  const topics = graph?.topics ?? [];
  const slotOf = new Map(topics.map((t) => [t.id, t.slot]));
  const sizeOf = new Map(topics.map((t) => [t.id, t.size]));

  // Centre of each hemisphere: memories are pushed from there out onto the cortex, so they do not
  // all end up on the flat inner wall between the halves.
  const centre = [new THREE.Vector3(), new THREE.Vector3()];
  const counts = [0, 0];
  for (let i = 0; i < model.count; i++) {
    const h = model.positions[i * 3] < 0 ? 0 : 1;
    centre[h].x += model.positions[i * 3];
    centre[h].y += model.positions[i * 3 + 1];
    centre[h].z += model.positions[i * 3 + 2];
    counts[h]++;
  }
  centre.forEach((c, h) => c.divideScalar(Math.max(1, counts[h])));

  const pos = nodes.map((n) => {
    const rand = rng(hashStr(n.id));
    const slot = slotOf.get(n.t) ?? hashStr(`topic-${n.t}`) % SLOT_COUNT;
    const spread = Math.min(0.55, 0.2 + 0.03 * Math.sqrt(sizeOf.get(n.t) ?? 10));
    const want = region(slot).place(rand, spread);
    if (!isInnerRegion(slot)) {
      const c = centre[want.x < 0 ? 0 : 1];
      want.sub(c).normalize().multiplyScalar(1.25).add(c);
    }
    const i = surface.nearest(want);
    const on = i >= 0 ? new THREE.Vector3(model.positions[i * 3], model.positions[i * 3 + 1], model.positions[i * 3 + 2]) : want;
    // Sit just above the surface, a little apart from neighbours that picked the same spot.
    return on.multiplyScalar(1.015).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.025));
  });

  return {
    cloud: {
      positions,
      normals: model.normals.subarray(0, count * 3),
      crest: model.crest.subarray(0, count),
      glow: glowAround(positions, count, pos, 0.012),
      flow: new Float32Array(count),
    },
    rim: 1,
    flowAmount: 0,
    quietLinks: 0.022,
    nodes: pos,
    links: links(graph, pos, (mid) => mid.multiplyScalar(0.72)),
    anchors: centroids(graph, pos, (slot) => region(slot).center, (c) => c.multiplyScalar(1.12)),
    home: { x: 0.12, y: -Math.PI / 2 + 0.3 },
    radius: 1.12,
    target: new THREE.Vector3(0, 0, 0),
    sway: 0.55,
  };
}
