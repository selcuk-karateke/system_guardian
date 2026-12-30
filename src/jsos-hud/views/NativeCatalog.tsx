import { useState,useRef,useEffect } from 'react';
import { apiGet,apiPost } from '../data/api';
import { href,navigate } from '../ui/router';
import { useT } from '../ui/settings';
import { RichText } from '../ui/RichText';

type Chat={archive?:boolean;native?:boolean;sessionKey?:string;handle:string;title:string;host?:string;read?:boolean;busy?:boolean;resume?:boolean;hide?:boolean;rename?:boolean;restore?:boolean;remove?:string};
type Page={partial?:boolean;rows:Chat[];more:string[]};
type Log={items:{type:string;text?:string;toolName?:string}[];cursor?:string};

export function NativeCatalog({catalog,write}:{catalog:string;write:boolean}){
  const t=useT();
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[failure,setFailure]=useState(false);
  const [query,search]=useState(''),[archive,setArchive]=useState(false),[page,setPage]=useState<Page>();
  const [selected,select]=useState<Chat>(),[log,setLog]=useState<Log>(),[action,choose]=useState(''),[value,edit]=useState('');
  async function run(work:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setFailure(false);
    try{await work();}catch{setFailure(true);}finally{setBusy(false);}
  }
  async function list(archived:boolean,handle?:string){
    const next=await apiGet<Page>('coding/catalog',{catalog,action:'list',archive:archived?'1':undefined,search:query,handle});
    setArchive(archived);
    if(next.partial)setFailure(true);
    if(handle&&page)setPage({rows:[...page.rows,...next.rows],more:[...page.more.slice(1),...next.more]});
    else setPage(next);
    select(undefined);setLog(undefined);choose('');edit('');
  }
  async function read(row:Chat,cursor?:string){
    const result=await apiGet<Log>('coding/catalog',{action:'read',handle:row.handle,cursor});
    setLog(cursor&&log?{...result,items:[...result.items,...log.items]}:result);
  }
  async function accept(row:Chat){
    const result=await apiPost<{sessionKey?:string}>('coding/manage',{action,handle:row.handle,confirmed:true,title:row.title,
      ...(action==='rename'?{name:value}:{}),...(action==='remove'?{confirmDelete:value}:{})});
    if(result.sessionKey){navigate('session',result.sessionKey);return;}
    choose('');select(undefined);
    await list(archive);
  }
  const labels:Record<string,string>={resume:t('Fortsetzen','Continue'),rename:t('Umbenennen','Rename'),hide:t('Archivieren','Archive'),
    restore:t('Wiederherstellen','Restore'),remove:t('Endgültig löschen','Delete permanently')};
  return <section className="hud-catalog">
    <button className="btn small" disabled={busy} onClick={()=>{setOpen(!open);if(!open)void run(()=>list(archive));}}>{open?t('Schließen','Close'):t('Chats verwalten','Manage chats')}</button>
    {open&&<>
      <form onSubmit={e=>{e.preventDefault();void run(()=>list(archive));}}>
        <input aria-label={t('Chat suchen','Find chat')} type="search" value={query} onChange={e=>search(e.target.value)} placeholder={t('Chat suchen','Find chat')}/>
        <button className="btn small" disabled={busy}>{t('Suchen','Search')}</button>
        <button className="btn small" type="button" disabled={busy} onClick={()=>run(()=>list(!archive))}>{archive?t('Zurück zu Chats','Back to chats'):t('Archiv','Archive')}</button>
      </form>
      {busy&&<p role="status">{t('Lädt …','Loading …')}</p>}
      {failure&&<p role="alert">{t('Aktion nicht bestätigt. Bitte Liste neu laden.','Action unconfirmed. Reload the list.')}</p>}
      {page&&!page.rows.length&&!busy&&<p>{t('Keine Treffer auf dieser Seite.','No matches on this page.')}</p>}
      <div className="catalog-list">{page?.rows.map(row=><div key={row.handle}>
        <button className="pop-item as-button" disabled={busy} aria-expanded={selected===row}
          onClick={()=>{select(row===selected?undefined:row);choose('');setLog(undefined);if(row!==selected&&row.read)void run(()=>read(row));}}>
          {row.title} {row.host&&<em>{row.host}</em>}</button>
        {selected===row&&<>
          {row.sessionKey&&<a className="btn small" href={href('session',row.sessionKey)}>{t('Sitzung öffnen','Open session')}</a>}
          {write&&!row.busy&&<div>{Object.keys(labels).filter(k=>row[k as keyof Chat]).map(k=><button key={k} className="btn small" disabled={busy}
            onClick={()=>{choose(k);edit(k==='rename'?row.title:'');}}>{labels[k]}</button>)}</div>}
          {action&&<form className="confirm-box" onSubmit={e=>{e.preventDefault();void run(()=>accept(row));}}>
            <strong>{labels[action]} · {row.title}</strong>
            {action==='hide'&&<p>{t('Ich bestätige, dass kein anderer Prozess diesen Chat benutzt.','I confirm no other runner is using this chat.')}</p>}
            {action==='remove'&&<p>{t('Zum endgültigen Löschen diese Kennung eingeben','To permanently delete enter this ID')} <code>{row.remove}</code></p>}
            {['rename','remove'].includes(action)&&<input aria-label={labels[action]} value={value} onChange={e=>edit(e.target.value)} required/>}
            <button type="button" className="btn small" onClick={()=>choose('')}>{t('Abbrechen','Cancel')}</button>
            <button className="btn small" disabled={busy||action==='remove'&&value!==row.remove}>{t('Bestätigen','Confirm')}</button>
          </form>}
          {log&&<div className="catalog-log">
            {log.cursor&&<button disabled={busy} className="btn small" onClick={()=>run(()=>read(row,log.cursor))}>{t('Ältere Beiträge','Earlier messages')}</button>}
            {log.items.map((item,i)=><div key={i}><strong>{item.toolName??item.type}</strong>{item.text&&<RichText text={item.text}/>}</div>)}
          </div>}
          {log&&row.native&&!row.archive&&write&&<NativeThread row={row} refresh={()=>read(row)}/>}
        </>}
      </div>)}</div>
      {!!page?.more.length&&<button disabled={busy} className="btn small" onClick={()=>run(()=>list(archive,page.more[0]))}>{t('Weitere Chats','More chats')}</button>}
    </>}
  </section>;
}

