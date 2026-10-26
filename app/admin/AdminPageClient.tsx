'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [complaints, setComplaints] = useState<V6AdminComplaintReview[]>([]);
  const [notice, setNotice] = useState('');
  const [section, setSection] = useState<'verifications' | 'protection' | 'support'>('verifications');
  const [accountId, setAccountId] = useState<string | null>(null);
  const supportExit = useRef({ dirty: false, busy: false });
  const trackSupportExit = useCallback((state: { dirty: boolean; busy: boolean }) => { supportExit.current = state; }, []);
  const canLeaveSupport = () => {
    if (section !== 'support') return true;
    if (supportExit.current.busy) { setNotice('Esperá a que termine de guardarse la respuesta.'); return false; }
    return !supportExit.current.dirty || window.confirm('Tenés una respuesta sin enviar. ¿Querés descartarla?');
  };
  const changeSection = (next: typeof section) => { if (next !== section && canLeaveSupport()) setSection(next); };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data } = await getV6Supabase().auth.getSession();
        if (!data.session) return;
        const capabilities = await getV6MyCapabilities();
        if (!active || !capabilities.admin) return;
        setAccountId(data.session.user.id);
        setAuthorized(true);
        const nextComplaints = await listV6AdminComplaintReviews();
        if (!active) return;
        setComplaints(nextComplaints);
      } catch {
        if (active) setAuthorized(false);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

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
          <section className="v6-card v6-stack">
            <div className="v6-section-head"><div><h1>Protección MANITO</h1><p>Casos que requieren intervención administrativa.</p></div><span>{complaints.length}</span></div>
            <div className="v6-admin-review-list">
              {complaints.map((complaint) => (
                <ProtectionAdminCase
                  key={complaint.id}
                  item={complaint}
                  notify={setNotice}
                  refresh={async () => setComplaints(await listV6AdminComplaintReviews())}
                />
              ))}
              {!complaints.length && <p className="v6-muted">No hay casos de Protección abiertos.</p>}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
