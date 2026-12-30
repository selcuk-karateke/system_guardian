export type Tone = 'cyan' | 'green' | 'amber' | 'red' | 'purple' | 'blue';

export type IconName =
  | 'core'
  | 'memory'
  | 'voice'
  | 'agents'
  | 'llm'
  | 'system'
  | 'pr'
  | 'merge'
  | 'warn'
  | 'error'
  | 'check'
  | 'cost'
  | 'approval'
  | 'cpu'
  | 'focus'
  | 'robot'
  | 'code'
  | 'browser'
  | 'terminal'
  | 'database'
  | 'shield';

export type FeedTag = 'INFO' | 'WARN' | 'TIP' | 'LIVE' | 'ERROR' | 'DONE';

/**
 * Text the bridge sends in both languages (render it with txt()). A plain string is a name, or
 * comes from demo data.
 */
export type Text = string | { de: string; en: string };

export interface CoreItem {
  id: string;
  label: string;
  status: Text;
  tone: Tone;
  icon: IconName;
}

export interface FeedItem {
  id: string;
  target?: { view: 'cron' | 'session'; id: string };
  routine?: boolean;
  title: Text;
  sub: Text;
  tag: FeedTag;
  tone: Tone;
  icon: IconName;
  at: number;
}

export type AgentStatus = 'active' | 'standby' | 'done' | 'error';

export interface Agent {
  id: string;
  name: string;
  role: string;
  status: AgentStatus;
  tone: Tone;
  icon: IconName;
}

export type TimelineStatus = 'done' | 'running' | 'upcoming';

export interface TimelineItem {
  id: string;
  time: string;
  title: string;
  status: TimelineStatus;
  eta: Text;
  progress: number;
  tone: Tone;
}

export type LlmStatus = 'connected' | 'standby' | 'offline';

export interface LlmProvider {
  id: string;
  name: string;
  detail: Text;
  status: LlmStatus;
  initial: string;
}

export type SystemStats =
  | { node: string; available?: true; cpu: number; ram: number; disk: number }
  | { node: string; available: false };

export interface MemoryStats {
  memories: number | null;
  activeSessions: number;
  toolCalls: number | null;
  toolCallsSince?: number;
  nativeIndex?: { agentId: string; at: number; chunks: number | null; files: number | null; degraded: boolean; provider?: string } | null;
}

export type NodeStatus = 'online' | 'idle' | 'offline';

export interface NodeInfo {
  id: string;
  name: string;
  detail: Text;
  status: NodeStatus;
  /** Round-trip time in ms, when online. */
  ping: number;
  /** Ready-made label for the right column, e.g. "14 ms" or "vor 3 min" / "3 min ago". */
  metric?: Text;
}

export interface EnvInfo {
  location: string;
  weather: Text;
  network: Text;
}

export interface AutomationInfo {
  id: string;
  name: string;
  enabled: boolean;
  lastRunAt?: number;
  lastStatus?: string;
  nextRunAt?: number;
  runningSince?: number;
  lastDurationMs?: number;
}

export type Connection = 'mock' | 'connecting' | 'live' | 'offline';

export interface DashboardState {
  now: number;
  connection?: Connection;
  alert: boolean;
  operator: { name: string; role: string };
  core: CoreItem[];
  feed: FeedItem[];
  agents: Agent[];
  timeline: TimelineItem[];
  system: SystemStats;
  memory: MemoryStats;
  llms: LlmProvider[];
  nodes: NodeInfo[];
  env: EnvInfo;
  /** Every automation (from the Control Room), for the timeline filter. */
  automations?: AutomationInfo[];
  /** Warnings and errors in the feed over the last 24 h. */
  alerts?: number;
  warningFeed?: FeedItem[];
  version?: string;
  /** 0..1 — how busy the agents are; drives the core animation. */
  activity: number;
  sessionsOpen: number;
  lanesRunning: number;
}

/** Anything that can feed the dashboard: the mock simulator now, the OpenClaw gateway later. */
export interface DashboardSource {
  getSnapshot(): DashboardState;
  subscribe(listener: () => void): () => void;
  toggleAlert(): void;
}
