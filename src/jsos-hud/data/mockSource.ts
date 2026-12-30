import { PORTABLE_HUD, DEFAULT_OPERATOR } from './hudIdentity';
import type {
  Agent,
  CoreItem,
  DashboardSource,
  DashboardState,
  FeedItem,
  LlmProvider,
  NodeInfo,
  TimelineItem,
} from './types';

type FeedTemplate = Omit<FeedItem, 'id' | 'at'>;

const L = (de: string, en: string) => ({ de, en });

const FEED_POOL: FeedTemplate[] = [
  { title: L('PR #159745 bereit für Review', 'PR #159745 ready for review'), sub: L('ClawSweeper · keine Befunde', 'ClawSweeper · no findings'), tag: 'INFO', tone: 'cyan', icon: 'pr' },
  { title: L('Lane 3: Tests fehlgeschlagen', 'Lane 3: tests failed'), sub: 'android · GatewayDiagnosticsTest', tag: 'WARN', tone: 'amber', icon: 'warn' },
  { title: L('Robo hat Screenshots hochgeladen', 'Robo uploaded screenshots'), sub: L('Vorher / Nachher · 280 px', 'Before / after · 280 px'), tag: 'TIP', tone: 'green', icon: 'robot' },
  { title: L('CI grün für #159778', 'CI green for #159778'), sub: L('57 Jobs erfolgreich', '57 jobs passed'), tag: 'DONE', tone: 'green', icon: 'check' },
  { title: L('Freigabe nötig: exec auf VPS', 'Approval needed: exec on VPS'), sub: L('Lane 2 wartet auf dich', 'Lane 2 is waiting for you'), tag: 'WARN', tone: 'amber', icon: 'approval' },
  { title: L('Kosten heute: 4,12 $', 'Cost today: $4.12'), sub: 'Claude 71 % · Codex 29 %', tag: 'LIVE', tone: 'cyan', icon: 'cost' },
  { title: L('PR #159767 gemergt', 'PR #159767 merged'), sub: 'feat(android): browser card', tag: 'DONE', tone: 'purple', icon: 'merge' },
  { title: L('Codex-Review abgeschlossen', 'Codex review finished'), sub: L('scoped-clean · keine P0–P2', 'scoped-clean · no P0–P2'), tag: 'INFO', tone: 'blue', icon: 'code' },
  { title: L('CPU-Last auf dem VPS bei 18 %', 'CPU load on the VPS at 18 %'), sub: L('Systemlast normal', 'System load normal'), tag: 'LIVE', tone: 'cyan', icon: 'cpu' },
  { title: L('Deep-Work-Block 14–16 Uhr', 'Deep work block 2–4 pm'), sub: L('Benachrichtigungen gedämpft', 'Notifications muted'), tag: 'TIP', tone: 'green', icon: 'focus' },
];

const AGENTS: Agent[] = [
  { id: 'robo', name: 'Robo', role: 'PR Agent', status: 'active', tone: 'green', icon: 'robot' },
  { id: 'codex', name: 'Codex Lane', role: 'Code Review', status: 'active', tone: 'cyan', icon: 'code' },
  { id: 'claude', name: 'Claude Code', role: 'Lead Engineer', status: 'active', tone: 'purple', icon: 'terminal' },
  { id: 'browser', name: 'Browser Agent', role: 'Web Tasks', status: 'standby', tone: 'amber', icon: 'browser' },
  { id: 'memory', name: 'Memory Agent', role: 'Recall', status: 'standby', tone: 'blue', icon: 'database' },
  { id: 'system', name: 'System Agent', role: 'Health', status: 'done', tone: 'green', icon: 'shield' },
];

const TIMELINE: TimelineItem[] = [
  { id: 't1', time: '09:30', title: 'Daily Standup', status: 'done', eta: L('Erledigt', 'Done'), progress: 1, tone: 'cyan' },
  { id: 't2', time: '11:00', title: 'PR #159745 Review', status: 'running', eta: 'in 42 min', progress: 0.62, tone: 'cyan' },
  { id: 't3', time: '14:00', title: 'Deep-Work: Android 8.2', status: 'upcoming', eta: 'in 2 h 42 min', progress: 0.18, tone: 'amber' },
  { id: 't4', time: '16:30', title: 'Design Review · Command Center', status: 'upcoming', eta: 'in 5 h 12 min', progress: 0.06, tone: 'purple' },
];

