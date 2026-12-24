'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { activityScope, adminActivityCircuits, myActivityCircuit, type AccountCircuit, type ActivityFilter } from '../lib/activityCircuits';

export function ActivityIndicator() {
  const [state, setState] = useState<AccountCircuit | 'error' | 'loading'>('loading');
  useEffect(() => {
    if (state !== 'loading') return;
    let active = true;
    void myActivityCircuit().then(value => { if (active) setState(value); })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [state]);
  if (state === 'real') return null;
  if (state === 'loading') return <p role="status">Verificando circuito…</p>;
  if (state === 'error') return <div className="v6-alert" role="alert">
    No pudimos verificar el circuito. Evitá realizar pagos.
    <button type="button" className="v6-text-button" onClick={() => setState('loading')}>Reintentar</button>
  </div>;
  return <details className="v6-circuit">
    <summary>Modo de prueba · {state === 'qa' ? 'QA' : 'Interno'}</summary>
    <p>Los pagos de prueba se registran sin movimiento real de dinero. No hagas transferencias ni entregues efectivo.</p>
  </details>;
}

const labels = { real: 'Real', qa: 'QA', internal: 'Interno', unknown: 'Sin clasificar' };
const pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

const Scope = createContext<ReturnType<typeof activityScope> | null>(null);

export function useActivityScope() {
  const value = useContext(Scope);
  if (!value) throw new Error('Falta seleccionar el circuito administrativo.');
  return value;
}

export function AdminCircuits({ children, canChange }: { children: ReactNode; canChange?: () => boolean }) {
  const [filter, setFilter] = useState<ActivityFilter>('real');
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof adminActivityCircuits>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void adminActivityCircuits().then(data => { if (active) setSnapshot(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [revision]);
  const scope = useMemo(() => snapshot && activityScope(snapshot, filter), [snapshot, filter]);
  function refresh(next: ActivityFilter) {
    if (canChange && !canChange()) return;
    setSnapshot(null);
    setFailed(false);
    setFilter(next);
    setRevision(value => value + 1);
  }
  return <>
    <div className="v6-circuit">
      <label>Circuito de actividad
        <select value={filter} onChange={event => refresh(event.target.value as ActivityFilter)}>
          <option value="real">Real</option>
          <option value="qa">QA</option>
          <option value="internal">Interno</option>
          <option value="unknown">Sin clasificar (históricos)</option>
          <option value="all">Todo</option>
        </select>
      </label>
      {scope && <strong>Pedidos · {scope.orderCount}</strong>}
      {filter === 'all' && <p>Incluye pruebas, actividad interna e históricos sin clasificar.</p>}
      {failed && <p role="alert">No pudimos verificar los circuitos. Las vistas están ocultas.</p>}
      {!scope && !failed ? <p role="status">Cargando circuitos…</p> :
        <button className="v6-text-button" type="button" onClick={() => refresh(filter)}>{failed ? 'Reintentar' : 'Actualizar circuitos'}</button>}
    </div>
    {scope && <Scope.Provider key={revision} value={scope}>
      <section className="v6-card v6-stack" aria-label="Estadísticas por origen">
        {scope.metrics.map(({ origin, completed, confirmed, reviewed, amount }) => (
          <article key={origin}>
            <h3>{labels[origin]}</h3>
            <p>{completed} trabajos completados · {confirmed} pedidos con pago confirmado · {reviewed} con calificación</p>
            <p>{origin === 'qa' || origin === 'internal' ? 'Volumen manual simulado' :
              origin === 'unknown' ? 'Volumen manual sin clasificar' : 'Volumen manual confirmado'} · <strong>{pesos.format(amount)}</strong></p>
          </article>
        ))}
        <small>Los importes registrados no representan ingresos ni facturación de MANITO.</small>
      </section>
      {children}
    </Scope.Provider>}
  </>;
}
