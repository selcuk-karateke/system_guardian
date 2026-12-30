import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pseudo } from './random';
import { voiceFrame } from '../voice/voice';

/** Tint while Operator speaks: the ring shows it is listening. */
const LISTEN = new THREE.Color('#ffe0a3');

const VIEW_H = 3.8;
const DEG = Math.PI / 180;

const COLORS = {
  cyan: new THREE.Color('#ffbe5a'),
  bright: new THREE.Color('#fff5e1'),
  deep: new THREE.Color('#7a5420'),
  amber: new THREE.Color('#ffb43d'),
  red: new THREE.Color('#ff4d5e'),
  redBright: new THREE.Color('#ffc4ca'),
  redDeep: new THREE.Color('#5c1320'),
  orange: new THREE.Color('#ff7a3d'),
};

type Colored = THREE.Material & { color: THREE.Color };
interface Tinted {
  mat: Colored;
  base: THREE.Color;
  alert: THREE.Color;
}

const ALERT_OF = new Map<THREE.Color, THREE.Color>([
  [COLORS.cyan, COLORS.red],
  [COLORS.bright, COLORS.redBright],
  [COLORS.deep, COLORS.redDeep],
  [COLORS.amber, COLORS.orange],
]);

/**
 * The film-style K.I.B.O. emblem: counter-rotating tick rings, segmented bands,
 * an amber arc, dashed rings and a radar sweep over a faint blueprint, with bloom.
 * `activity` (0..1) speeds it up and makes it pulse; `alert` fades it to red;
 * `backdrop={false}` leaves out the blueprint (start-up screen, logo); `compact` keeps the glow
 * low so the rings stay sharp when it is drawn small (logo). `voice` makes it the face of a talk:
 * it pulses with KIBO's voice, turns green-cyan while Operator speaks and slows down while thinking.
 */