const LLMS: LlmProvider[] = [
  { id: 'claude', name: 'Claude', detail: 'Opus 5.5', status: 'connected', initial: 'C' },
  { id: 'codex', name: 'Codex', detail: 'Lanes & Reviews', status: 'connected', initial: 'X' },
  { id: 'ollama', name: 'Ollama Cloud', detail: L('6 Modelle', '6 models'), status: 'connected', initial: 'O' },
  { id: 'deepseek', name: 'DeepSeek', detail: 'v4 Flash · Pro', status: 'connected', initial: 'D' },
  { id: 'kimi', name: 'Kimi', detail: 'K3', status: 'standby', initial: 'K' },
  { id: 'glm', name: 'GLM', detail: '5.3 · Flash', status: 'standby', initial: 'G' },
  { id: 'qwen', name: 'Qwen', detail: '3.5 · 397B', status: 'standby', initial: 'Q' },
  { id: 'embed', name: 'Embeddings', detail: L('qwen3 · lokal', 'qwen3 · local'), status: 'connected', initial: 'E' },
  { id: 'gemini', name: 'Gemini', detail: L('Nicht verknüpft', 'Not linked'), status: 'offline', initial: 'G' },
];

const NODES: NodeInfo[] = [
  { id: 'vps', name: 'VPS', detail: PORTABLE_HUD ? 'Example gateway' : 'Example gateway', status: 'online', ping: 14 },
  { id: 'pc', name: 'PC jarvis', detail: 'Windows 11 · GTX 1070 Ti', status: 'online', ping: 3 },
  { id: 'pixel', name: 'Pixel 10 Pro XL', detail: 'Android · Tailscale', status: 'idle', ping: 41 },
];

const FEED_SIZE = 6;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const jitter = (spread: number) => (Math.random() - 0.5) * 2 * spread;

function buildCore(s: Omit<DashboardState, 'core'>): CoreItem[] {
  const running = s.agents.filter((a) => a.status === 'active').length;
  const connected = s.llms.filter((l) => l.status === 'connected').length;
  return [
    { id: 'gateway', label: 'Gateway', status: s.alert ? L('Störung', 'Fault') : 'Online', tone: s.alert ? 'red' : 'green', icon: 'core' },
    {
      id: 'memory',
      label: 'Memory',
      status: L(`${(s.memory.memories ?? 0).toLocaleString('de-DE')} gespeichert`, `${(s.memory.memories ?? 0).toLocaleString('en-GB')} stored`),
      tone: 'blue',
      icon: 'memory',
    },
    { id: 'voice', label: 'Voice', status: L('Bereit', 'Ready'), tone: 'cyan', icon: 'voice' },
    { id: 'agents', label: 'Agents', status: L(`${running} aktiv`, `${running} active`), tone: 'purple', icon: 'agents' },
    { id: 'llms', label: 'LLMs', status: L(`${connected} verbunden`, `${connected} connected`), tone: 'amber', icon: 'llm' },
    { id: 'system', label: 'System', status: s.alert ? L('ALARM', 'ALERT') : 'Optimal', tone: s.alert ? 'red' : 'green', icon: 'system' },
  ];
}

function withDerived(s: Omit<DashboardState, 'core' | 'activity' | 'lanesRunning'>): DashboardState {
  const active = s.agents.filter((a) => a.status === 'active').length;
  const base = { ...s, lanesRunning: active, activity: s.alert ? 1 : active / s.agents.length };
  return { ...base, core: buildCore(base) };
}

/** Simulates a busy OpenClaw setup so the HUD can be designed before the gateway bridge exists. */
class MockSource implements DashboardSource {
  private state: DashboardState;
  private listeners = new Set<() => void>();
  private timer: number | undefined;
  private tickCount = 0;
  private feedCursor = FEED_SIZE;
  private feedSeq = 0;

  constructor() {
    const now = Date.now();
    this.state = withDerived({
      now,
      connection: 'mock',
      alert: false,
      operator: { name: DEFAULT_OPERATOR, role: 'Commander' },
      feed: FEED_POOL.slice(0, FEED_SIZE).map((f, i) => ({ ...f, id: `f${i}`, at: now - i * 60_000 })),
      agents: AGENTS,
      timeline: TIMELINE,
      system: { node: PORTABLE_HUD ? 'Example gateway' : 'VPS · Example gateway', cpu: 14, ram: 19, disk: 9 },
      memory: { memories: 1284, activeSessions: 22, toolCalls: 146 },
      llms: LLMS,
      nodes: NODES,
      env: { location: PORTABLE_HUD ? '—' : 'Example city', weather: L('14 °C · Bewölkt', '14 °C · Cloudy'), network: L('Tailscale · Exzellent', 'Tailscale · Excellent') },
      sessionsOpen: 12,
    });
    this.feedSeq = FEED_SIZE;
  }

