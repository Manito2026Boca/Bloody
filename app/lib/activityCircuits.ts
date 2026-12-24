import { getV6Supabase } from './v6Supabase';

export type AccountCircuit = 'real' | 'qa' | 'internal';
export type ActivityOrigin = AccountCircuit | 'unknown';
export type ActivityFilter = ActivityOrigin | 'all';

function accountCircuit(value: unknown): AccountCircuit {
  if (value === 'real' || value === 'qa' || value === 'internal') return value;
  throw new Error('Circuito de cuenta inválido.');
}

export async function myActivityCircuit() {
  const { data, error } = await getV6Supabase().rpc('my_activity_circuit');
  if (error) throw error;
  return accountCircuit(data);
}

// Read an ordered, complete snapshot. Never interpret a failed or truncated page as real.
export async function readPages<T>(fetchPage: (offset: number) => PromiseLike<{
  data: T[] | null; count: number | null; error: unknown;
}>) {
  const rows: T[] = [];
  let total: number | undefined;
  do {
    const { data, count, error } = await fetchPage(rows.length);
    if (error || !data || count == null || !Number.isSafeInteger(count) || (total !== undefined && total !== count)
      || (!data.length && rows.length < count) || rows.length + data.length > count) {
      throw new Error('No se pudo completar la consulta.');
    }
    rows.push(...data);
    total = count;
  } while (rows.length < total);
  return rows;
}

const originsList = ['real', 'qa', 'internal', 'unknown'] as const;

function metric(value: unknown, amount = false) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !String(value).trim()
    || !Number.isFinite(Number(value)) || Number(value) < 0 || (!amount && !Number.isSafeInteger(Number(value)))) {
    throw new Error('Métrica inválida.');
  }
  return Number(value);
}

async function adminSummary() {
  const { data, error } = await getV6Supabase().rpc('admin_activity_summary');
  if (error || !Array.isArray(data)) throw new Error('No se pudo verificar el resumen.');
  const summary = new Map<ActivityOrigin, { completed: number; confirmed: number; amount: number; reviewed: number }>();
  for (const row of data) {
    const origin = row.activity_origin === 'unknown' ? 'unknown' : accountCircuit(row.activity_origin);
    if (summary.has(origin)) throw new Error('Resumen duplicado.');
    summary.set(origin, {
      completed: metric(row.completed_count), confirmed: metric(row.confirmed_count),
      amount: metric(row.confirmed_amount, true), reviewed: metric(row.review_count),
    });
  }
  return summary;
}

export async function adminActivityCircuits() {
  const db = getV6Supabase();
  const [accounts, orders, summary] = await Promise.all([
    readPages<{ user_id: string; circuit: unknown }>(offset =>
      db.rpc('admin_activity_circuits', {}, { count: 'exact' }).order('user_id').range(offset, offset + 499)),
    readPages<{ id: string; activity_origin: unknown }>(offset =>
      db.from('orders').select('id,activity_origin', { count: 'exact' }).order('id').range(offset, offset + 499)),
    adminSummary(),
  ]);
  const users = new Map<string, AccountCircuit>();
  const origins = new Map<string, ActivityOrigin>();
  for (const { user_id, circuit } of accounts) {
    if (!user_id || users.has(user_id)) throw new Error('Cuenta inválida.');
    users.set(user_id, accountCircuit(circuit));
  }
  for (const { id, activity_origin } of orders) {
    if (!id || origins.has(id)) throw new Error('Pedido inválido.');
    origins.set(id, activity_origin === 'unknown' ? 'unknown' : accountCircuit(activity_origin));
  }
  for (const origin of origins.values()) {
    if (!summary.has(origin)) throw new Error('Resumen incompleto.');
  }
  return { users, origins, summary };
}

export function activityScope({ users, origins, summary }: Awaited<ReturnType<typeof adminActivityCircuits>>, filter: ActivityFilter) {
  const matches = (origin: ActivityOrigin | undefined) => filter === 'all' || origin === filter;
  return {
    filter,
    account: (id: string) => matches(users.get(id)),
    order: (id: string | null) => matches(id ? origins.get(id) : undefined),
    metrics: originsList.filter(matches).map(origin => ({
      origin, ...(summary.get(origin) ?? { completed: 0, confirmed: 0, amount: 0, reviewed: 0 }),
    })),
    orderCount: Array.from(origins.values()).filter(matches).length,
  };
}