export function JarvisCore({
  activity,
  alert,
  backdrop = true,
  compact = false,
  voice = false,
}: {
  activity: number;
  alert: boolean;
  backdrop?: boolean;
  compact?: boolean;
  voice?: boolean;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const params = useRef({ activity, alert });

  useEffect(() => {
    params.current = { activity, alert };
  }, [activity, alert]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, VIEW_H / 2, -VIEW_H / 2, -10, 10);
    camera.position.z = 5;

    const disposables: { dispose(): void }[] = [];
    const tinted: Tinted[] = [];
    const track = <T extends { dispose(): void }>(o: T): T => {
      disposables.push(o);
      return o;
    };

    const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;
    const lineMat = (color: THREE.Color, opacity: number): THREE.LineBasicMaterial => {
      const mat = track(new THREE.LineBasicMaterial({ color, opacity, ...additive }));
      tinted.push({ mat, base: color, alert: ALERT_OF.get(color) ?? COLORS.red });
      return mat;
    };
    const fillMat = (color: THREE.Color, opacity: number): THREE.MeshBasicMaterial => {
      const mat = track(new THREE.MeshBasicMaterial({ color, opacity, side: THREE.DoubleSide, ...additive }));
      tinted.push({ mat, base: color, alert: ALERT_OF.get(color) ?? COLORS.red });
      return mat;
    };

    const arcGeo = (inner: number, outer: number, startDeg: number, lenDeg: number) =>
      new THREE.RingGeometry(inner, outer, Math.max(8, Math.round(lenDeg / 2)), 1, startDeg * DEG, lenDeg * DEG);

    const circleGeo = (r: number, seg = 256) => {
      const pts: number[] = [];
      for (let i = 0; i <= seg; i++) pts.push(Math.cos((i / seg) * Math.PI * 2) * r, Math.sin((i / seg) * Math.PI * 2) * r, 0);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      return track(g);
    };

    const ticksGeo = (r: number, count: number, len: number, longEvery: number, longLen: number, inward = true) => {
      const pts: number[] = [];
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const l = i % longEvery === 0 ? longLen : len;
        const r2 = inward ? r - l : r + l;
        pts.push(Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(a) * r2, Math.sin(a) * r2, 0);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      return track(g);
    };

    const merged = (geos: THREE.BufferGeometry[]) => {
      const m = track(mergeGeometries(geos)!);
      geos.forEach((g) => g.dispose());
      return m;
    };

    // ---- blueprint backdrop (does not sway) ----
    const blueprint = new THREE.Group();
    blueprint.position.z = -2;
    scene.add(blueprint);
    if (backdrop) {
      const pts: number[] = [];
      for (let i = 0; i < 46; i++) {
        let x = (pseudo(i * 3.1) - 0.5) * 9;
        let y = (pseudo(i * 7.7) - 0.5) * 3.8;
        for (let s = 0; s < 4; s++) {
          const horizontal = (i + s) % 2 === 0;
          const len = 0.2 + pseudo(i * 11 + s) * 0.9;
          const nx = horizontal ? x + (pseudo(i + s * 5) > 0.5 ? len : -len) : x;
          const ny = horizontal ? y : y + (pseudo(i * 2 + s) > 0.5 ? len : -len) * 0.6;
          pts.push(x, y, 0, nx, ny, 0);
          x = nx;
          y = ny;
        }
      }
      for (let i = 0; i < 14; i++) {
        const x = (pseudo(i * 13.3) - 0.5) * 8.5;
        const y = (pseudo(i * 5.9) - 0.5) * 3.4;
        const w = 0.15 + pseudo(i * 2.2) * 0.5;
        const h = 0.1 + pseudo(i * 4.4) * 0.3;
        pts.push(x, y, 0, x + w, y, 0, x + w, y, 0, x + w, y + h, 0, x + w, y + h, 0, x, y + h, 0, x, y + h, 0, x, y, 0);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      blueprint.add(new THREE.LineSegments(track(g), lineMat(COLORS.cyan, 0.07)));
      blueprint.add(new THREE.LineSegments(ticksGeo(2.35, 240, 0.02, 10, 0.05, false), lineMat(COLORS.cyan, 0.12)));
    }

    // ---- emblem ----
    const emblem = new THREE.Group();
    scene.add(emblem);
    const spin: { obj: THREE.Object3D; speed: number; boost: number }[] = [];
    const layer = (speed: number, boost = 0) => {
      const g = new THREE.Group();
      emblem.add(g);
      spin.push({ obj: g, speed, boost });
      return g;
    };

    const disc = new THREE.Mesh(
      track(new THREE.CircleGeometry(0.9, 96)),
      track(new THREE.MeshBasicMaterial({ color: 0x031423, transparent: true, opacity: 0.85, depthWrite: false })),
    );
    disc.renderOrder = -1;
    emblem.add(disc);

    const outer = layer(0.015);
    outer.add(new THREE.LineSegments(ticksGeo(1.72, 180, 0.035, 5, 0.075), lineMat(COLORS.cyan, 0.6)));
    outer.add(new THREE.Line(circleGeo(1.745), lineMat(COLORS.cyan, 0.4)));
    outer.add(new THREE.Line(circleGeo(1.6), lineMat(COLORS.cyan, 0.22)));

    const brackets = layer(0);
    for (const a of [45, 135, 225, 315]) brackets.add(new THREE.Mesh(track(arcGeo(1.79, 1.84, a - 7, 14)), fillMat(COLORS.cyan, 0.8)));

    const band = layer(-0.04, -0.06);
    band.add(new THREE.Mesh(track(arcGeo(1.36, 1.54, 0, 360)), fillMat(COLORS.deep, 0.22)));
    band.add(
      new THREE.Mesh(
        merged([[8, 70], [96, 38], [150, 88], [252, 58], [322, 24]].map(([s, l]) => arcGeo(1.36, 1.54, s, l))),
        fillMat(COLORS.cyan, 0.2),
      ),
    );
    const dimBlocks: THREE.BufferGeometry[] = [];
    const litBlocks: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 72; i++) (pseudo(i * 1.7) > 0.58 ? litBlocks : dimBlocks).push(arcGeo(1.39, 1.51, i * 5 + 0.6, 3.8));
    band.add(new THREE.Mesh(merged(dimBlocks), fillMat(COLORS.cyan, 0.1)));
    band.add(new THREE.Mesh(merged(litBlocks), fillMat(COLORS.cyan, 0.5)));

    const amber = layer(0.06, 0.08);
    amber.add(new THREE.Mesh(track(arcGeo(1.245, 1.29, 138, 58)), fillMat(COLORS.amber, 0.9)));
    amber.add(new THREE.Mesh(track(arcGeo(1.245, 1.29, 206, 6)), fillMat(COLORS.amber, 0.9)));
    amber.add(new THREE.Mesh(track(arcGeo(1.305, 1.315, 120, 110)), fillMat(COLORS.amber, 0.35)));

    const sweep = layer(0.55, 0.9);
    sweep.add(new THREE.Mesh(track(arcGeo(1.12, 1.34, 0, 38)), fillMat(COLORS.cyan, 0.09)));
    sweep.add(new THREE.Mesh(track(arcGeo(1.12, 1.34, 36, 2)), fillMat(COLORS.bright, 0.5)));

    const dashed = layer(-0.1, -0.15);
    {
      const mat = track(
        new THREE.LineDashedMaterial({ color: COLORS.cyan, opacity: 0.55, dashSize: 0.045, gapSize: 0.03, ...additive }),
      );
      tinted.push({ mat, base: COLORS.cyan, alert: COLORS.red });
      const line = new THREE.Line(circleGeo(1.19), mat);
      line.computeLineDistances();
      dashed.add(line);
    }

    const bright = layer(0.2, 0.55);
    const brightMat = fillMat(COLORS.cyan, 0.85);
    bright.add(new THREE.Mesh(merged([0, 120, 240].map((s) => arcGeo(1.02, 1.1, s, 74))), brightMat));
    bright.add(new THREE.Mesh(merged([80, 200, 320].map((s) => arcGeo(1.035, 1.085, s, 6))), fillMat(COLORS.cyan, 0.7)));

    const innerRing = layer(-0.03, -0.05);
    innerRing.add(new THREE.Line(circleGeo(0.95), lineMat(COLORS.cyan, 0.45)));
    innerRing.add(new THREE.LineSegments(ticksGeo(0.95, 72, 0.028, 6, 0.06), lineMat(COLORS.cyan, 0.5)));

    const satGeo = track(new THREE.BufferGeometry());
    satGeo.setAttribute('position', new THREE.Float32BufferAttribute([1.6, 0, 0, -1.6, 0, 0], 3));
    const satMat = track(new THREE.PointsMaterial({ color: COLORS.bright, size: compact ? 2 : 7, sizeAttenuation: false, ...additive }));
    tinted.push({ mat: satMat, base: COLORS.bright, alert: COLORS.redBright });
    layer(0.3, 0.4).add(new THREE.Points(satGeo, satMat));

    // ---- post ----
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera, null, new THREE.Color(0x000000), 0));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), compact ? 0.12 : 0.5, compact ? 0.15 : 0.4, 0.22);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const resize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      const aspect = w / h;
      camera.left = (-VIEW_H * aspect) / 2;
      camera.right = (VIEW_H * aspect) / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
      bloom.resolution.set(w, h);
      // Draw right away: a resized canvas is empty until the next frame, which would flash.
      composer.render();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    const clock = new THREE.Clock();
    let raf = 0;
    let t = 0;
    let alertMix = params.current.alert ? 1 : 0;
    let listenMix = 0;
    let level = 0;
    let drawn = 0;

    const frame = (now = performance.now()) => {
      raf = requestAnimationFrame(frame);
      // The rings turn slowly: 30 frames a second are enough, 60 while talking (voice pulse), and
      // never more on a 120/144 Hz screen. Nothing at all while the window is hidden.
      const talking = voice && voiceFrame().mode !== 'idle';
      const powerSave = mount.closest('.hud')?.getAttribute('data-power-save') === '1'
        || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const fps = talking ? 60 : powerSave ? 15 : 30;
      if (document.hidden || now - drawn < 1000 / fps - 2) return;
      drawn = now;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      t += dt;
      const { activity: act, alert: al } = params.current;

      const v = voice ? voiceFrame() : null;
      const talkMode = v?.mode ?? 'idle';
      level += ((v?.level ?? 0) - level) * Math.min(1, rawDt * 14);
      const listening = talkMode === 'listening' && level > 0.04;
      listenMix += ((listening ? 1 : 0) - listenMix) * Math.min(1, rawDt * 3);

      alertMix += ((al ? 1 : 0) - alertMix) * Math.min(1, rawDt * 4);
      for (const { mat, base, alert: target } of tinted) {
        mat.color.copy(base).lerp(target, alertMix);
        if (listenMix > 0.002) mat.color.lerp(LISTEN, listenMix * 0.55);
      }

      const talkSpeed = talkMode === 'thinking' ? 0.45 : talkMode === 'speaking' ? 1 + level * 1.5 : 1;
      const speed = (al ? 2.2 : 0.7 + act * 0.8) * talkSpeed;
      for (const s of spin) s.obj.rotation.z += dt * (s.speed + s.boost * act) * speed;

      const pulse = Math.sin(t * (al ? 8 : 1.6 + act * 2.4)) * 0.5 + 0.5;
      bright.scale.setScalar(1 + pulse * 0.012 * (1 + act));
      brightMat.opacity = 0.6 + pulse * 0.3;
      bloom.strength = (compact ? 0.1 : 0.42) + pulse * (compact ? 0.05 : 0.15) + (al ? 0.1 : 0) + level * 0.55;
      emblem.scale.setScalar(1 + level * (talkMode === 'speaking' ? 0.07 : 0.035));

      const sway = powerSave ? 0 : 1;
      emblem.rotation.x = Math.sin(t * 0.33) * 0.14 * sway;
      emblem.rotation.y = Math.cos(t * 0.27) * 0.18 * sway;
      blueprint.position.x = Math.sin(t * 0.05) * 0.15 * sway;

      composer.render();
    };
    frame();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      composer.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mountRef} className="core-canvas" />;
}
