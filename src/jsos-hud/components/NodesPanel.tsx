import type { NodeInfo } from '../data/types';
import { txt } from '../ui/format';
import { Panel } from '../ui/primitives';
import { href } from '../ui/router';
import { useT } from '../ui/settings';

/** The devices connected to OpenClaw (the VPS, the desktop, the phone) with ping or last contact. */
export function NodesPanel({ nodes }: { nodes: NodeInfo[] }) {
  const t = useT();
  const online = nodes.filter((n) => n.status === 'online').length;
  return (
    <Panel
      title={t('Geräte', 'Nodes')}
      className="nodes-panel"
      href={href('nodes')}
      right={<span className="head-note">{t(`${online} von ${nodes.length} online`, `${online} of ${nodes.length} online`)}</span>}
    >
      <div className="node-list">
        {nodes.slice(0, 4).map((n) => (
          <div key={n.id} className={`node-row is-${n.status}`} title={txt(n.detail)}>
            <span className="dot" />
            <div>
              <strong>{n.name}</strong>
              <span>{txt(n.detail)}</span>
            </div>
            <em>{n.metric !== undefined ? txt(n.metric) : n.status === 'offline' ? 'offline' : `${n.ping} ms`}</em>
          </div>
        ))}
      </div>
    </Panel>
  );
}
