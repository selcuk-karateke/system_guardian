import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { BrainGraph } from '../../data/apiTypes';
import { locale } from '../settings';
import { loadBrainModel } from './brainModel';
import { brainLayout, freshness, type SceneLayout } from './layouts';

/** Resolves after the next drawn frame, in the browser's next quiet moment (at most 1.5 s later). */
function afterPaint<T>(value: T): Promise<T> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => {
      if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(value), { timeout: 1500 });
      else setTimeout(() => resolve(value), 50);
    }),
  );
}

export interface MemorySceneHandle {
  zoom(factor: number): void;
  reset(): void;
}

export interface SceneFocus {
  /** Changes on every request so the same target can be focused twice. */
  key: number;
  node?: number;
  topic?: number;
}

interface Props {
  graph?: BrainGraph;
  mode: 'mini' | 'full';
  alert?: boolean;
  selected?: number;
  /** Memories to emphasise (a topic or search hits); everything else dims. */
  highlight?: Set<number> | null;
  focus?: SceneFocus;
  onSelect?: (index: number, fly?: boolean) => void;
  onTopic?: (topic: number) => void;
  onOpen?: () => void;
}

const FOV = 36;
const TAN = Math.tan(((FOV / 2) * Math.PI) / 180);
const MIN_DIST = 1.2;
const MAX_DIST = 10;
const CLEAR = 0x050508;
const SEG = 8;

const PALETTE = {
  normal: {
    dim: '#7a5420',
    lit: '#ffbe5a',
    memory: '#ffe0a3',
    talk: '#fff5e1',
    edge: '#ffbe5a',
    pulse: '#fff5e1',
  },
  alert: {
    dim: '#7a1c2c',
    lit: '#ff5566',
    memory: '#ffb43d',
    talk: '#ffa0aa',
    edge: '#ff5566',
    pulse: '#fff0f1',
  },
};

const CLOUD_VERT = /* glsl */ `
  attribute vec3 aNormal;
  attribute float aCrest;
  attribute float aGlow;
  attribute float aFlow;
  attribute float aPhase;
  uniform float uTime;
  uniform float uScale;
  uniform float uSize;
  uniform float uMax;
  uniform float uDim;
  uniform float uScan;
  uniform float uRim;
  uniform float uFlow;
  uniform float uBase;
  varying float vAlpha;
  varying float vHeat;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * aNormal);
    float facing = abs(dot(n, normalize(-mv.xyz)));
    float rim = uRim * pow(1.0 - facing, 2.2);
    float twinkle = 0.78 + 0.22 * sin(uTime * 1.3 + aPhase);
    float scan = uScan * exp(-pow((position.y - sin(uTime * 0.9) * 0.9) / 0.08, 2.0));
    // Energy rises through the wood (bright crest), barely through the leaves.
    float wave = uFlow * aCrest * pow(0.5 + 0.5 * sin(aFlow * 14.0 - uTime * 2.2), 10.0);
    vHeat = clamp(aGlow + scan + wave * 0.8 + rim * 0.35, 0.0, 1.0);
    float near = smoothstep(0.45, 1.2, -mv.z);
    float base = uBase * (0.45 + 0.8 * aCrest);
    vAlpha = (base + 0.35 * rim + 0.32 * aGlow + scan + 0.6 * wave) * twinkle * uDim * near;
    gl_PointSize = clamp(uSize * (0.85 + 0.6 * vHeat) * uScale / -mv.z, 1.2, uMax);
    gl_Position = projectionMatrix * mv;
  }
`;

const CLOUD_FRAG = /* glsl */ `
  uniform vec3 uDimColor;
  uniform vec3 uLitColor;
  varying float vAlpha;
  varying float vHeat;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float a = smoothstep(1.0, 0.0, d);
    vec3 c = mix(uDimColor, uLitColor, vHeat);
    c = mix(c, vec3(1.0), smoothstep(0.8, 1.0, vHeat) * 0.45);
    gl_FragColor = vec4(c * a * vAlpha, 1.0);
  }
`;

