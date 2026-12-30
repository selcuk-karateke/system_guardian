import type { FeedItem } from './types';

export interface SessionRow {
  key: string;
  agentId: string;
  agentName: string;
  agentEmoji?: string;
  label: string;
  channel?: string;
  chatType?: string;
  status: string;
  running: boolean;
  background: boolean;
  archived?: boolean;
  pinned: boolean;
  unread: boolean;
  activityAt?: number;
  model?: string;
  provider?: string;
  totalTokens?: number;
  costUsd?: number;
  headline?: string;
}

export interface SessionsResponse {
  total: number;
  rows: SessionRow[];
}

export interface ChatMessage {
  id?: string;
  /** Verified full-content revision; absent for previews without a trustworthy source hash. */
  revision?: string;
  /** Retained older complete text after a failed refresh; displayed as incomplete until verified. */
  stale?: boolean;
  truncated?: boolean;
  truncationReason?: string;
  fullTextError?: string;
  role: string;
  text: string;
  toolName?: string;
  /** Tools an assistant turn called. */
  tools?: string[];
  isError: boolean;
  at?: number;
}

export interface SessionResponse {
  session: Partial<SessionRow> & { key: string; label: string };
  total: number;
  hasMore: boolean;
  nextOffset?: number;
  sessionId?: string;
  messages: ChatMessage[];
}

export interface AgentInfo {
  coding?: boolean;
  id: string;
  name: string;
  emoji?: string;
  model?: string;
  fallbacks: string[];
  thinking?: string;
  isDefault: boolean;
  /** Folder of the agent's files on the VPS. */
  workspace?: string;
  sessions: number;
  running: number;
  lastActivityAt?: number;
}

export interface AgentFilesResponse {
  workspace?: string;
  files: { name: string; size?: number; updatedAt?: number }[];
}

export interface AgentFileResponse {
  name: string;
  content: string;
  size?: number;
  updatedAt?: number;
}

export interface CronJob {
  id: string;
  name: string;
  agentId?: string;
  enabled: boolean;
  scheduleKind?: string;
  everyMs?: number;
  expr?: string;
  nextRunAt?: number;
  lastRunAt?: number;
  lastStatus?: string;
  lastError?: string;
  lastDelivery?: string;
}

export interface CronRun {
  at?: number;
  jobId: string;
  jobName?: string;
  status?: string;
  durationMs?: number;
  delivery?: string;
}

export interface NodesResponse {
  nodes: {
    id: string;
    name: string;
    platform?: string;
    family?: string;
    model?: string;
    version?: string;
    connected: boolean;
    paired: boolean;
    lastSeenAt?: number;
    connectedAt?: number;
    caps: number;
    commands: number;
  }[];
  clients: { host?: string; mode?: string; platform?: string; family?: string; version?: string; text?: string; at?: number }[];
}

export interface SkillsResponse {
  skills: { name: string; description: string; emoji?: string; source?: string; eligible: boolean; disabled: boolean; missing: number }[];
  toolGroups: { id: string; label: string; source?: string; tools: { id: string; label: string; description: string }[] }[];
}

export interface CodingCatalogsResponse {
  catalogs: {
    id: 'codex' | 'claude';
    status: 'unavailable' | 'partial' | 'visible';
    sessions: { title: string; sessionKey?: string }[];
  }[];
}

export interface NativeWarRoomSnapshot {
  parallel?: NativeTurn[];
  heldJobs?: {id:string;targets:string[]}[];
  generation: number;
  revision: number;
  settings?: { members: string[]; mode: NativeTurn['mode']; rounds: number };
  hidden?: string;
  canWrite: boolean;
  turn?: NativeTurn;
  history?: NativeTurn[];
  jobId?: string;
  background?: boolean;
  participants?: string[];
  older?: string;
  held?: string[];
  queued?: number;
  permissions?: Record<string,PermissionMode|null>;
}

export interface NativeTurn {
  resetIds?: string[];
  id: string;
  at: number;
  mode: 'mention' | 'all' | 'council';
  round: number;
  rounds: number;
  summary: boolean;
  prompt: string;
  lanes: {
    agentId: string;
    name: string;
    key?: string;
    status: 'starting' | 'running' | 'stopping' | 'done' | 'failed' | 'stopped' | 'unconfirmed';
    reply?: string;
    draft?: string;
    resumeFailed?:boolean;
    seq?:number;
  }[];
  inputSeq?:number;
}

export interface MemoryStatus {
  provider?: string;
  status: string;
}

export interface MemoryIndex {
  available?: boolean;
  dirty?: boolean;
  indexed?: number | null;
  total?: number | null;
  collected_at_ms?: number;
}

export interface MemoryResponse {
  agentId?: string;
  provider?: string;
  searchMode?: string;
  warning?: string;
  stale?: boolean;
  action?: string;
  index: MemoryIndex | null;
  results: { title: string; path?: string; startLine?: number; endLine?: number; source?: string; snippet: string; score?: number }[];
}