  getSnapshot = (): DashboardState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.timer === undefined) this.timer = window.setInterval(this.tick, 1000);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.timer !== undefined) {
        window.clearInterval(this.timer);
        this.timer = undefined;
      }
    };
  };

  toggleAlert = (): void => {
    const alert = !this.state.alert;
    const agents = this.state.agents.map((a): Agent => {
      if (alert && a.id === 'codex') return { ...a, status: 'error' };
      if (!alert && a.status === 'error') return { ...a, status: 'active' };
      return a;
    });
    const item: FeedTemplate = alert
      ? { title: L('ALARM: Codex Lane abgestürzt', 'ALERT: Codex Lane crashed'), sub: L('Gateway meldet Fehler · sofort prüfen', 'Gateway reports errors · check now'), tag: 'ERROR', tone: 'red', icon: 'error' }
      : { title: 'Alarm aufgehoben', sub: 'Alle Systeme wieder normal', tag: 'DONE', tone: 'green', icon: 'check' };
    this.set({ alert, agents, feed: this.pushFeed(item) });
  };

  private tick = (): void => {
    this.tickCount += 1;
    const s = this.state;
    const cpuCeil = s.alert ? 96 : 42;
    const cpuTarget = s.alert ? 82 : 10 + s.activity * 22;
    const system = s.system.available === false ? s.system : {
      ...s.system,
      cpu: clamp(s.system.cpu + (cpuTarget - s.system.cpu) * 0.15 + jitter(4), 4, cpuCeil),
      ram: clamp(s.system.ram + jitter(0.8), 16, s.alert ? 48 : 26),
    };

    let agents = s.agents;
    if (this.tickCount % 8 === 0) {
      const flippable = agents.filter((a) => a.status === 'active' || a.status === 'standby');
      const pick = flippable[Math.floor(Math.random() * flippable.length)];
      if (pick) {
        agents = agents.map((a) =>
          a.id === pick.id ? { ...a, status: a.status === 'active' ? 'standby' : 'active' } : a,
        );
      }
    }

    let feed = s.feed;
    if (this.tickCount % 7 === 0 && !s.alert) {
      feed = this.pushFeed(FEED_POOL[this.feedCursor % FEED_POOL.length]);
      this.feedCursor += 1;
    }

    let timeline = s.timeline;
    const runningIdx = timeline.findIndex((t) => t.status === 'running');
    if (runningIdx >= 0) {
      timeline = timeline.map((t, i) => (i === runningIdx ? { ...t, progress: Math.min(1, t.progress + 0.004) } : t));
      if (timeline[runningIdx].progress >= 1) {
        timeline = timeline.map((t, i) => {
          if (i === runningIdx) return { ...t, status: 'done', eta: L('Erledigt', 'Done') };
          if (i === runningIdx + 1) return { ...t, status: 'running' };
          return t;
        });
      }
    }

    const active = agents.filter((a) => a.status === 'active').length;
    const memory = {
      memories: (s.memory.memories ?? 0) + (Math.random() < 0.08 ? 1 : 0),
      activeSessions: s.memory.activeSessions + (Math.random() < 0.05 ? 1 : 0),
      toolCalls: (s.memory.toolCalls ?? 0) + (Math.random() < active * 0.12 ? 1 : 0),
    };

    const nodes = s.nodes.map((n) => ({
      ...n,
      ping: Math.round(clamp(n.ping + jitter(n.id === 'pc' ? 1 : 4), n.id === 'pc' ? 1 : 8, n.id === 'pixel' ? 90 : 40)),
    }));

    this.set({ now: Date.now(), system, agents, feed, timeline, memory, nodes });
  };

  private pushFeed(template: FeedTemplate): FeedItem[] {
    const item: FeedItem = { ...template, id: `f${this.feedSeq++}`, at: Date.now() };
    return [item, ...this.state.feed].slice(0, FEED_SIZE);
  }

  private set(patch: Partial<DashboardState>): void {
    const { core: _core, activity: _activity, lanesRunning: _lanes, ...rest } = { ...this.state, ...patch };
    this.state = withDerived(rest);
    this.listeners.forEach((l) => l());
  }
}

export const mockSource: DashboardSource = new MockSource();