const NODE_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSel;
  attribute float aPhase;
  uniform float uTime;
  uniform float uScale;
  uniform float uMax;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSel;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float pulse = 1.0 + aSel * 0.22 * sin(uTime * 4.0) + 0.1 * sin(uTime * 1.6 + aPhase);
    gl_PointSize = clamp(aSize * pulse * uScale / -mv.z, 2.0, uMax);
    gl_Position = projectionMatrix * mv;
    vColor = aColor;
    vAlpha = aAlpha;
    vSel = aSel;
  }
`;

const NODE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSel;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 10.0);
    float halo = (1.0 - d) * 0.3;
    vec3 col = mix(vColor, vec3(1.0), core * 0.45 + vSel * 0.4);
    gl_FragColor = vec4(col * (core + halo) * vAlpha, 1.0);
  }
`;

interface Live {
  apply(): void;
  focus(f: SceneFocus): void;
  zoom(factor: number): void;
  reset(): void;
}

/** KIBO' memory as a real brain in 3D. Every bright point is a real memory. */
export const MemoryScene = forwardRef<MemorySceneHandle, Props>(function MemoryScene(props, ref) {
  const { graph, mode } = props;
  const mountRef = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const sceneRef = useRef<Live | null>(null);

  useImperativeHandle(ref, () => ({
    zoom: (f) => sceneRef.current?.zoom(f),
    reset: () => sceneRef.current?.reset(),
  }));

  const graphKey = `${graph?.builtAt ?? 0}:${graph?.nodes.length ?? 0}:${graph?.building ? 1 : 0}`;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    const full = mode === 'full';
    const g = live.current.graph;

    const note = document.createElement('div');
    note.className = 'scene-note';
    mount.appendChild(note);

    // Built once the browser has drawn and has a quiet moment, so the start screen comes first.
    const ready = loadBrainModel()
      .then(afterPaint)
      .then((m) => brainLayout(m, g, 48_000));
    ready
      .then((layout) => {
        if (!disposed) cleanup = build(layout);
      })
      .catch((error: Error) => {
        if (!disposed) note.textContent = error.message;
      });

    function build(L: SceneLayout): () => void {
      const nodes = g?.nodes ?? [];
      const fresh = freshness(g);
      const pos = L.nodes;

      // The small brain on the start page is drawn exactly like the big one (same points, same glow),
      // only without labels and controls: a small screen showing the memory page.
      const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.setClearColor(CLEAR, 1);
      renderer.domElement.className = 'brain-canvas';
      mount!.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
      const group = new THREE.Group();
      scene.add(group);
      const disposables: { dispose(): void }[] = [];
      // Pure light: colours add up and the canvas alpha stays untouched.
      const light = {
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      } as const;
      const color = (hex: string) => new THREE.Color(hex);

      const composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.32);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      disposables.push(composer, bloom);

      // ---- the body: the brain surface ----
      const count = L.cloud.positions.length / 3;
      const cloudGeo = new THREE.BufferGeometry();
      cloudGeo.setAttribute('position', new THREE.BufferAttribute(L.cloud.positions, 3));
      cloudGeo.setAttribute('aNormal', new THREE.BufferAttribute(L.cloud.normals, 3));
      cloudGeo.setAttribute('aCrest', new THREE.BufferAttribute(L.cloud.crest, 1));
      cloudGeo.setAttribute('aGlow', new THREE.BufferAttribute(L.cloud.glow, 1));
      cloudGeo.setAttribute('aFlow', new THREE.BufferAttribute(L.cloud.flow, 1));
      cloudGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(count).map((_, i) => (i * 2.399) % 6.283), 1));
      const cloudU = {
        uTime: { value: 0 },
        uScale: { value: 400 },
        uSize: { value: 0.013 },
        uMax: { value: 6 },
        uDim: { value: 1 },
        uScan: { value: 0 },
        uRim: { value: L.rim },
        uFlow: { value: L.flowAmount },
        uBase: { value: 0.11 },
        uDimColor: { value: new THREE.Color() },
        uLitColor: { value: new THREE.Color() },
      };
      const cloudMat = new THREE.ShaderMaterial({ uniforms: cloudU, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, ...light });
      group.add(new THREE.Points(cloudGeo, cloudMat));
      disposables.push(cloudGeo, cloudMat);

      // ---- memories ----
      const nodeGeo = new THREE.BufferGeometry();
      const nodeColor = new Float32Array(nodes.length * 3);
      const nodeSize = new Float32Array(nodes.length);
      const nodeAlpha = new Float32Array(nodes.length);
      const nodeSel = new Float32Array(nodes.length);
      nodeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos.flatMap((p) => [p.x, p.y, p.z])), 3));
      nodeGeo.setAttribute('aColor', new THREE.BufferAttribute(nodeColor, 3));
      nodeGeo.setAttribute('aSize', new THREE.BufferAttribute(nodeSize, 1));
      nodeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(nodeAlpha, 1));
      nodeGeo.setAttribute('aSel', new THREE.BufferAttribute(nodeSel, 1));
      nodeGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(nodes.length).map((_, i) => (i * 1.7) % 6.283), 1));
      const nodeU = { uTime: { value: 0 }, uScale: { value: 400 }, uMax: { value: 40 } };
      const nodeMat = new THREE.ShaderMaterial({ uniforms: nodeU, vertexShader: NODE_VERT, fragmentShader: NODE_FRAG, ...light });
      const nodePoints = new THREE.Points(nodeGeo, nodeMat);
      group.add(nodePoints);
      disposables.push(nodeGeo, nodeMat);

      // ---- quiet links between related memories ----
      const linkPos = new Float32Array(L.links.length * SEG * 6);
      L.links.forEach((l, i) => {
        const p = l.curve.getPoints(SEG);
        for (let s = 0; s < SEG; s++) linkPos.set([p[s].x, p[s].y, p[s].z, p[s + 1].x, p[s + 1].y, p[s + 1].z], (i * SEG + s) * 6);
      });
      const linkColor = new Float32Array(linkPos.length);
      const linkGeo = new THREE.BufferGeometry();
      linkGeo.setAttribute('position', new THREE.BufferAttribute(linkPos, 3));
      linkGeo.setAttribute('color', new THREE.BufferAttribute(linkColor, 3));
      const linkMat = new THREE.LineBasicMaterial({ vertexColors: true, ...light });
      group.add(new THREE.LineSegments(linkGeo, linkMat));
      disposables.push(linkGeo, linkMat);

      // ---- the chain of the selected memory (recall paths) ----
      const chainGeo = new THREE.BufferGeometry();
      const chainMat = new THREE.LineBasicMaterial({ vertexColors: true, ...light });
      group.add(new THREE.LineSegments(chainGeo, chainMat));
      disposables.push(chainGeo, chainMat);

      // ---- orb on the selected memory ----
      const orbGeo = new THREE.BufferGeometry();
      orbGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      orbGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(6), 3));
      orbGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([0.42, 0.16]), 1));
      orbGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array([0.35, 1.5]), 1));
      orbGeo.setAttribute('aSel', new THREE.BufferAttribute(new Float32Array([1, 1]), 1));
      orbGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(2), 1));
      const orbMat = new THREE.ShaderMaterial({ uniforms: nodeU, vertexShader: NODE_VERT, fragmentShader: NODE_FRAG, ...light });
      const orb = new THREE.Points(orbGeo, orbMat);
      orb.visible = false;
      group.add(orb);
      disposables.push(orbGeo, orbMat);

      // ---- light pulses along the links between memories ----
      type Track = (t: number, out: THREE.Vector3) => void;
      const linkTrack = (i: number): Track => (t, out) => {
        out.copy(L.links[i].curve.getPoint(Math.max(0, Math.min(1, t))));
      };
      const baseTracks: Track[] = L.links.map((_, i) => linkTrack(i));
      let tracks: Track[] = baseTracks;
      const pulseCount = baseTracks.length ? 48 : 0;
      const pulses = Array.from({ length: pulseCount }, (_, i) => ({ track: i % baseTracks.length, t: (i * 0.37) % 1, speed: 0.4 + ((i * 0.61) % 1) * 0.35 }));
      const pulsePos = new Float32Array(pulseCount * 3);
      const pulseGeo = new THREE.BufferGeometry();
      const fill = (v: number) => new THREE.BufferAttribute(new Float32Array(pulseCount).fill(v), 1);
      pulseGeo.setAttribute('position', new THREE.BufferAttribute(pulsePos, 3));
      pulseGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(pulseCount * 3), 3));
      pulseGeo.setAttribute('aSize', fill(0.045));
      pulseGeo.setAttribute('aAlpha', fill(0.95));
      pulseGeo.setAttribute('aSel', fill(0));
      pulseGeo.setAttribute('aPhase', fill(0));
      const pulseMat = new THREE.ShaderMaterial({ uniforms: nodeU, vertexShader: NODE_VERT, fragmentShader: NODE_FRAG, ...light });
      group.add(new THREE.Points(pulseGeo, pulseMat));
      disposables.push(pulseGeo, pulseMat);

      // ---- DOM overlays: topic names, tooltip, floating cards around the orb ----
      const overlay = document.createElement('div');
      overlay.className = 'brain-labels';
      mount!.appendChild(overlay);
      const labels = full
        ? [...(g?.topics ?? [])]
            .sort((a, b) => b.size - a.size)
            .slice(0, 14)
            .map((t) => {
              const el = document.createElement('button');
              el.className = 'brain-label';
              el.textContent = t.label;
              el.addEventListener('click', () => live.current.onTopic?.(t.id));
              overlay.appendChild(el);
              return { el, topic: t.id, at: L.anchors.get(t.id) ?? new THREE.Vector3() };
            })
        : [];
      const beams = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      beams.setAttribute('class', 'brain-beams');
      overlay.appendChild(beams);
      let cards: { el: HTMLButtonElement; line: SVGLineElement; index: number }[] = [];
      const tooltip = document.createElement('div');
      tooltip.className = 'brain-tooltip';
      mount!.appendChild(tooltip);

      // ---- neighbours of a memory, strongest first ----
      const neighbours = (i: number) =>
        L.links
          .filter((l) => l.a === i || l.b === i)
          .sort((x, y) => y.w - x.w)
          .map((l) => (l.a === i ? l.b : l.a));

      const apply = () => {
        const p = live.current;
        const pal = p.alert ? PALETTE.alert : PALETTE.normal;
        const hl = p.highlight && p.highlight.size ? p.highlight : null;
        const sel = p.selected ?? -1;
        const near = sel >= 0 ? neighbours(sel).slice(0, 6) : [];
        const nearSet = new Set(near);
        cloudU.uDimColor.value.copy(color(pal.dim));
        cloudU.uLitColor.value.copy(color(pal.lit));
        cloudU.uDim.value = hl || sel >= 0 ? 0.6 : 1;

        const cMem = color(pal.memory);
        const cTalk = color(pal.talk);
        nodes.forEach((n, i) => {
          const c = n.src === 'm' ? cMem : cTalk;
          nodeColor.set([c.r, c.g, c.b], i * 3);
          const on = (!hl || hl.has(i)) && (sel < 0 || i === sel || nearSet.has(i) || !!hl);
          const base = n.src === 'm' ? 0.06 : 0.048;
          const life = 0.55 + 0.45 * fresh[i];
          nodeSize[i] = i === sel ? base * 1.6 : nearSet.has(i) ? base * 1.5 : on && hl ? base * 1.3 : base;
          nodeAlpha[i] = i === sel ? 1.3 : nearSet.has(i) ? 1.1 : on ? (hl ? 1 : 0.55 * life) : 0.08;
          nodeSel[i] = i === sel ? 1 : 0;
        });
        for (const name of ['aColor', 'aSize', 'aAlpha', 'aSel']) nodeGeo.getAttribute(name).needsUpdate = true;

        const ce = color(pal.edge);
        const quiet = L.quietLinks;
        L.links.forEach((l, i) => {
          const on = hl ? hl.has(l.a) && hl.has(l.b) : l.w >= 1;
          const k = (on ? (hl ? (L.flowAmount ? 0.2 : 0.35) : quiet) : hl ? 0.008 : quiet * 0.4) * Math.min(1.5, 0.7 + l.w * 0.2);
          for (let v = 0; v < SEG * 2; v++) linkColor.set([ce.r * k, ce.g * k, ce.b * k], (i * SEG * 2 + v) * 3);
        });
        linkGeo.getAttribute('color').needsUpdate = true;

        // Recall chain: bright to the direct neighbours, softer one step further.
        const cp = color(pal.pulse);
        const cPos: number[] = [];
        const cCol: number[] = [];
        const addPoly = (pts: THREE.Vector3[], k: number) => {
          for (let s = 0; s + 1 < pts.length; s++) {
            cPos.push(pts[s].x, pts[s].y, pts[s].z, pts[s + 1].x, pts[s + 1].y, pts[s + 1].z);
            cCol.push(cp.r * k, cp.g * k, cp.b * k, cp.r * k, cp.g * k, cp.b * k);
          }
        };
        const chainTracks: Track[] = [];
        if (sel >= 0) {
          const seen = new Set<number>([sel]);
          L.links.forEach((l, i) => {
            if (l.a !== sel && l.b !== sel) return;
            addPoly(l.curve.getPoints(SEG * 2), 0.85);
            chainTracks.push(linkTrack(i));
            seen.add(l.a === sel ? l.b : l.a);
          });
          L.links.forEach((l, i) => {
            const one = nearSet.has(l.a) || nearSet.has(l.b);
            if (!one || l.a === sel || l.b === sel || (seen.has(l.a) && seen.has(l.b) && !nearSet.has(l.a) && !nearSet.has(l.b))) return;
            addPoly(l.curve.getPoints(SEG * 2), 0.28);
            chainTracks.push(linkTrack(i));
          });
          const at = pos[sel];
          const op = orbGeo.getAttribute('position') as THREE.BufferAttribute;
          op.setXYZ(0, at.x, at.y, at.z);
          op.setXYZ(1, at.x, at.y, at.z);
          op.needsUpdate = true;
          const oc = orbGeo.getAttribute('aColor') as THREE.BufferAttribute;
          const c = nodes[sel]?.src === 'm' ? cMem : cTalk;
          oc.setXYZ(0, c.r, c.g, c.b);
          oc.setXYZ(1, 1, 1, 1);
          oc.needsUpdate = true;
        }
        orb.visible = sel >= 0;
        chainGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
        chainGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
        tracks = chainTracks.length ? chainTracks : baseTracks;

        const pc = pulseGeo.getAttribute('aColor') as THREE.BufferAttribute;
        for (let i = 0; i < pulseCount; i++) pc.setXYZ(i, cp.r, cp.g, cp.b);
        pc.needsUpdate = true;

        labels.forEach((l) => l.el.classList.toggle('is-dim', (!!hl && !nodes.some((n, i) => n.t === l.topic && hl.has(i))) || sel >= 0));

        // Floating cards of the related memories around the orb.
        for (const c of cards) {
          c.el.remove();
          c.line.remove();
        }
        cards = full
          ? near.map((index) => {
              const n = nodes[index];
              const el = document.createElement('button');
              el.className = `brain-float ${n.src === 'm' ? 'is-memory' : 'is-talk'}`;
              const title = document.createElement('strong');
              title.textContent = n.title;
              const meta = document.createElement('span');
              meta.textContent = n.at ? new Date(n.at).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
              el.append(title, meta);
              el.addEventListener('click', () => live.current.onSelect?.(index, true));
              overlay.appendChild(el);
              const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
              beams.appendChild(line);
              return { el, line, index };
            })
          : [];
      };

      // ---- camera and motion ----
      let rotX = L.home.x;
      let rotY = L.home.y;
      let target: { x: number; y: number } | null = null;
      let homeDist = 5;
      let targetDist = homeDist;
      let dist = homeDist;
      let zoomed = false;
      let lastTouch = -1e9;
      let time = 0;
      let width = 1;
      let height = 1;

      const fit = () => {
        width = Math.max(1, mount!.clientWidth);
        height = Math.max(1, mount!.clientHeight);
        renderer.setSize(width, height, false);
        composer.setSize(width, height);
        bloom.resolution.set(width / 2, height / 2);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        const scale = (height * renderer.getPixelRatio()) / (2 * TAN);
        cloudU.uScale.value = scale;
        nodeU.uScale.value = scale;
        cloudU.uMax.value = 6 * renderer.getPixelRatio();
        nodeU.uMax.value = 40 * renderer.getPixelRatio();
        homeDist = (L.radius / TAN / Math.min(1, camera.aspect * 0.9)) * (full ? 1.08 : 0.82);
        if (!zoomed) targetDist = homeDist;
      };
      fit();
      dist = targetDist;

      const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
      const focusOn = (p: THREE.Vector3, close: number) => {
        const q = p.clone().sub(L.target);
        const yaw = Math.atan2(-q.x, q.z);
        const pitch = Math.max(-1.1, Math.min(1.1, Math.atan2(q.y, Math.hypot(q.x, q.z)) * 0.8));
        target = { x: pitch, y: rotY + wrap(yaw - rotY) };
        targetDist = Math.min(targetDist, close);
        zoomed = true;
        lastTouch = performance.now();
      };

      // ---- picking ----
      const raycaster = new THREE.Raycaster();
      const ndc = new THREE.Vector2();
      const pick = (clientX: number, clientY: number): number => {
        if (!nodes.length) return -1;
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        raycaster.params.Points = { threshold: 0.035 * (dist / 4.5) };
        let best = -1;
        let bestScore = Infinity;
        for (const h of raycaster.intersectObject(nodePoints)) {
          const i = h.index ?? -1;
          if (i < 0) continue;
          const score = (h.distanceToRay ?? 1) + (nodeAlpha[i] < 0.3 ? 1 : 0) + h.distance * 0.002;
          if (score < bestScore) {
            bestScore = score;
            best = i;
          }
        }
        return best;
      };

      const el = renderer.domElement;
      const listeners: [EventTarget, string, EventListener, AddEventListenerOptions?][] = [];
      const on = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void, opts?: AddEventListenerOptions) => {
        t.addEventListener(type, fn as EventListener, opts);
        listeners.push([t, type, fn as EventListener, opts]);
      };

      let hover = -1;
      const showTooltip = (i: number, clientX: number, clientY: number) => {
        if (i !== hover) {
          hover = i;
          el.style.cursor = i >= 0 ? 'pointer' : full ? 'grab' : 'pointer';
          tooltip.textContent = i >= 0 ? nodes[i].title : '';
          tooltip.classList.toggle('is-on', i >= 0);
        }
        if (i >= 0) {
          const rect = mount!.getBoundingClientRect();
          const s = rect.width / Math.max(1, mount!.offsetWidth);
          tooltip.style.transform = `translate(${(clientX - rect.left) / s + 14}px, ${(clientY - rect.top) / s + 10}px)`;
        }
      };

      if (full) {
        el.style.touchAction = 'none';
        el.style.cursor = 'grab';
        const pointers = new Map<number, { x: number; y: number }>();
        let down = { t: 0 };
        let moved = 0;
        let pinch = { start: 0, dist: 0 };
        const spread = () => {
          const [a, b] = [...pointers.values()];
          return Math.hypot(a.x - b.x, a.y - b.y);
        };
        on<PointerEvent>(el, 'pointerdown', (e) => {
          el.setPointerCapture(e.pointerId);
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.size === 1) {
            down = { t: performance.now() };
            moved = 0;
          } else if (pointers.size === 2) {
            pinch = { start: spread(), dist: targetDist };
            moved += 20;
          }
        });
        on<PointerEvent>(el, 'pointermove', (e) => {
          const prev = pointers.get(e.pointerId);
          if (!prev) {
            showTooltip(pick(e.clientX, e.clientY), e.clientX, e.clientY);
            return;
          }
          const dx = e.clientX - prev.x;
          const dy = e.clientY - prev.y;
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          lastTouch = performance.now();
          if (pointers.size === 1) {
            moved += Math.abs(dx) + Math.abs(dy);
            if (moved > 5) {
              target = null;
              rotY += dx * 0.0065;
              rotX = Math.max(-1.3, Math.min(1.3, rotX + dy * 0.0065));
              el.style.cursor = 'grabbing';
              showTooltip(-1, 0, 0);
            }
          } else if (pointers.size === 2 && pinch.start > 0) {
            targetDist = Math.max(MIN_DIST, Math.min(MAX_DIST, (pinch.dist * pinch.start) / Math.max(1, spread())));
            zoomed = true;
          }
        });
        const up = (e: PointerEvent) => {
          if (!pointers.has(e.pointerId)) return;
          pointers.delete(e.pointerId);
          el.style.cursor = hover >= 0 ? 'pointer' : 'grab';
          if (pointers.size === 0 && moved <= 5 && performance.now() - down.t < 600) live.current.onSelect?.(pick(e.clientX, e.clientY), false);
        };
        on<PointerEvent>(el, 'pointerup', up);
        on<PointerEvent>(el, 'pointercancel', up);
        on<PointerEvent>(el, 'pointerleave', () => showTooltip(-1, 0, 0));
        on<WheelEvent>(
          el,
          'wheel',
          (e) => {
            e.preventDefault();
            targetDist = Math.max(MIN_DIST, Math.min(MAX_DIST, targetDist * Math.exp(e.deltaY * 0.0011)));
            zoomed = true;
            lastTouch = performance.now();
          },
          { passive: false },
        );
      } else {
        el.style.cursor = 'pointer';
        on<MouseEvent>(el, 'click', () => live.current.onOpen?.());
      }

      // ---- render loop, paused when hidden ----
      let visible = true;
      const io = new IntersectionObserver((entries) => {
        visible = entries.some((e) => e.isIntersecting);
      });
      io.observe(mount!);
      const ro = new ResizeObserver(fit);
      ro.observe(mount!);

      const world = new THREE.Vector3();
      const screen = (p: THREE.Vector3) => {
        world.copy(p).applyMatrix4(group.matrixWorld);
        const facing = world.clone().sub(camera.position).normalize().dot(world.clone().normalize());
        world.project(camera);
        return { x: (world.x * 0.5 + 0.5) * width, y: (-world.y * 0.5 + 0.5) * height, facing };
      };
      const tmp = new THREE.Vector3();
      let raf = 0;
      let last = performance.now();
      // The small brain turns slowly: 30 frames a second are plenty; the big one gets 60.
      const gap = full ? 1000 / 60 : 1000 / 30;
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (!visible || document.hidden || now - last < gap - 2) return;
        // The first frame's timestamp can be a little older than the setup time.
        const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
        last = now;
        time += dt;

        const idle = now - lastTouch > 6000 && (live.current.selected ?? -1) < 0;
        if (target) {
          const k = Math.min(1, dt * 3.2);
          rotX += (target.x - rotX) * k;
          rotY += (target.y - rotY) * k;
          if (Math.abs(target.x - rotX) + Math.abs(target.y - rotY) < 0.002) target = null;
        } else if (idle && L.sway) {
          const wantY = L.home.y + Math.sin(time * 0.13) * L.sway;
          const wantX = L.home.x + Math.sin(time * 0.09) * 0.07;
          const k = Math.min(1, dt * 0.6);
          rotY += wrap(wantY - rotY) * k;
          rotX += (wantX - rotX) * k;
        } else if (idle) {
          rotY += dt * (full ? 0.1 : 0.16);
        }
        dist += (targetDist - dist) * Math.min(1, dt * 5);
        group.rotation.set(rotX, rotY, 0);
        camera.position.set(L.target.x, L.target.y, L.target.z + dist);
        camera.lookAt(L.target);

        cloudU.uTime.value = time;
        cloudU.uScan.value = live.current.graph?.building || !nodes.length ? 0.9 : 0;
        nodeU.uTime.value = time;

        for (let i = 0; i < pulseCount && tracks.length; i++) {
          const p = pulses[i];
          p.t += dt * p.speed;
          if (p.t >= 1 || p.track >= tracks.length) {
            p.t = 0;
            p.track = Math.floor(Math.random() * tracks.length);
          }
          tracks[p.track](p.t, tmp);
          pulsePos.set([tmp.x, tmp.y, tmp.z], i * 3);
        }
        if (pulseCount) pulseGeo.getAttribute('position').needsUpdate = true;

        if (labels.length || cards.length) {
          group.updateMatrixWorld();
          camera.updateMatrixWorld();
          for (const l of labels) {
            const s = screen(l.at);
            const fade = Math.max(0, Math.min(1, (-s.facing + 0.35) / 0.5));
            l.el.style.transform = `translate(-50%, -50%) translate(${s.x}px, ${s.y}px)`;
            l.el.style.opacity = String(fade * (l.el.classList.contains('is-dim') ? 0.22 : 1));
            l.el.style.pointerEvents = fade > 0.5 ? 'auto' : 'none';
          }
          const sel = live.current.selected ?? -1;
          if (cards.length && sel >= 0 && pos[sel]) {
            const o = screen(pos[sel]);
            const radius = Math.min(width, height) * 0.3;
            const dirs = cards.map((c) => {
              const s = screen(pos[c.index]);
              return Math.atan2(s.y - o.y, s.x - o.x);
            });
            // Spread the cards evenly around the orb, in the order their memories lie.
            const order = dirs.map((a, i) => [a, i] as const).sort((a, b) => a[0] - b[0]);
            const start = order[0]?.[0] ?? 0;
            order.forEach(([, i], k) => {
              const a = start + (k / cards.length) * Math.PI * 2;
              const x = Math.max(90, Math.min(width - 90, o.x + Math.cos(a) * radius * 1.25));
              const y = Math.max(40, Math.min(height - 40, o.y + Math.sin(a) * radius * 0.85));
              const c = cards[i];
              c.el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
              c.line.setAttribute('x1', String(o.x));
              c.line.setAttribute('y1', String(o.y));
              c.line.setAttribute('x2', String(x));
              c.line.setAttribute('y2', String(y));
            });
          }
        }
        composer.render();
      };
      raf = requestAnimationFrame(tick);

      sceneRef.current = {
        apply,
        focus: (f) => {
          if (f.node !== undefined && pos[f.node]) focusOn(pos[f.node], 3.1);
          else if (f.topic !== undefined && L.anchors.has(f.topic)) focusOn(L.anchors.get(f.topic)!, 3.8);
        },
        zoom: (factor) => {
          targetDist = Math.max(MIN_DIST, Math.min(MAX_DIST, targetDist * factor));
          zoomed = true;
          lastTouch = performance.now();
        },
        reset: () => {
          target = { x: L.home.x, y: rotY + wrap(L.home.y - rotY) };
          zoomed = false;
          targetDist = homeDist;
          lastTouch = performance.now();
        },
      };
      apply();
      if (live.current.focus) sceneRef.current.focus(live.current.focus);

      return () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        for (const [t, type, fn, opts] of listeners) t.removeEventListener(type, fn, opts);
        disposables.forEach((d) => d.dispose());
        renderer.dispose();
        renderer.domElement.remove();
        overlay.remove();
        tooltip.remove();
        sceneRef.current = null;
      };
    }

    return () => {
      disposed = true;
      cleanup?.();
      note.remove();
    };
    // The scene is rebuilt only when the memory itself or the layout changed; props are read live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey, mode]);

  useEffect(() => {
    sceneRef.current?.apply();
  }, [props.selected, props.highlight, props.alert, graphKey]);

  const focusKey = props.focus?.key;
  useEffect(() => {
    if (props.focus) sceneRef.current?.focus(props.focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  return <div ref={mountRef} className={`brain-scene is-${mode}`} />;
});
