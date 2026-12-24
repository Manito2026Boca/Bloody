'use client';

import { useActivityScope } from './ActivityCircuit';

import { ArrowLeft, Check, Headphones, LoaderCircle, RefreshCw, Send, ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { supportApi, supportPending, type SupportApi } from '../lib/support/api';
import { supportStatusLabels, type SupportMessage, type SupportStatus, type SupportThread } from '../lib/support/types';
import { usePwaForm } from './PwaUpdateProvider';
import { SUPPORT_HELP_TOPICS, supportHelpTopic, type SupportTopicId } from '../lib/support/topics';

const date = (value: string) => new Date(value).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
const errorText = (error: unknown) => error instanceof Error ? error.message : 'No pudimos actualizar la consulta.';
const roleName = { user: 'Vos', assistant: 'Asistente MANITO · IA', admin: 'Equipo MANITO' };
const outcomeText: Record<string, string> = {
  unavailable: 'La IA no está disponible. Podés solicitar revisión de MANITO.',
  failed: 'La IA no pudo responder. Tu mensaje está guardado. Podés solicitar revisión de MANITO.',
  pending: 'La respuesta sigue pendiente. Podés revisar la consulta o pedir revisión de MANITO.',
  busy: 'Hay una respuesta en proceso. Esperá unos momentos o solicitá revisión de MANITO.',
  quota_exceeded: 'Alcanzaste el límite diario del asistente. La revisión de MANITO sigue disponible.',
  superseded: 'La consulta pasó a revisión de MANITO.',
};

function Messages({ messages, admin = false }: { messages: SupportMessage[]; admin?: boolean }) {
  return <div className="support-messages" role="log" aria-label="Mensajes de soporte" aria-live="polite">
    {messages.length === 100 && <p className="v6-muted">Se muestran los últimos 100 mensajes.</p>}
    {!messages.length && <p className="v6-muted">Contanos qué pasó con este trabajo. No incluyas PIN, contraseñas ni claves.</p>}
    {messages.map(message => <article className={`support-message support-message--${message.role}`} key={message.id}>
      <header><strong>{message.role === 'user' && admin ? 'Usuario' : roleName[message.role]}</strong><time dateTime={message.created_at}>{date(message.created_at)}</time></header>
      <p>{message.body}</p>
    </article>)}
  </div>;
}

function useDialog(close: () => void) {
  const panel = useRef<HTMLElement>(null);
  const latestClose = useRef(close);
  latestClose.current = close;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const fitViewport = () => {
      const viewport = window.visualViewport;
      const overlay = panel.current?.parentElement;
      if (overlay && viewport) {
        overlay.style.setProperty('--support-view-height', `${viewport.height}px`);
        overlay.style.setProperty('--support-view-top', `${viewport.offsetTop}px`);
      }
    };
    fitViewport();
    window.visualViewport?.addEventListener('resize', fitViewport);
    window.visualViewport?.addEventListener('scroll', fitViewport);
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); latestClose.current(); }
      if (event.key !== 'Tab') return;
      const nodes = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]') || [])
        .filter(node => node.getClientRects().length > 0);
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', keydown);
      window.visualViewport?.removeEventListener('resize', fitViewport); window.visualViewport?.removeEventListener('scroll', fitViewport);
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return panel;
}

