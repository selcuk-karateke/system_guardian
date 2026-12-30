import type { DashboardSource, DashboardState } from './types';
import { isEmbeddedHud, requestHud } from './hudTransport';
import { DEFAULT_OPERATOR, PORTABLE_HUD } from './hudIdentity';

/** Where the HUD bridge lives; same origin when the bridge serves the HUD, proxied in dev. */
const BASE = ((import.meta as ImportMeta & { env?: { VITE_BRIDGE_BASE?: string } }).env?.VITE_BRIDGE_BASE) ?? '/jarvis-hud';

function emptyState(): DashboardState {
  return {
    now: Date.now(),
    connection: 'connecting',
    alert: false,
    operator: { name: DEFAULT_OPERATOR, role: PORTABLE_HUD ? '' : 'Commander' },
    core: [
      { id: 'gateway', label: 'Gateway', status: { de: 'Verbinde…', en: 'Connecting…' }, tone: 'amber', icon: 'core' },
      { id: 'memory', label: 'Memory', status: '…', tone: 'blue', icon: 'memory' },
      { id: 'voice', label: 'Voice', status: '…', tone: 'cyan', icon: 'voice' },
      { id: 'agents', label: 'Agents', status: '…', tone: 'purple', icon: 'agents' },
      { id: 'llms', label: 'LLMs', status: '…', tone: 'amber', icon: 'llm' },
      { id: 'system', label: 'System', status: '…', tone: 'green', icon: 'system' },
    ],
    feed: [],
    agents: [],
    timeline: [],
    system: PORTABLE_HUD ? { node: 'OpenClaw', available: false } : { node: 'VPS', cpu: 0, ram: 0, disk: 0 },
    memory: { memories: null, activeSessions: 0, toolCalls: isEmbeddedHud ? null : 0 },
    llms: [],
    nodes: [],
    env: { location: '—', weather: '—', network: PORTABLE_HUD ? 'OpenClaw' : 'Tailscale' },
    activity: 0,
    sessionsOpen: 0,
    lanesRunning: 0,
  };
}

/**
 * Live data from the KIBO HUD bridge over server-sent events. Keeps the last good
 * snapshot when the stream drops and marks it offline; EventSource reconnects on its own.
 */
class BridgeSource implements DashboardSource {
  private state: DashboardState = emptyState();
  private live: DashboardState | undefined;
  private listeners = new Set<() => void>();
  private stream: EventSource | undefined;
  private pollController: AbortController | undefined;
  private localAlert = false;

  getSnapshot = (): DashboardState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (!this.stream && !this.pollController) this.open();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stream?.close();
        this.stream = undefined;
        this.pollController?.abort();
        this.pollController = undefined;
      }
    };
  };

  /** Manual alert override (key A) for testing the red mode; real alerts come from the bridge. */
  toggleAlert = (): void => {
    this.localAlert = !this.localAlert;
    this.recompute(this.state.connection);
  };

  private open(): void {
    if (PORTABLE_HUD || isEmbeddedHud || new URLSearchParams(window.location.search).has('poll')) {
      this.poll();
      return;
    }
    const stream = new EventSource(`${BASE}/api/stream`);
    this.stream = stream;
    stream.addEventListener('snapshot', (event) => {
      try {
        this.live = JSON.parse((event as MessageEvent<string>).data) as DashboardState;
        this.recompute(this.live.connection ?? 'live');
      } catch {
        /* ignore a malformed frame; the next snapshot replaces it */
      }
    });
    stream.onerror = () => this.recompute('offline');
  }

  /** Embedded HUDs poll through their authenticated view. Standalone can fall back from SSE. */
  private poll(): void {
    const controller = new AbortController();
    this.pollController = controller;
    let timer: number | undefined;
    controller.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
    const tick = async () => {
      if (controller.signal.aborted) return;
      try {
        const data = PORTABLE_HUD || isEmbeddedHud
          ? await requestHud<DashboardState>('GET', 'snapshot', undefined, controller.signal)
          : await this.fetchSnapshot(controller.signal);
        if (controller.signal.aborted) return;
        this.live = data;
        this.recompute(data.connection ?? 'live');
      } catch {
        if (controller.signal.aborted) return;
        this.recompute('offline');
      }
      timer = window.setTimeout(tick, isEmbeddedHud ? 8_000 : 2_000);
    };
    void tick();
  }

  private async fetchSnapshot(signal: AbortSignal): Promise<DashboardState> {
    const res = await fetch(`${BASE}/api/snapshot`, { cache: 'no-store', signal });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json() as DashboardState;
  }

  private recompute(connection: DashboardState['connection']): void {
    const base = this.live ?? this.state;
    this.state = { ...base, connection, alert: base.alert || this.localAlert };
    this.listeners.forEach((l) => l());
  }
}

export const bridgeSource: DashboardSource = new BridgeSource();
