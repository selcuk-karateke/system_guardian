import { ArrowUp, BookOpen, Camera, ChevronLeft, ChevronRight, FileText, Image, Paperclip, Plus, Square, Target, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { addDraftFiles, editDraft, getEntry, MAX_DRAFT_LENGTH as MAX, recoverDraft, submitDraft, watchDraft } from '../data/composerDraft';
import type { Attachment } from '../data/hud';
import { readAttachment, fileSize } from './attach';
import { CameraDialog } from './CameraDialog';
import { HintClose } from './Hint';
import { Popover } from './Popover';
import { tr, useHintVisible, useT } from './settings';
import { toast } from './toast';

export interface CommandItem {
  /** As typed, e.g. "/think". */
  name: string;
  description: string;
  /** Arguments, e.g. "level". */
  args?: string;
  category?: string;
  /** Where it comes from ("skill" for skills). */
  source?: string;
}

/** Names starting with the typed text first, then names containing it, then (from 3 letters) descriptions. */
function matchCommands(commands: CommandItem[], typed: string): CommandItem[] {
  const q = typed.slice(1).toLowerCase();
  const starts: CommandItem[] = [];
  const inName: CommandItem[] = [];
  const inText: CommandItem[] = [];
  for (const c of commands) {
    const n = c.name.slice(1).toLowerCase();
    if (n.startsWith(q)) starts.push(c);
    else if (q && n.includes(q)) inName.push(c);
    else if (q.length >= 3 && c.description.toLowerCase().includes(q)) inText.push(c);
  }
  return [...starts, ...inName, ...inText].slice(0, 80);
}

/** Names starting with the typed text first, then names containing it. */
function matchMentions(mentions: CommandItem[], token: string): CommandItem[] {
  const q = token.slice(1).toLowerCase();
  const starts = mentions.filter((m) => m.name.slice(1).toLowerCase().startsWith(q));
  return [...starts, ...mentions.filter((m) => !starts.includes(m) && m.name.toLowerCase().includes(q))];
}

/** The "+" menu: camera, photos, files, and the skills to start a message with. */
function PlusMenu({
  onCamera,
  onPhotos,
  onFiles,
  skills,
  onSkill,
  onGoal,
  close,
}: {
  onCamera: () => void;
  onPhotos: () => void;
  onFiles: () => void;
  skills?: CommandItem[];
  onSkill: (c: CommandItem) => void;
  /** "Set a goal": the next message becomes the session's goal. */
  onGoal?: () => void;
  close: () => void;
}) {
  const t = useT();
  const [view, setView] = useState<'main' | 'skills'>('main');
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (skills ?? []).filter((c) => !needle || c.name.toLowerCase().includes(needle) || c.description.toLowerCase().includes(needle)).slice(0, 80);
  }, [skills, q]);
  const item = (icon: ReactNode, label: string, run: () => void, extra?: ReactNode) => (
    <button
      type="button"
      className="pop-item plus-item"
      onClick={() => {
        run();
        if (!extra) close();
      }}
    >
      {icon}
      <strong>{label}</strong>
      {extra}
    </button>
  );
  if (view === 'skills')
    return (
      <div className="plus-skills">
        <div className="plus-skills-head">
          <button type="button" className="icon-btn" onClick={() => setView('main')} aria-label={t('Zurück', 'Back')}>
            <ChevronLeft size={14} />
          </button>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Skill suchen…', 'Search skills…')} />
        </div>
        <div className="plus-skills-list">
          {shown.map((c) => (
            <button
              key={c.name}
              type="button"
              className="pop-item"
              onClick={() => {
                onSkill(c);
                close();
              }}
            >
              <span>
                <strong>{c.name}</strong>
                <span>{c.description}</span>
              </span>
            </button>
          ))}
          {!shown.length && <div className="pop-empty">{t('Kein Skill gefunden.', 'No skill found.')}</div>}
        </div>
      </div>
    );
  return (
    <>
      <div className="plus-list">
        {item(<Camera size={15} />, t('Foto aufnehmen', 'Take photo'), onCamera)}
        {item(<Image size={15} />, t('Foto', 'Photo'), onPhotos)}
        {item(<Paperclip size={15} />, t('Datei', 'File'), onFiles)}
        {onGoal && item(<Target size={15} />, t('Ziel setzen', 'Set a goal'), onGoal)}
        {!!skills?.length && item(<BookOpen size={15} />, 'Skills', () => setView('skills'), <ChevronRight size={14} className="plus-more" />)}
      </div>
      <p className="plus-note">{t('Websuche und Connectors schaltest du in OpenClaw um (braucht Admin).', 'Web search and connectors are switched in OpenClaw (needs admin).')}</p>
    </>
  );
}