export function SupportCenter({ accountId, orderId, onClose, api = supportApi }: {
  accountId: string; orderId?: string; onClose: () => void; api?: SupportApi;
}) {
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiWaiting, setAiWaiting] = useState(false);
  const [handoffPending, setHandoffPending] = useState(false);
  const form = usePwaForm(`support:${accountId}:${orderId || 'history'}`);
  const pending = useRef<{ key: string; body: string } | null>(null);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const selected = useRef<string | null>(null);
  const refreshEpoch = useRef(0);
  const identityEpoch = useRef(0);
  useEffect(() => {
    if (!draft.trim() && !busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [draft, busy]);

  const close = () => {
    if (inFlight.current) return;
    if (draft.trim() && !window.confirm('Tenés un mensaje sin enviar. ¿Querés descartarlo?')) return;
    form.discard(); onClose();
  };
  const panel = useDialog(close);
  const refresh = useCallback(async () => {
    const epoch = ++refreshEpoch.current;
    const rows = await api.threads(accountId);
    const threadId = selected.current;
    const history = threadId ? await api.messages(threadId) : [];
    if (!mounted.current || epoch !== refreshEpoch.current || threadId !== selected.current) return;
    setThreads(rows);
    if (threadId) {
      const current = rows.find(item => item.id === threadId) || null;
      setThread(current); setMessages(history);
      if (current && current.status !== 'ai') setHandoffPending(false);
    }
  }, [accountId, api]);

  useEffect(() => {
    mounted.current = true;
    let alive = true;
    const identity = ++identityEpoch.current;
    selected.current = null; pending.current = null; inFlight.current = false;
    setThread(null); setThreads([]); setMessages([]); setDraft(''); setBusy(false);
    setAiWaiting(false); setHandoffPending(false); setLoading(true); setError(''); setNotice('');
    const current = () => alive && mounted.current && identity === identityEpoch.current;
    void (async () => {
      try {
        if (orderId) {
          const opened = await api.open(orderId);
          if (!current()) return;
          selected.current = opened.thread.id;
          setThread(opened.thread);
        }
        await refresh();
        const available = await api.available().catch(() => false);
        if (current()) setAiAvailable(available);
      } catch (caught) { if (current()) setError(errorText(caught)); }
      finally { if (current()) setLoading(false); }
    })();
    return () => { alive = false; mounted.current = false; refreshEpoch.current++; };
  }, [orderId, api, refresh]);

  useEffect(() => {
    const reload = () => { void refresh().catch(caught => { if (mounted.current) setError(errorText(caught)); }); };
    const unsubscribe = api.subscribe(accountId, thread?.id || null, false, reload, () => {
      mounted.current = false; identityEpoch.current++; refreshEpoch.current++; selected.current = null;
      setThread(null); setThreads([]); setMessages([]); setDraft(''); setLoading(false);
      form.discard(); setError('La sesión cambió. Cerrá soporte e ingresá nuevamente.');
    });
    window.addEventListener('focus', reload); window.addEventListener('online', reload);
    return () => { unsubscribe(); window.removeEventListener('focus', reload); window.removeEventListener('online', reload); };
  }, [accountId, thread?.id, api, refresh]);

  async function choose(item: SupportThread) {
    if (!mounted.current || busy || (draft.trim() && !window.confirm('Descartar el mensaje sin enviar?'))) return;
    form.discard(); setDraft(''); pending.current = null; setError(''); setNotice(''); setHandoffPending(false);
    selected.current = item.id; setThread(item); setMessages([]); setLoading(true);
    try { await refresh(); } catch (caught) { if (mounted.current) setError(errorText(caught)); }
    finally { if (mounted.current) setLoading(false); }
  }

  async function act(action: 'send' | 'escalate' | 'reopen' | 'retry' | 'topic', event?: FormEvent, topicId?: SupportTopicId) {
    event?.preventDefault();
    if (!mounted.current || !thread || inFlight.current || form.blocked()) return;
    const identity = identityEpoch.current;
    const threadId = thread.id;
    const current = () => mounted.current && identity === identityEpoch.current && selected.current === threadId;
    const topic = supportHelpTopic(topicId);
    if (action === 'topic' && (!topic || draft.length || busy || aiWaiting || !aiAvailable || thread.status !== 'ai' || thread.escalated_at)) return;
    const body = action === 'topic' ? topic!.question : action === 'retry' || action === 'reopen' ? '' : draft.trim();
    if (action === 'send' && !body) return;
    if (action === 'escalate' && !body && !messages.length && !handoffPending) { setError('Contanos qué pasó antes de solicitar revisión.'); return; }
    inFlight.current = true; setBusy(true); setError(''); setNotice(''); form.begin();
    let persisted = false;
    let attemptingHandoff = false;
    try {
      let savedMessage: SupportMessage | null = null;
      if (body && action !== 'reopen') {
        if (!pending.current || pending.current.body !== body) pending.current = { key: crypto.randomUUID(), body };
        const saved = await api.send(thread.id, pending.current.key, body);
        persisted = true;
        savedMessage = saved.message;
        if (!current()) return;
        setThread(saved.thread); setDraft(''); pending.current = null;
      }
      if (action === 'escalate' || action === 'reopen' || action === 'retry' || (action === 'send' && thread.status === 'ai')) {
        attemptingHandoff = true;
        const saved = await api.intent(thread.id, action === 'reopen' ? 'reopen' : 'escalate');
        if (!current()) return;
        setThread(saved.thread); await refresh();
        if (!current()) return;
        setHandoffPending(false); setNotice('Tu consulta quedó enviada a revisión de MANITO. No es atención inmediata.');
      } else if (action === 'topic' && savedMessage && thread.status === 'ai') {
        // The message is durable. AI latency must never block human escalation or exits.
        setAiWaiting(true);
        void api.assist(savedMessage.id).then(async outcome => {
          if (!mounted.current || identity !== identityEpoch.current || selected.current !== threadId) return;
          if (outcome.state !== 'completed') setNotice(outcomeText[outcome.state] || 'Podés pedir revisión de MANITO.');
          await refresh();
        }).catch(caught => {
          if (mounted.current && identity === identityEpoch.current && selected.current === threadId) setNotice(errorText(caught));
        }).finally(() => {
          if (mounted.current && identity === identityEpoch.current) setAiWaiting(false);
        });
      } else { if (current()) setNotice('Mensaje guardado para el equipo MANITO.'); }
      if (current()) await refresh();
    } catch (caught) {
      if (current()) {
        if (attemptingHandoff) { setHandoffPending(true); setError('Mensaje guardado; no pudimos confirmar el envío a revisión. Podés reintentar la revisión sin volver a escribirlo.'); }
        else setError(errorText(caught));
        void refresh().catch(() => undefined);
      }
    } finally {
      // Support writes are idempotent and recoverable in history; retain unsent drafts,
      // without leaving an unrelated account blocked by a detached critical surface.
      if (identity === identityEpoch.current) {
        form.saved();
        if (current() && ((body && !persisted) || ((action === 'retry' || action === 'reopen') && draft.trim()))) form.dirty();
        inFlight.current = false; if (current()) setBusy(false);
      }
    }
  }

  return <div className="support-overlay" onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <section className="support-panel" role="dialog" aria-modal="true" aria-label="Soporte MANITO" ref={panel}>
      <header className="support-panel__header">
        <div className="support-panel__title">
          {!orderId && thread && <button className="v6-icon-button" type="button" title="Volver a mis consultas" aria-label="Volver a mis consultas" disabled={busy} onClick={() => {
            if (draft.trim() && !window.confirm('Descartar el mensaje sin enviar?')) return;
            form.discard(); selected.current = null; setThread(null); setMessages([]); setDraft(''); pending.current = null;
          }}><ArrowLeft size={20} /></button>}
          <div><h2>{thread ? 'Soporte de este trabajo' : 'Mis consultas'}</h2><small>{thread ? supportStatusLabels[thread.status] : 'Tus conversaciones con MANITO'}</small></div>
        </div>
        <button className="v6-icon-button" type="button" aria-label="Cerrar soporte" title="Cerrar soporte" disabled={busy} onClick={close}><X size={20} /></button>
      </header>
      <div className="support-panel__body">
        <p className="support-safety-note">Este canal no atiende emergencias. Ante peligro inmediato, alejate del riesgo y contactá a los servicios locales de emergencia.</p>
        {loading && <p role="status"><LoaderCircle size={16} className="support-spinner" /> Cargando consulta...</p>}
        {!loading && !thread && <div className="support-thread-list">
          {!threads.length && <p>Todavía no tenés consultas. Podés iniciar una desde el detalle de un trabajo.</p>}
          {threads.map(item => <button type="button" className="support-thread-row" key={item.id} onClick={() => void choose(item)}>
            <span><strong>{supportStatusLabels[item.status]}</strong><small>Trabajo {item.order_id.slice(0, 8)}</small></span><time>{date(item.updated_at)}</time>
          </button>)}
          {threads.length === 100 && <p className="v6-muted">Se muestran las 100 consultas más recientes.</p>}
        </div>}
        {thread && <>
          {thread.status === 'ai' && <section className="support-general-help" aria-label="Ayuda general con IA">
            <h3>Ayuda general · IA</h3>
            <p>La IA responde sólo estos temas generales, sin recibir datos del trabajo ni tus mensajes. Para tu caso particular, escribile al equipo MANITO.</p>
            {aiAvailable && <div className="support-topic-list">{SUPPORT_HELP_TOPICS.map(topic => <button className="v6-secondary" type="button" key={topic.id} disabled={busy || aiWaiting || draft.length > 0 || !!thread.escalated_at} onClick={() => void act('topic', undefined, topic.id)}>{topic.label}</button>)}</div>}
          </section>}
          {thread.status === 'ai' && !aiAvailable && <p role="status" className="v6-note">La IA no está disponible. Podés dejar tu consulta y solicitar revisión de MANITO.</p>}
          {supportPending(thread.status) && <p role="status" className="v6-note">Tu consulta está con el equipo MANITO. La respuesta aparecerá acá. No implica atención inmediata ni activa Protección MANITO.</p>}
          <Messages messages={messages} />
        </>}
        {notice && <p className="support-feedback" role="status">{notice}</p>}
        {aiWaiting && thread?.status === 'ai' && <p role="status">El asistente está preparando una respuesta. Podés pedir revisión humana mientras tanto.</p>}
        {error && <div className="support-error" role="alert"><p>{error}</p>{handoffPending && <button className="v6-secondary" type="button" disabled={busy} onClick={() => void act('retry')}>Reintentar revisión</button>}<button className="v6-secondary" type="button" disabled={busy} onClick={() => { setError(''); void refresh().catch(caught => setError(errorText(caught))); }}><RefreshCw size={16} /> Revisar consulta</button></div>}
      </div>
      {thread && !loading && <footer className="support-panel__footer">
        {thread.status === 'resolved' ? <button className="v6-secondary" type="button" disabled={busy} onClick={() => void act('reopen')}><Headphones size={16} /> Solicitar nueva revisión</button> : <>
          <form data-pwa-tracked onSubmit={event => void act('send', event)}>
            <label className="v6-field"><span>Consulta privada al equipo MANITO</span><textarea rows={3} maxLength={2000} value={draft} disabled={busy} placeholder="Contanos qué pasó. No incluyas PIN ni claves." onChange={event => { setDraft(event.target.value); event.target.value.trim() ? form.dirty() : form.discard(); }} /></label>
            <button className="v6-primary" type="submit" disabled={busy || !draft.trim()}>{busy ? <LoaderCircle size={16} className="support-spinner" /> : <Send size={16} />} {busy ? 'Enviando...' : 'Enviar al equipo MANITO'}</button>
          </form>
          {thread.status === 'ai' && <button className="v6-secondary" type="button" disabled={busy} onClick={() => void act('escalate')}><Headphones size={16} /> Necesito revisión de MANITO</button>}
        </>}
      </footer>}
    </section>
  </div>;
}

export function SupportEntry({ accountId, orderId, compact = false }: { accountId: string; orderId?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={compact ? 'v6-secondary' : 'support-account-entry'} type="button" onClick={() => setOpen(true)}>
      <Headphones size={18} aria-hidden="true" /> {orderId ? 'Consultar a MANITO' : 'Ayuda y consultas'}
    </button>
    {open && <SupportCenter key={accountId} accountId={accountId} orderId={orderId} onClose={() => setOpen(false)} />}
  </>;
}

export function AdminSupportInbox({ accountId, api = supportApi, onExitState }: { accountId: string; api?: SupportApi; onExitState?: (state: { dirty: boolean; busy: boolean }) => void }) {
  const activity = useActivityScope();
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'pending' | 'resolved'>('pending');
  const active = useRef(true);
  const selected = useRef<string | null>(null);
  const epoch = useRef(0);
  const inFlight = useRef(false);
  const pending = useRef<{ key: string; body: string | null; status: 'in_review' | 'resolved' | null } | null>(null);
  useEffect(() => { onExitState?.({ dirty: !!draft.trim(), busy }); }, [draft, busy, onExitState]);
  useEffect(() => () => { onExitState?.({ dirty: false, busy: false }); }, [onExitState]);
  // /admin has no PWA update runtime. Preserve its lifecycle and protect native exits.
  useEffect(() => {
    if (!draft.trim() && !busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [draft, busy]);
  const reload = useCallback(async () => {
    const turn = ++epoch.current;
    const rows = (await api.threads(accountId, true, activity.filter)).filter(row => activity.order(row.order_id));
    const id = selected.current;
    const current = rows.find(row => row.id === id);
    const nextMessages = current ? await api.messages(current.id) : [];
    if (!active.current || turn !== epoch.current || id !== selected.current) return;
    setThreads(rows);
    setThread(current || null);
    setMessages(nextMessages);
  }, [accountId, api, activity]);
  useEffect(() => {
    active.current = true;
    void reload().catch(caught => { if (active.current) setError(errorText(caught)); }).finally(() => { if (active.current) setLoading(false); });
    return () => { active.current = false; epoch.current++; };
  }, [reload]);
  useEffect(() => {
    const refresh = () => { void reload().catch(caught => { if (active.current) setError(errorText(caught)); }); };
    const unsubscribe = api.subscribe(accountId, thread?.id || null, true, refresh, () => {
      active.current = false; epoch.current++; selected.current = null;
      setThreads([]); setThread(null); setMessages([]); setDraft(''); setLoading(false);
      setError('La sesión cambió. Volvé a ingresar al panel.');
    });
    window.addEventListener('focus', refresh); window.addEventListener('online', refresh);
    return () => { unsubscribe(); window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh); };
  }, [accountId, thread?.id, api, reload]);

  async function choose(item: SupportThread | null) {
    if (busy || (draft.trim() && !window.confirm('Descartar la respuesta sin enviar?'))) return;
    pending.current = null; selected.current = item?.id || null;
    setThread(item); setMessages([]); setDraft(''); setError('');
    try { await reload(); } catch (caught) { if (active.current) setError(errorText(caught)); }
  }
  async function update(status: 'in_review' | 'resolved' | null, event?: FormEvent) {
    event?.preventDefault();
    if (!active.current || !thread || inFlight.current) return;
    const body = draft.trim() || null;
    if (!body && !status) return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      if (!pending.current || pending.current.body !== body || pending.current.status !== status) pending.current = { key: crypto.randomUUID(), body, status };
      await api.adminUpdate(thread.id, pending.current.key, body, status);
      if (!active.current) return;
      pending.current = null; setDraft(''); await reload();
    } catch (caught) { if (active.current) setError(errorText(caught)); }
    finally { inFlight.current = false; if (active.current) setBusy(false); }
  }
  return <section className="support-admin">
    <header className="v6-section-head"><div><h1>Soporte MANITO</h1><p>Consultas enviadas a revisión humana. Resolver acá no modifica contratos ni pagos.</p></div>
      <button className="v6-icon-button" type="button" title="Actualizar consultas" aria-label="Actualizar consultas" disabled={busy} onClick={() => void reload().catch(caught => setError(errorText(caught)))}><RefreshCw size={18} /></button></header>
    {error && <p className="support-error" role="alert">{error}</p>}
    {loading ? <p role="status">Cargando consultas...</p> : !thread ? <>
      <div className="v6-filter-tabs" role="tablist" aria-label="Estado de consultas">
        <button role="tab" type="button" aria-selected={filter === 'pending'} onClick={() => setFilter('pending')}>Pendientes</button>
        <button role="tab" type="button" aria-selected={filter === 'resolved'} onClick={() => setFilter('resolved')}>Resueltas</button>
      </div>
      {!threads.filter(row => filter === 'resolved' ? row.status === 'resolved' : supportPending(row.status)).length && <p>No hay consultas en esta vista.</p>}
      {threads.filter(row => filter === 'resolved' ? row.status === 'resolved' : supportPending(row.status)).map(row => <button className="support-thread-row" type="button" key={row.id} onClick={() => void choose(row)}>
        <span><strong>{supportStatusLabels[row.status]}</strong><small>Trabajo {row.order_id.slice(0, 8)}</small></span><time>{date(row.updated_at)}</time>
      </button>)}
      {threads.length === 100 && <p>Se muestran las 100 consultas más recientes.</p>}
    </> : <>
      <div className="support-admin__context"><button className="v6-secondary" type="button" disabled={busy} onClick={() => void choose(null)}><ArrowLeft size={16} /> Bandeja</button><strong>{supportStatusLabels[thread.status]}</strong></div>
      <Messages messages={messages} admin />
      <form className="support-admin__reply" data-pwa-tracked onSubmit={event => void update(thread.status === 'resolved' ? 'in_review' : null, event)}>
        <label className="v6-field"><span>Respuesta para el usuario</span><textarea rows={4} maxLength={2000} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} /></label>
        <div className="v6-actions">
          <button className="v6-primary" type="submit" disabled={busy || !draft.trim()}><Send size={16} /> {busy ? 'Guardando...' : thread.status === 'resolved' ? 'Reabrir y responder' : 'Enviar respuesta'}</button>
          {thread.status !== 'resolved' && <button className="v6-secondary" type="button" disabled={busy} onClick={() => void update('resolved')}><Check size={16} /> Resolver consulta</button>}
          {thread.status === 'awaiting_admin' && <button className="v6-secondary" type="button" disabled={busy} onClick={() => void update('in_review')}><ShieldCheck size={16} /> Tomar revisión</button>}
        </div>
      </form>
    </>}
  </section>;
}