export interface GbrainResponse {
  agentId: string;
  results: { kind: 'fact' | 'page'; title?: string; reference?: string; source?: string; snippet: string }[];
  degraded?: boolean;
  truncated?: boolean;
}

export interface CostShare {
  costUsd: number;
  tokens: number;
}

export interface CostResponse {
  daily: { date: string; costUsd: number; tokens: number }[];
  totals: CostShare;
  /** Split by model, agent and tool over the same days; null when the gateway could not say. */
  breakdown?: {
    sessions: number;
    byModel: (CostShare & { provider?: string; model: string; calls: number })[];
    byAgent: (CostShare & { agentId: string })[];
    tools: { name: string; count: number }[];
  } | null;
}

/** The gateway going away and coming back, as the bridge saw it (newest first). */
export interface GatewayEvent {
  downAt?: number;
  backAt: number;
  /** Set when it came back with another version. */
  from?: string;
  version?: string;
}

export interface CoreResponse {
  nativeMemoryIndex?: import('./types').MemoryStats['nativeIndex'];
  version?: string;
  uptimeMs?: number;
  connectedAt?: number;
  history?: GatewayEvent[];
  system?: {
    failedUnits: string[];
    memoryIndex: { indexed: number | null; total: number | null } | null;
    automations: { total: number; active: number; failing: number };
    backupAgeDays?: number;
    diskPct?: number;
    memPct?: number;
    at?: number;
  } | null;
  healthy: boolean;
  checkMs?: number;
  configReload?: string;
  plugins: { loaded: string[]; errors: string[]; unavailable: string[] };
  channels: { id: string; configured: boolean; running: boolean; connected: boolean; lifecycle?: string; lastEventAt?: number; lastError?: string }[];
}

export interface ProvidersResponse {
  providers: {
    id: string;
    name: string;
    status?: string;
    profiles: { type?: string; status?: string; source?: string }[];
    windows: { label?: string; usedPct?: number; resetsAt?: number }[];
  }[];
}

export interface FeedResponse {
  items: FeedItem[];
}

export interface BrainTopic {
  id: number;
  label: string;
  /** Fixed place in the brain; a topic keeps it across rebuilds. */
  slot: number;
  size: number;
  memory: number;
  sessions: number;
}

export interface BrainNode {
  snippet?: string;
  id: string;
  /** Topic index. */
  t: number;
  /** m = memory file, s = conversation. */
  src: 'm' | 's';
  path: string;
  lines: [number, number];
  at?: number;
  score: number;
  title: string;
  sessionKey?: string;
}

export interface GraphStatus {
  builtAt: number | null;
  nodes: number | null;
  building: boolean;
  failed: boolean;
  limited: boolean;
  due: boolean;
  retryAfterMs: number;
}

export interface BrainGraph {
  building: boolean;
  error?: string;
  limits?: ('sessions' | 'automations' | 'search')[];
  retainedAfter?: BrainGraph['limits'];
  builtAt?: number;
  tookMs?: number;
  queries?: number;
  totals: { nodes: number; memory: number; sessions: number };
  topics: BrainTopic[];
  nodes: BrainNode[];
  /** [from, to, weight] as node indices. */
  edges: [number, number, number][];
}

/** What KIBO prepared for the greeting (see bridge/src/brief.mjs). */
export interface GreetingResponse {
  at: number;
  /** A few sentences to say. */
  spoken: string;
  /** The long version for the screen (markdown). */
  details: string;
  preparing: boolean;
  fresh: boolean;
  unavailableSources?: string[];
  lastAttemptFailed?: boolean;
}

/** Rights of a session; "full" can only be set in OpenClaw itself (needs admin). */
export type PermissionMode = 'read-only' | 'guarded' | 'workspace' | 'full';

export interface ModelChoice {
  id: string;
  name: string;
  provider: string;
  runtime?: string;
  contextWindow?: number;
  available: boolean;
  thinking: { id: string; label: string }[];
  thinkingDefault?: string;
  fast: boolean;
  fastDefault: boolean;
  images: boolean;
}

export interface UsageWindow {
  label?: string;
  usedPct?: number;
  resetsAt?: number;
}

/** What the chat input shows for a session (GET /api/session/setup). */
export interface SessionSetup {
  /** What "default" rights mean for this agent. */
  defaultPermission?: PermissionMode;
  /** The agent's own model ("provider/model"), what "default" stands for. */
  agentModel?: string;
  session: {
    model?: string;
    provider?: string;
    thinkingLevel?: string;
    fastMode?: boolean;
    permissionMode?: PermissionMode;
    contextTokens?: number;
    totalTokens?: number;
    fresh: boolean;
    inputTokens?: number;
    outputTokens?: number;
  };
  restricted: boolean;
  models: ModelChoice[];
  usage: { id: string; name: string; windows: UsageWindow[] }[];
}
