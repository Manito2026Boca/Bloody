import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SupportCenter, AdminSupportInbox } from '../../app/components/SupportManito';
import AdminPageClient from '../../app/admin/AdminPageClient';
import { PwaUpdateProvider, usePwaSafety } from '../../app/components/PwaUpdateProvider';
import { owner, order, supportApi, pwa, qa } from './fixture';

function Probe() { const registry = usePwaSafety(); useEffect(() => { qa.registry = registry; }, [registry]); return null; }
function Owner() {
  const [open, setOpen] = useState(true);
  return <PwaUpdateProvider port={pwa.port}><Probe />{open ? <SupportCenter accountId={owner} orderId={order} api={supportApi} onClose={() => { qa.controls.closed = true; setOpen(false); }} /> : <p>Support closed</p>}</PwaUpdateProvider>;
}
const view = new URLSearchParams(location.search).get('view');
createRoot(document.getElementById('root')!).render(view === 'owner' ? <Owner /> : view === 'parent' ? <AdminPageClient /> : <main className="v6-app v6-admin-app"><div className="v6-content"><AdminSupportInbox accountId={owner} api={supportApi} /></div></main>);