/**
 * Chat input: Enter sends, Shift+Enter makes a new line; the text comes back if sending fails.
 * With `commands`, typing "/" opens a menu of them: arrows to move, Tab or Enter to take one, Esc to close.
 * With `mentions`, a word starting with "@" opens a menu of the names in the same way.
 * With `attach`, a "+" menu adds photos (also from the camera), files and skills; photos can also be
 * pasted or dropped in. `left` and `right` hold the session's own controls (rights, model, effort).
 */
export function Composer({
  draftKey,
  onSend,
  onStop,
  busy = false,
  placeholder,
  hint,
  autoFocus = false,
  commands,
  mentions,
  hintId,
  attach = false,
  skills,
  left,
  right,
  goals = false,
}: {
  draftKey: string;
  onSend: (text: string, files: Attachment[], goal: boolean) => Promise<void>;
  onStop?: () => Promise<unknown>;
  busy?: boolean;
  placeholder?: string;
  hint?: ReactNode;
  autoFocus?: boolean;
  commands?: CommandItem[];
  mentions?: CommandItem[];
  /** Makes the hint line closable; it stays away once closed. */
  hintId?: string;
  attach?: boolean;
  skills?: CommandItem[];
  left?: ReactNode;
  right?: ReactNode;
  /** Offers "Set a goal" in the "+" menu (the message is then sent as the session's goal). */
  goals?: boolean;
}) {
  const entry = useSyncExternalStore(watchDraft, () => getEntry(draftKey));
  const { draft: { text, files, goal }, sending, failed } = entry;
  const adding = entry.adding > 0;
  const setText = (text: string) => editDraft(draftKey, { text });
  const setGoal = (goal: boolean) => editDraft(draftKey, { goal });
  const setFiles = (change: (files: Attachment[]) => Attachment[]) =>
    editDraft(draftKey, { files: change(getEntry(draftKey).draft.files) });
  const [camera, setCamera] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [stopping, setStopping] = useState(false);
  const [pick, setPick] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const hintOn = useHintVisible(hintId);
  const list = useRef<HTMLDivElement>(null);
  const t = useT();

  const typingCommand = !!commands?.length && text.startsWith('/') && !/\s/.test(text);
  // The word being typed (at the end of the text) when it is an @name.
  const token = /(?:^|\s)(@[\p{L}\w-]*)$/u.exec(text)?.[1];
  const typingMention = !typingCommand && !!mentions?.length && !!token;
  const matches = useMemo(
    () => (typingCommand ? matchCommands(commands!, text) : typingMention ? matchMentions(mentions!, token!) : []),
    [typingCommand, typingMention, commands, mentions, text, token],
  );
  const menuOpen = (typingCommand || typingMention) && !dismissed && matches.length > 0;
  // What Enter would complete: the whole text for a command, the last word for a name.
  const typed = typingCommand ? text.trim() : (token ?? '');

  useEffect(() => {
    setPick(0);
    if (!text.startsWith('/') && !token) setDismissed(false);
  }, [text, token]);

  useEffect(() => {
    list.current?.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' });
  }, [pick]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  const insertAttachments = async (reads: (() => Attachment | Promise<Attachment>)[]) => {
    try {
      const limit = await addDraftFiles(draftKey, reads);
      if (limit === 'count') toast(t('Höchstens 6 Anhänge.', 'At most 6 attachments.'));
      if (limit === 'file') toast(t('Ein Anhang darf höchstens 10 MB groß sein.', 'An attachment can be at most 10 MB.'));
      if (limit === 'total') toast(t('Zusammen höchstens 20 MB.', 'At most 20 MB together.'));
    } catch (error) { toast((error as Error).message); }
    area.current?.focus();
  };
  const add = (picked: File[]) => insertAttachments(picked.map(file => () => readAttachment(file)));

  const take = (c: CommandItem) => {
    setText(typingMention ? `${text.slice(0, text.length - token!.length)}${c.name} ` : `${c.name} `);
    if (typingCommand) setDismissed(true);
    area.current?.focus();
  };

  const submit = async () => {
    if (adding) return;
    try {
      await submitDraft(draftKey, onSend);
    } catch (error) {
      toast(`${tr('Senden fehlgeschlagen', 'Sending failed')}: ${(error as Error).message}`);
    } finally {
      area.current?.focus();
    }
  };

  const stop = async () => {
    if (!onStop || stopping) return;
    setStopping(true);
    try {
      await onStop();
    } catch (error) {
      toast(`${tr('Stoppen fehlgeschlagen', 'Stopping failed')}: ${(error as Error).message}`);
    } finally {
      setStopping(false);
    }
  };

  const plus = attach && (
    <Popover up align="left" className="plus-menu" buttonClass="composer-plus" label={t('Anhängen', 'Attach')} title={t('Foto, Datei oder Skill', 'Photo, file or skill')} trigger={<Plus size={17} />}>
      {(close) => (
        <PlusMenu
          close={close}
          skills={skills}
          onCamera={() => setCamera(true)}
          onPhotos={() => photoInput.current?.click()}
          onFiles={() => fileInput.current?.click()}
          onSkill={(c) => {
            setText(`${c.name} ${text.replace(/^\/\S*\s*/, '')}`);
            area.current?.focus();
          }}
          onGoal={
            goals
              ? () => {
                  setGoal(true);
                  area.current?.focus();
                }
              : undefined
          }
        />
      )}
    </Popover>
  );
  // While the agent works and nothing is typed, the send button stops it (as in OpenClaw); typing
  // turns it back into send (the message waits for the running turn).
  const showStop = busy && !!onStop && !text.trim() && !files.length;
  const send = showStop ? (
    <button className="composer-send is-stop" onClick={stop} disabled={stopping} aria-label={t('Stopp', 'Stop')} title={t('Stoppen', 'Stop')}>
      <Square size={13} fill="currentColor" />
    </button>
  ) : (
    <button className="composer-send" onClick={submit} disabled={(!text.trim() && !files.length) || sending || adding} aria-label={t('Senden', 'Send')} title={t('Senden (Enter)', 'Send (Enter)')}>
      <ArrowUp size={17} strokeWidth={2.4} />
    </button>
  );

  const field = (
    <textarea
      ref={area}
      rows={1}
      value={text}
      maxLength={MAX}
      placeholder={goal ? t('Welches Ziel soll KIBO verfolgen?', 'Which goal should KIBO pursue?') : (placeholder ?? t('Nachricht an KIBO…', 'Message KIBO…'))}
      autoFocus={autoFocus}
      onChange={(e) => setText(e.target.value)}
      onPaste={(e) => {
        if (!attach || !e.clipboardData.files.length) return;
        e.preventDefault();
        void add([...e.clipboardData.files]);
      }}
      onKeyDown={(e) => {
        if (menuOpen) {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
            return;
          }
          if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
            const c = matches[pick];
            // A command typed out in full is sent right away; otherwise Enter takes the highlighted one.
            if (e.key === 'Enter' && c && c.name === typed) {
              e.preventDefault();
              void submit();
              return;
            }
            e.preventDefault();
            if (c) take(c);
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setDismissed(true);
            return;
          }
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          void submit();
        }
      }}
    />
  );

  return (
    <div
      className="composer"
      onDragOver={(e) => attach && e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (!attach || !e.dataTransfer.files.length) return;
        e.preventDefault();
        void add([...e.dataTransfer.files]);
      }}
    >
      {attach && (
        <>
          <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={(e) => (void add([...(e.target.files ?? [])]), (e.target.value = ''))} />
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => (void add([...(e.target.files ?? [])]), (e.target.value = ''))} />
          {camera && <CameraDialog onClose={() => setCamera(false)} onTake={photo => void insertAttachments([() => photo])} />}
        </>
      )}
      {(files.length > 0 || adding) && (
        <div className="composer-files">
          {files.map((f) => (
            <span key={f.id} className="composer-file" title={`${f.name} · ${fileSize(f.size)}`}>
              {f.mimeType.startsWith('image/') ? <img src={f.dataUrl} alt="" /> : <FileText size={16} />}
              <span>{f.name}</span>
              <button type="button" onClick={() => setFiles((list) => list.filter((x) => x.id !== f.id))} aria-label={t('Entfernen', 'Remove')}>
                <X size={11} />
              </button>
            </span>
          ))}
          {adding && <span className="composer-file is-adding">{t('lädt…', 'loading…')}</span>}
        </div>
      )}
      {menuOpen && (
        <div className="cmd-menu" ref={list} role="listbox" aria-label={typingMention ? t('Namen', 'Names') : t('Befehle', 'Commands')}>
          {matches.map((c, i) => (
            <button
              key={c.name}
              type="button"
              role="option"
              aria-selected={i === pick}
              className={`cmd-menu-item ${i === pick ? 'is-on' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setPick(i)}
              onClick={() => take(c)}
            >
              <code>{c.name}</code>
              {c.args && <span className="cmd-menu-args">{c.args}</span>}
              <span className="cmd-menu-desc">{c.description}</span>
              {c.category && <em>{c.category}</em>}
            </button>
          ))}
        </div>
      )}
      {failed.length > 0 && (
        <button type="button" className="btn small" disabled={adding} onClick={() => recoverDraft(draftKey)}>
          {t('Zurückgelegten Entwurf öffnen', 'Open saved draft')} ({failed.length})
        </button>
      )}
      {field}
      <div className="composer-row">
        {plus}
        {goal && (
          <button type="button" className="composer-chip goal-chip" onClick={() => setGoal(false)} title={t('Doch kein Ziel', 'Not a goal after all')}>
            <Target size={14} /> {t('Ziel', 'Goal')} <X size={12} />
          </button>
        )}
        {left}
        <span className="composer-hint">
          {text.length > MAX * 0.9 ? (
            `${text.length} / ${MAX} ${t('Zeichen', 'characters')}`
          ) : hintOn ? (
            <>
              {hint ?? ''}
              {commands && commands.length > 0 && !text ? t(' · / für Befehle', ' · / for commands') : ''}
              {mentions && mentions.length > 0 && !text ? t(' · @ für Namen', ' · @ for names') : ''}
              {hintId && <HintClose id={hintId} />}
            </>
          ) : null}
        </span>
        {right}
        {send}
      </div>
    </div>
  );
}

/** "Agent is writing" row with the agent's avatar. */
export function Typing({ avatar, label }: { avatar: ReactNode; label: string }) {
  return (
    <div className="msg is-agent is-typing">
      <span className="avatar-dot">{avatar}</span>
      <div className="msg-body">
        <div className="typing">
          <i />
          <i />
          <i />
          <span>{label}</span>
        </div>
      </div>
    </div>
  );
}
