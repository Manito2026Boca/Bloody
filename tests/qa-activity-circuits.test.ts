import { beforeEach, describe, expect, it, vi } from 'vitest';
import { activityScope, adminActivityCircuits, myActivityCircuit, readPages } from '../app/lib/activityCircuits';

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../app/lib/v6Supabase', () => ({ getV6Supabase: () => db }));

function query(data: unknown[], error: unknown = null) {
  return {
    order: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data, error, count: data.length }),
  };
}

const accounts = ['real', 'qa', 'internal'].map(circuit => ({ user_id: circuit, circuit }));
const orders = ['real', 'qa', 'internal', 'unknown'].map(activity_origin => ({ id: activity_origin, activity_origin }));
beforeEach(() => {
  vi.resetAllMocks();
  db.rpc.mockImplementation(name => name === 'admin_activity_summary' ? {
    data: orders.map(({ activity_origin }, i) => ({
      activity_origin, completed_count: i, confirmed_count: 1, confirmed_amount: String(100 + i), review_count: 0,
    })),
  } : query(accounts));
  db.from.mockReturnValue(query(orders));
});

describe('QA-001 · circuitos de actividad', () => {
  it('consulta el circuito propio de nuevo al cambiar de cuenta, sin enviar identidad', async () => {
    db.rpc.mockResolvedValueOnce({ data: 'qa' }).mockResolvedValueOnce({ data: 'real' });
    expect(await myActivityCircuit()).toBe('qa');
    expect(await myActivityCircuit()).toBe('real');
    expect(db.rpc.mock.calls).toEqual([['my_activity_circuit'], ['my_activity_circuit']]);
  });

  it.each([null, 'unknown', '', 'admin'])('rechaza respuestas propias inválidas (%s)', async data => {
    db.rpc.mockResolvedValueOnce({ data });
    await expect(myActivityCircuit()).rejects.toThrow();
  });

  it('segmenta cuentas y pedidos por fuentes independientes sin reclasificar históricos', async () => {
    const index = await adminActivityCircuits();
    expect(db.rpc).toHaveBeenCalledWith('admin_activity_circuits', {}, { count: 'exact' });
    expect(db.from).toHaveBeenCalledWith('orders');
    for (const filter of ['real', 'qa', 'internal', 'unknown', 'all'] as const) {
      const scope = activityScope(index, filter);
      expect(scope.metrics.map(row => row.amount)).toEqual(filter === 'all' ? [100, 101, 102, 103] :
        [100 + orders.findIndex(row => row.id === filter)]);
      expect(scope.orderCount).toBe(filter === 'all' ? 4 : 1);
      expect(scope.account('missing')).toBe(filter === 'all');
      expect(scope.order(null)).toBe(filter === 'all');
      for (const { id } of orders) {
        expect(scope.order(id)).toBe(filter === 'all' || filter === id);
        expect(scope.account(id)).toBe(filter === 'all' || (id !== 'unknown' && filter === id));
      }
    }
  });

  it('no publica datos parciales ante errores de RPC, permisos o circuitos inválidos', async () => {
    db.rpc.mockReturnValueOnce(query(accounts)).mockResolvedValueOnce({ data: [] });
    await expect(adminActivityCircuits()).rejects.toThrow();
    db.rpc.mockReturnValueOnce(query(accounts)).mockResolvedValueOnce({ data: null, error: new Error('summary') });
    await expect(adminActivityCircuits()).rejects.toThrow();
    db.rpc.mockReturnValueOnce(query([], new Error('denied')));
    await expect(adminActivityCircuits()).rejects.toThrow();
    db.from.mockReturnValueOnce(query([], new Error('denied')));
    await expect(adminActivityCircuits()).rejects.toThrow();
    db.from.mockReturnValueOnce(query([{ id: 'legacy', activity_origin: null }]));
    await expect(adminActivityCircuits()).rejects.toThrow();
    db.rpc.mockReturnValueOnce(query([...accounts, ...accounts]));
    await expect(adminActivityCircuits()).rejects.toThrow();
  });

  it('recorre páginas antes de filtrar y rechaza páginas truncadas o totales cambiantes', async () => {
    const pages = async (offset: number) => ({ data: accounts.slice(offset, offset + 1), count: 3, error: null });
    expect(await readPages(pages)).toEqual(accounts);
    await expect(readPages(async offset => ({ ...await pages(offset), count: 4 }))).rejects.toThrow();
    await expect(readPages(async offset => ({ ...await pages(offset), count: 3 + offset }))).rejects.toThrow();
  });
});
