import type { BrainGraph, BrainNode, GraphStatus, MemoryResponse, SessionsResponse } from './apiTypes';

export type IndexedHit = MemoryResponse['results'][number] & { topics: string[] };

/** One node per visible session or returned passage. Only group entries by their actual source. */
export function nativeGraph(sessions?: SessionsResponse, search?: MemoryResponse, builtAt?: number,
  index?: GraphStatus & {results: IndexedHit[]}): BrainGraph {
  const graph: BrainGraph = { building: !!index?.building, builtAt, nodes: [], topics: [], edges: [],
    totals: { nodes: 0, memory: 0, sessions: 0 } };
  const last = new Map<number, number>();
  function add(label: string, node: Omit<BrainNode, 't'>) {
    let topic = graph.topics.find(item => item.label === label);
    if (!topic) {
      const id = graph.topics.length;
      topic = { id, label, slot: id, size: 0, memory: 0, sessions: 0 };
      graph.topics.push(topic);
    }
    const kind = node.src === 'm' ? 'memory' : 'sessions';
    topic.size++;
    topic[kind]++;
    graph.totals[kind]++;
    const previous = last.get(topic.id);
    if (previous !== undefined) graph.edges.push([previous, graph.nodes.length, 1]);
    last.set(topic.id, graph.nodes.length);
    graph.nodes.push({ ...node, t: topic.id });
  }
  search?.results.forEach((r, i) => add(r.path || r.source || 'OpenClaw', {
    id: 'hit-' + i, title: r.title, snippet: r.snippet, path: r.path ?? '',
    lines: [r.startLine ?? 0, r.endLine ?? r.startLine ?? 0], score: r.score ?? 1,
    src: r.source === 'sessions' ? 's' : 'm',
  }));
  if (index?.limited || index?.failed) graph.limits = ['search'];
  const known = new Set((search?.results ?? []).map(r => JSON.stringify([r.path ?? r.title,r.startLine,r.snippet.slice(0,100)])));
  const related = new Map<string, number>();
  index?.results.forEach((r, i) => {
    if (known.has(JSON.stringify([r.path ?? r.title,r.startLine,r.snippet.slice(0,100)]))) return;
    const position = graph.nodes.length;
    add(r.topics[0] ?? r.source ?? 'OpenClaw', {
      id:'indexed-' + i, title:r.title, path:r.path ?? '', lines:[r.startLine ?? 0,r.endLine ?? r.startLine ?? 0],
      score:r.score ?? 1, snippet:r.snippet, src:r.source === 'sessions' ? 's' : 'm',
    });
    for (const tag of r.topics.slice(1,4)) {
      const neighbour = related.get(tag);
      if (neighbour !== undefined) graph.edges.push([neighbour,position,0.65]);
      related.set(tag,position);
    }
  });
  sessions?.rows.forEach(row => add(row.agentName, {
    id: row.key, sessionKey: row.key, title: row.label, snippet: row.headline ?? row.label,
    src: 's', path: row.channel ?? row.agentName, lines: [0,0], at: row.activityAt, score: 1,
  }));
  graph.totals.nodes = graph.nodes.length;
  return graph;
}
