import { Code2, FileText, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '../data/api';
import type { AgentFileResponse, AgentFilesResponse, AgentInfo } from '../data/apiTypes';
import { ago } from '../ui/format';
import { RichText } from '../ui/RichText';
import { href } from '../ui/router';
import { useT } from '../ui/settings';
import { vscodeLink } from '../ui/vscode';
import { Loading, ViewShell } from './ViewShell';

/** Lines that start something of their own (not the rest of the sentence above). */
const OWN_LINE = /^\s*([-*+•]\s|\d+[.)]\s|#|>|\||```)/;

/**
 * The files are wrapped by hand at ~80 characters; join those lines back into paragraphs (and
 * bullet points), leaving code blocks, tables and headings as they are.
 */
function unwrap(text: string): string {
  const out: string[] = [];
  let code = false;
  for (const line of text.split('\n')) {
    const fence = line.trimStart().startsWith('```');
    const prev = out[out.length - 1];
    const joins = !code && !fence && line.trim() && !OWN_LINE.test(line) && prev?.trim() && !/^\s*(#|\||```)/.test(prev);
    if (joins) out[out.length - 1] = `${prev.trimEnd()} ${line.trim()}`;
    else out.push(line);
    if (fence) code = !code;
  }
  return out.join('\n');
}

const size = (b?: number) => (b === undefined ? '' : b < 1024 ? `${b} B` : `${Math.round(b / 1024)} KB`);

/**
 * An agent's workspace documents (AGENTS.md, SOUL.md, MEMORY.md, …) to read. Editing needs admin
 * rights in OpenClaw, which the HUD never has; "Edit in VS Code" opens the folder on the PC.
 */
export function AgentFilesView({ agentId }: { agentId: string }) {
  const t = useT();
  const agents = useApi<{ agents: AgentInfo[] }>('agents', undefined, 300_000);
  const agent = agents.data?.agents.find((a) => a.id === agentId);
  const list = useApi<AgentFilesResponse>('agent/files', { agent: agentId }, 60_000);
  const [picked, setPicked] = useState<string>();
  const name = picked ?? list.data?.files[0]?.name;
  const file = useApi<AgentFileResponse>(name ? 'agent/file' : '', name ? { agent: agentId, name } : undefined, 60_000);
  const workspace = list.data?.workspace ?? agent?.workspace;

  return (
    <ViewShell
      icon={FolderOpen}
      title={t(`Dateien · ${agent?.name ?? agentId}`, `Files · ${agent?.name ?? agentId}`)}
      back={href('agents')}
      subtitle={workspace ?? t('Lade…', 'Loading…')}
      onReload={() => {
        list.reload();
        file.reload();
      }}
      reloading={list.loading || file.loading}
      updatedAt={file.updatedAt ?? list.updatedAt}
      actions={
        workspace && (
          <a className="btn small is-primary" href={vscodeLink(workspace)} title={t('Öffnet den Ordner in VS Code auf deinem PC', 'Opens the folder in VS Code on your PC')}>
            <Code2 size={13} /> {t('In VS Code bearbeiten', 'Edit in VS Code')}
          </a>
        )
      }
    >
      <Loading error={list.error} loading={list.loading && !list.data} empty={list.data?.files.length === 0} />
      {list.data && list.data.files.length > 0 && (
        <div className="agent-files">
          <nav className="agent-files-list">
            {list.data.files.map((f) => (
              <button key={f.name} className={`agent-file ${f.name === name ? 'is-on' : ''}`} onClick={() => setPicked(f.name)}>
                <FileText size={14} />
                <span>
                  <strong>{f.name}</strong>
                  <em>{[size(f.size), ago(f.updatedAt)].filter(Boolean).join(' · ')}</em>
                </span>
              </button>
            ))}
          </nav>
          <article className="agent-file-view">
            <Loading error={file.error} loading={file.loading && !file.data} />
            {file.data && file.data.name === name &&
              (file.data.content.trim() ? <RichText text={unwrap(file.data.content)} /> : <p className="cost-empty">{t('Die Datei ist leer.', 'The file is empty.')}</p>)}
          </article>
        </div>
      )}
    </ViewShell>
  );
}
