'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AdminCircuits, useActivityScope } from '../components/ActivityCircuit';
import { AdminVerificationInbox } from '../components/AdminVerificationInbox';
import { AdminSupportInbox } from '../components/SupportManito';
import { ProtectionAdminCase } from '../components/ProtectionManito';
import {
  getV6MyCapabilities,
  listV6AdminComplaintReviews,
} from '../lib/v6Api';
import { getV6Supabase } from '../lib/v6Supabase';
import type {
  V6AdminComplaintReview,
} from '../lib/v6Types';

export default function AdminPageClient() {
  const [account, setAccount] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    try {
      const { data } = getV6Supabase().auth.onAuthStateChange((_, session) => {
        setAccount(session?.user.id ?? null);
      });
      return () => data.subscription.unsubscribe();
    } catch {
      setAccount(null);
    }
  }, []);
  return <AdminSession key={account} accountId={account} />;
}

function AdminSession({ accountId }: { accountId?: string | null }) {
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [notice, setNotice] = useState('');
  const [section, setSection] = useState<'verifications' | 'protection' | 'support'>('verifications');
  const supportExit = useRef({ dirty: false, busy: false });
  const trackSupportExit = useCallback((state: { dirty: boolean; busy: boolean }) => { supportExit.current = state; }, []);
  const canLeaveSupport = () => {
    if (section !== 'support') return true;
    if (supportExit.current.busy) { setNotice('Esperá a que termine de guardarse la respuesta.'); return false; }
    return !supportExit.current.dirty || window.confirm('Tenés una respuesta sin enviar. ¿Querés descartarla?');
  };
  const changeSection = (next: typeof section) => { if (next !== section && canLeaveSupport()) setSection(next); };

  useEffect(() => {
    if (accountId === undefined) return;
    let active = true;
    if (!accountId) {
      setLoading(false);
      return;
    }
    void getV6MyCapabilities()
      .then(capabilities => { if (active) setAuthorized(capabilities.admin); })
      .catch(() => { if (active) setAuthorized(false); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accountId]);

  if (loading) {
    return <main className="v6-app v6-admin-app v6-center"><section className="v6-card"><strong>Verificando acceso...</strong></section></main>;
  }

  if (!authorized) {
    return (
      <main className="v6-app v6-admin-app v6-center">
        <section className="v6-card v6-stack">
          <h1>Acceso restringido</h1>
          <p>Este panel está disponible únicamente para administradores MANITO.</p>
          <a className="v6-primary" href="/">Volver a MANITO</a>
        </section>
      </main>
    );
  }

  return (
    <main className="v6-app v6-admin-app">
      <header className="v6-top">
        <div><strong>MANITO</strong><p>Panel administrativo</p></div>
        <a className="v6-secondary" href="/" onClick={event => { if (!canLeaveSupport()) event.preventDefault(); }}>Volver a la app</a>
      </header>
      <div className="v6-content">
        {notice && <button className="v6-toast" type="button" onClick={() => setNotice('')}>{notice}</button>}
        <ActivityIndicator />
        <AdminCircuits canChange={canLeaveSupport}>
          <nav className="admin-primary-nav" aria-label="Secciones administrativas">
            <button type="button" aria-current={section === 'verifications' ? 'page' : undefined} onClick={() => changeSection('verifications')}>Verificaciones</button>
            <button type="button" aria-current={section === 'protection' ? 'page' : undefined} onClick={() => changeSection('protection')}>Protección MANITO</button>
            <button type="button" aria-current={section === 'support' ? 'page' : undefined} onClick={() => changeSection('support')}>Soporte</button>
          </nav>
          {section === 'verifications' ? (
            <AdminVerificationInbox setNotice={setNotice} />
          ) : section === 'support' && accountId ? (
            <AdminSupportInbox key={accountId} accountId={accountId} onExitState={trackSupportExit} />
          ) : (
            <ProtectionInbox setNotice={setNotice} />
          )}
        </AdminCircuits>
      </div>
    </main>
  );
}

function ProtectionInbox({ setNotice }: { setNotice: (message: string) => void }) {
  const activity = useActivityScope();
  const [complaints, setComplaints] = useState<V6AdminComplaintReview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const epoch = useRef(0);
  const refresh = useCallback(async () => {
    const turn = ++epoch.current;
    try {
      const rows = await listV6AdminComplaintReviews();
      if (epoch.current !== turn) return;
      setComplaints(rows.filter(row => activity.order(row.order_id)));
      setFailed(false);
    } catch {
      if (epoch.current !== turn) return;
      setComplaints(null);
      setFailed(true);
    }
  }, [activity]);
  useEffect(() => {
    void refresh();
    return () => { epoch.current++; };
  }, [refresh]);
  if (failed) return <p role="alert">No pudimos cargar los casos. <button type="button" onClick={refresh}>Reintentar</button></p>;
  if (!complaints) return <p role="status">Cargando casos…</p>;
  return <section className="v6-card v6-stack">
    <div className="v6-section-head"><div><h1>Protección MANITO</h1><p>Casos que requieren intervención administrativa.</p></div><span>{complaints.length}</span></div>
    <div className="v6-admin-review-list">
      {complaints.map(complaint => (
        <ProtectionAdminCase key={complaint.id} item={complaint} notify={setNotice} refresh={refresh} />
      ))}
      {!complaints.length && <p className="v6-muted">No hay casos de Protección abiertos.</p>}
    </div>
  </section>;
}
