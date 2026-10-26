export type SupportStatus = 'ai' | 'awaiting_admin' | 'in_review' | 'resolved';
export type SupportRole = 'user' | 'assistant' | 'admin';
export type SupportRequestState = 'pending' | 'completed' | 'failed' | 'superseded';
export type SupportIntent = 'escalate' | 'reopen';

export type SupportThread = {
  id: string;
  order_id: string;
  owner_id?: string;
  status: SupportStatus;
  escalated_at: string | null;
  created_at: string;
  updated_at: string;
};
export type SupportMessage = {
  id: string;
  thread_id: string;
  role: SupportRole;
  body: string;
  created_at: string;
};
export type SupportResult = { thread: SupportThread; message: SupportMessage | null };
export type SupportContext = {
  service: string | null;
  mode: string;
  status: string;
  agreed_price: number | null;
  currency: string;
  approved_extras_total: number;
  scheduled_at: string | null;
  contracted_at: string | null;
};
export type SupportReservation = {
  request_id: string | null;
  state: SupportRequestState | 'unavailable' | 'quota_exceeded' | 'busy';
  execute: boolean;
  context: SupportContext | null;
};
export type SupportAiOutcome = { state: SupportReservation['state']; message?: SupportMessage | null };
export type SupportFinishResult = { state: SupportRequestState; message: SupportMessage | null };

export const supportStatusLabels: Record<SupportStatus, string> = {
  ai: 'Asistente MANITO',
  awaiting_admin: 'Esperando revision de MANITO',
  in_review: 'En revision',
  resolved: 'Consulta resuelta',
};