type Card={id:string;kind:string;text:string;cwd?:string;reason?:string;session?:boolean};
type Progress={state:string;cards?:Card[];draft?:string};
function NativeThread({row,refresh}:{row:Chat;refresh:()=>Promise<void>}){
  const t=useT();
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [job,setJob]=useState<Progress>();
  const awaiting=useRef(false);
  const [ask,setAsk]=useState(false);
  const onFinish=useRef(refresh);
  onFinish.current=refresh;
  useEffect(()=>{
    let closed=false,timer:number|undefined,last='';
    async function poll(){
      try{
        const result=await apiGet<Progress>('coding/catalog',{action:'progress',handle:row.handle});
        if(closed)return;
        setJob(result);
        if((last==='running'||awaiting.current)&&result.state!=='running'){awaiting.current=false;await onFinish.current();}
        last=result.state;
      }catch{if(!closed)setError(true);}
      if(!closed)timer=window.setTimeout(poll,last==='running'?600:2000);
    }
    void poll();
    return ()=>{closed=true;window.clearTimeout(timer);};
  },[row.handle]);
  async function submit(action:string,fields:object){
    if(busy)return;
    setError(false);setBusy(true);
    try{
      await apiPost('coding/manage',{action,handle:row.handle,title:row.title,confirmed:true,...fields});
      if(action==='send'){awaiting.current=true;setMessage('');setJob({state:'running'});}
      if(action==='answer')setJob(old=>old&&({...old,cards:old.cards?.filter(c=>c.id!==(fields as {card:string}).card)}));
    }catch{setError(true);}finally{setBusy(false);}
  }
  const running=job?.state==='running';
  return <div className="catalog-reply">
    {job?.draft&&<div className="native-question">{job.draft}</div>}
    {job?.cards?.map(c=><section key={c.id} className="wr-approval">
      <strong>{c.kind==='file'?t('Dateiänderung','File change'):c.kind==='permissions'?t('Berechtigungen','Permissions'):t('Befehl','Command')}</strong>
      <pre className="wr-approval-code">{c.text}</pre>
      {c.cwd&&<p>{c.cwd}</p>}{c.reason&&<p>{c.reason}</p>}
      <div className="wr-approval-actions">
        <button className="btn small" disabled={busy} onClick={()=>submit('answer',{card:c.id,decision:'decline'})}>{t('Ablehnen','Deny')}</button>
        <button className="btn small" disabled={busy} onClick={()=>submit('answer',{card:c.id,decision:'accept'})}>{t('Einmal erlauben','Allow once')}</button>
        {c.session&&<button className="btn small" disabled={busy} onClick={()=>submit('answer',{card:c.id,decision:'acceptForSession'})}>{t('Für dieses Gespräch erlauben','Allow for session')}</button>}
      </div>
    </section>)}
    {(error||job?.state==='failed')&&<p role="alert">{t('Aktion nicht bestätigt. Bitte Verlauf prüfen.','Action unconfirmed. Verify the transcript.')}</p>}
    {running?<button className="btn small" disabled={busy} onClick={()=>submit('interrupt',{})}>{t('Antwort stoppen','Stop reply')}</button>:
    <form onSubmit={e=>{e.preventDefault();if(message.trim())void submit('send',{message,ask});}}>
      <label><input type="checkbox" checked={ask} onChange={e=>setAsk(e.target.checked)}/> {t('Vor Änderungen um Freigabe bitten','Ask before changes')}</label>
      <textarea aria-label={t('Codex antworten','Reply to Codex')} value={message} onChange={e=>setMessage(e.target.value)} disabled={busy}/>
      <button className="btn small" disabled={!job||!message.trim()||busy}>{t('Senden','Send')}</button>
    </form>}
  </div>;
}
