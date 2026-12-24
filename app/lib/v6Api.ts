'use client';

import type { RealtimeChannel } from '@supabase/supabase-js';
import { getV6Supabase } from './v6Supabase';
import { requireSuccessfulPinAttempt } from './v6PinAttempt';
import type {
  V6AdminComplaintReview,
  V6AdminProfessionalReview,
  V6AdminProfessionalReviewSummary,
  V6AdminReviewStatus,
  V6AdminSetting,
  V6AssignmentMode,
  V6ClientAddress,
  V6Complaint,
  V6Message,
  V6Mode,
  V6Notification,
  V6NotificationPage,
  V6Order,
  V6OrderExtra,
  V6OrderPhoto,
  V6OrderProposal,
  V6Payment,
  V6PaymentMethod,
  V6PaymentProfile,
  V6PortfolioItem,
  V6Profile,
  V6ProfessionalDocument,
  V6ProfessionalOnboarding,
  V6ProfessionalPaymentAccount,
  V6ProfessionalPayoutDetails,
  V6ProfessionalProfile,
  V6ProfessionalService,
  V6ProfessionalSpecialty,
  V6PublicProfessional,
  V6RecurringServicePlan,
  V6Rating,
  V6Role,
  V6Service,
  V6Specialty,
  V6UserSecurityPreferences,
  V6Workroom,
  V6WorkroomTimelinePage,
} from './v6Types';

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function singleRpcRow<T>(data: T | T[] | null, fallbackMessage: string): T {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error(fallbackMessage);
  return row;
}

function isMissingV5Table(error: { message: string; code?: string } | null) {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === '42703' ||
    error.message.includes('Could not find') ||
    error.message.includes('schema cache') ||
    error.message.includes('does not exist')
  );
}

function safeStorageFileName(name: string) {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'archivo';
}

function uniqueStoragePart() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const safeOrderColumns = [
  'id',
  'activity_origin',
  'recurring_plan_id',
  'recurrence_due_at',
  'client_id',
  'professional_id',
  'service_id',
  'description',
  'address',
  'mode',
  'scheduled_at',
  'estimated_duration_minutes',
  'scheduled_end',
  'status',
  'price',
  'estimated_price',
  'agreed_price',
  'agreed_scope',
  'contracted_at',
  'accepted_proposal_id',
  'contract_snapshot',
  'pricing_policy_snapshot',
  'client_price_consent_amount',
  'client_price_consented_at',
  'price_confirmation_status',
  'price_confirmation_professional_id',
  'price_confirmation_estimated_amount',
  'price_confirmation_proposed_amount',
  'price_confirmation_scope',
  'price_confirmation_components',
  'price_confirmation_policy_snapshot',
  'price_confirmation_requested_at',
  'price_confirmation_deadline_at',
  'price_confirmation_responded_at',
  'price_confirmation_reason',
  'client_lat',
  'client_lng',
  'location_id',
  'required_specialty_id',
  'created_at',
  'updated_at',
  'accepted_at',
  'completed_at',
  'cancelled_by',
  'cancelled_at',
  'cancellation_actor',
  'cancellation_reason',
  'cancellation_note',
  'cancellation_phase',
  'cancellation_responsibility',
  'cancellation_fee',
  'assignment_mode',
  'preferred_professional_id',
  'manual_requested_professional_id',
  'manual_requested_at',
  'manual_response_deadline_at',
  'manual_response_status',
  'manual_response_reason',
  'manual_responded_at',
  'manual_request_history',
  'matching_status',
  'matching_started_at',
  'matching_current_round',
  'matching_cycle',
  'matching_round_deadline_at',
  'matching_failed_at',
  'payment_method',
  'guarantee_days',
  'protection_window_days',
  'eta_minutes',
  'payment_status',
  'online_payment_required',
  'payment_required_at',
  'paid_at',
].join(',');

const safeOrderSelect = `${safeOrderColumns},service:services(id,slug,name,emoji,base_price,active,allow_immediate,allow_scheduled,allow_quote,supports_recurring,requires_completion_evidence),client:profiles!orders_client_id_fkey(id,full_name,city),professional:profiles!orders_professional_id_fkey(id,full_name,city),reserved_professional:profiles!orders_price_confirmation_professional_id_fkey(id,full_name,city)`;

type V6VisibleOrderPin = {
  order_id: string;
  pin_stage: 'start' | 'end';
  pin_value: string;
};

function orderCanHaveVisibleClientPin(order: Pick<V6Order, 'status'>) {
  return order.status === 'en_sitio' || order.status === 'trabajando';
}

async function attachVisibleOrderPins(orders: V6Order[]) {
  const pinCandidates = orders.filter(orderCanHaveVisibleClientPin);
  if (!pinCandidates.length) return orders;

  const pinResults = await Promise.all(
    pinCandidates.map(async (order) => {
      const { data, error } = await getV6Supabase().rpc('get_order_pin', {
        p_order_id: order.id,
      });
      if (isMissingV5Table(error)) return null;
      fail(error);
      return ((data || []) as V6VisibleOrderPin[])[0] || null;
    }),
  );

  const pinsByOrderId = new Map<string, V6VisibleOrderPin>();
  for (const pin of pinResults) {
    if (pin?.order_id && pin.pin_value) pinsByOrderId.set(pin.order_id, pin);
  }

  return orders.map((order) => {
    const pin = pinsByOrderId.get(order.id);
    if (!pin) return order;
    if (pin.pin_stage === 'start') return { ...order, start_pin: pin.pin_value, end_pin: null };
    return { ...order, start_pin: null, end_pin: pin.pin_value };
  });
}

export async function getV6Profile(userId: string) {
  void userId;
  const { data: rpcData, error: rpcError } = await getV6Supabase().rpc('get_my_profile');
  if (!isMissingV5Table(rpcError)) {
    fail(rpcError);
    return rpcData as V6Profile;
  }

  const { data, error } = await getV6Supabase()
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  fail(error);
  return data as V6Profile;
}

export async function getV6MyCapabilities() {
  const { data, error } = await getV6Supabase().rpc('get_my_manito_capabilities');
  fail(error);
  const capabilities = (data || {}) as { admin?: boolean };
  return { admin: capabilities.admin === true };
}

export async function completeV6Profile(input: {
  fullName: string;
  role: V6Role;
  phone?: string;
  city?: string;
}) {
  const { data, error } = await getV6Supabase().rpc('complete_profile', {
    p_full_name: input.fullName,
    p_role: input.role,
    p_phone: input.phone || null,
    p_city: input.city || null,
  });
  fail(error);
  return data as V6Profile;
}

export async function updateV6Profile(
  userId: string,
  patch: Pick<V6Profile, 'full_name'> &
    Partial<Pick<V6Profile, 'phone' | 'city' | 'lat' | 'lng'>>,
) {
  const current = await getV6Profile(userId);
  const { data, error } = await getV6Supabase().rpc('update_my_profile', {
    p_full_name: patch.full_name,
    p_phone: patch.phone === undefined ? current.phone : patch.phone,
    p_city: patch.city === undefined ? current.city : patch.city,
    p_lat: patch.lat === undefined ? current.lat : patch.lat,
    p_lng: patch.lng === undefined ? current.lng : patch.lng,
  });
  if (!isMissingV5Table(error)) {
    fail(error);
    return data as V6Profile;
  }

  const { data: fallbackData, error: fallbackError } = await getV6Supabase()
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .single();
  fail(fallbackError);
  return fallbackData as V6Profile;
}

export async function setV6Availability(userId: string, isAvailable: boolean) {
  void userId;
  const { data, error } = await getV6Supabase().rpc('set_my_availability', {
    p_is_available: isAvailable,
  });
  if (!isMissingV5Table(error)) {
    fail(error);
    return data as V6Profile;
  }

  const { data: fallbackData, error: fallbackError } = await getV6Supabase()
    .from('profiles')
    .update({ is_available: isAvailable })
    .eq('id', userId)
    .select('*')
    .single();
  fail(fallbackError);
  return fallbackData as V6Profile;
}

export async function listV6Services() {
  const { data, error } = await getV6Supabase()
    .from('services')
    .select('*')
    .eq('active', true)
    .order('id');
  fail(error);
  return (data || []) as V6Service[];
}

export async function listV6Specialties() {
  const { data, error } = await getV6Supabase()
    .from('specialties')
    .select('*')
    .eq('active', true)
    .order('service_id')
    .order('position')
    .order('name');
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6Specialty[];
}

export async function listV6ProfessionalServices(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('professional_services')
    .select('*')
    .eq('professional_id', userId);
  fail(error);
  return (data || []) as V6ProfessionalService[];
}

export async function listV6ProfessionalSpecialties(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('professional_specialties')
    .select('*')
    .eq('professional_id', userId);
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6ProfessionalSpecialty[];
}

export async function listV6PublicProfessionals() {
  const supabase = getV6Supabase();
  const { data: rpcProfiles, error: rpcError } = await supabase.rpc('list_public_professionals');
  if (rpcError && !isMissingV5Table(rpcError)) fail(rpcError);

  let profiles = rpcProfiles as V6PublicProfessional['profile'][] | null;

  if (isMissingV5Table(rpcError)) {
    const { data: fallbackProfiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id,full_name,city,is_available,lat,lng')
      .eq('role', 'professional')
      .eq('is_available', true)
      .order('full_name');
    fail(profilesError);
    profiles = fallbackProfiles as V6PublicProfessional['profile'][] | null;
  }

  const professionalIds = ((profiles || []) as V6PublicProfessional['profile'][]).map((profile) => profile.id);
  if (!professionalIds.length) return [];

  const [professionalProfilesResult, trustResult, servicesResult, specialtiesResult] = await Promise.all([
    supabase
      .from('professional_profiles')
      .select('*')
      .in('professional_id', professionalIds),
    supabase.rpc('list_public_professional_trust'),
    supabase
      .from('professional_services')
      .select('*')
      .in('professional_id', professionalIds),
    supabase
      .from('professional_specialties')
      .select('*')
      .in('professional_id', professionalIds),
  ]);

  if (isMissingV5Table(professionalProfilesResult.error)) return [];
  if (trustResult.error && !isMissingV5Table(trustResult.error)) fail(trustResult.error);
  if (isMissingV5Table(servicesResult.error)) return [];
  if (isMissingV5Table(specialtiesResult.error)) return [];
  fail(professionalProfilesResult.error);
  fail(servicesResult.error);
  fail(specialtiesResult.error);

  const publicProfiles = (profiles || []) as V6PublicProfessional['profile'][];
  const professionalProfiles = (professionalProfilesResult.data || []) as V6ProfessionalProfile[];
  const trustRows = (trustResult.data || []) as Array<Pick<
    V6ProfessionalProfile,
    'professional_id' | 'trust_rating_avg' | 'trust_review_count' | 'trust_completed_jobs' |
    'identity_reviewed' | 'professional_documents_reviewed'
  >>;
  const professionalServices = (servicesResult.data || []) as V6ProfessionalService[];
  const professionalSpecialties = (specialtiesResult.data || []) as V6ProfessionalSpecialty[];

  return publicProfiles
    .map((profile) => ({
      profile,
      professional_profile: (() => {
        const professionalProfile = professionalProfiles.find((item) => item.professional_id === profile.id);
        const trust = trustRows.find((item) => item.professional_id === profile.id);
        return professionalProfile ? { ...professionalProfile, ...trust } : null;
      })(),
      services: professionalServices.filter((item) => item.professional_id === profile.id),
      specialties: professionalSpecialties.filter((item) => item.professional_id === profile.id),
    }))
    .filter((professional) => professional.services.length > 0) as V6PublicProfessional[];
}

export async function saveV6ProfessionalSpecialties(
  userId: string,
  specialtyIds: number[],
  specialties: V6Specialty[],
) {
  const supabase = getV6Supabase();
  const { error: deleteError } = await supabase
    .from('professional_specialties')
    .delete()
    .eq('professional_id', userId);
  if (isMissingV5Table(deleteError)) return [];
  fail(deleteError);

  if (!specialtyIds.length) return [];

  const rows = specialtyIds
    .map((specialtyId) => {
      const specialty = specialties.find((item) => item.id === specialtyId);
      if (!specialty) return null;
      return {
        professional_id: userId,
        service_id: specialty.service_id,
        specialty_id: specialty.id,
      };
    })
    .filter(
      (row): row is { professional_id: string; service_id: number; specialty_id: number } =>
        Boolean(row),
    );

  if (!rows.length) return [];

  const { data, error } = await supabase
    .from('professional_specialties')
    .insert(rows)
    .select('*');
  fail(error);
  return (data || []) as V6ProfessionalSpecialty[];
}

export async function addV6ProfessionalService(userId: string, service: V6Service) {
  const { data, error } = await getV6Supabase()
    .from('professional_services')
    .insert({ professional_id: userId, service_id: service.id, price_from: service.base_price ?? null })
    .select('*')
    .single();
  fail(error);
  return data as V6ProfessionalService;
}

export async function removeV6ProfessionalService(userId: string, serviceId: number) {
  const { error } = await getV6Supabase()
    .from('professional_services')
    .delete()
    .eq('professional_id', userId)
    .eq('service_id', serviceId);
  if (error?.code === '23503') throw new Error('Este servicio está vinculado a un trabajo y no se puede quitar.');
  fail(error);
}

export async function saveV6SpecialtiesForService(
  userId: string,
  serviceId: number,
  selectedIds: number[],
  catalog: V6Specialty[],
) {
  const allowed = new Set(catalog.filter((item) => item.service_id === serviceId).map((item) => item.id));
  if (selectedIds.some((id) => !allowed.has(id))) throw new Error('Especialidad inválida para este servicio.');

  const supabase = getV6Supabase();
  const { data: existing, error: readError } = await supabase
    .from('professional_specialties')
    .select('*')
    .eq('professional_id', userId)
    .eq('service_id', serviceId);
  fail(readError);
  const current = (existing || []) as V6ProfessionalSpecialty[];
  const currentIds = new Set(current.map((item) => item.specialty_id));
  const desiredIds = new Set(selectedIds);
  const additions = [...desiredIds].filter((id) => !currentIds.has(id));
  const removals = [...currentIds].filter((id) => !desiredIds.has(id));

  if (additions.length) {
    const { error } = await supabase.from('professional_specialties').insert(
      additions.map((specialtyId) => ({ professional_id: userId, service_id: serviceId, specialty_id: specialtyId })),
    );
    fail(error);
  }
  if (removals.length) {
    const { error } = await supabase.from('professional_specialties')
      .delete()
      .eq('professional_id', userId)
      .eq('service_id', serviceId)
      .in('specialty_id', removals);
    fail(error);
  }

  const { data, error } = await supabase.from('professional_specialties')
    .select('*')
    .eq('professional_id', userId)
    .eq('service_id', serviceId);
  fail(error);
  return (data || []) as V6ProfessionalSpecialty[];
}

export async function listV6ClientAddresses(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('client_addresses')
    .select('*')
    .eq('client_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6ClientAddress[];
}

export async function upsertV6ClientAddress(input: {
  id?: string;
  clientId: string;
  label: string;
  line: string;
  city?: string | null;
  lat: number | null;
  lng: number | null;
  isDefault?: boolean;
}) {
  const { data, error } = await getV6Supabase().rpc('upsert_client_address', {
    p_data: {
      id: input.id,
      label: input.label,
      line: input.line,
      city: input.city || null,
      lat: input.lat,
      lng: input.lng,
      is_default: Boolean(input.isDefault),
    },
  });
  fail(error);
  return data as V6ClientAddress;
}

export async function listV6PaymentProfiles(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('payment_methods')
    .select('*')
    .eq('profile_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });
  if (isMissingV5Table(error)) return [];
  fail(error);
  const unique = new Map<V6PaymentMethod, V6PaymentProfile>();
  for (const item of (data || []) as V6PaymentProfile[]) {
    if (!unique.has(item.type)) unique.set(item.type, item);
  }
  return [...unique.values()];
}

export async function addV6PaymentProfile(input: {
  profileId: string;
  type: V6PaymentMethod;
  label: string;
  last4?: string | null;
  isDefault?: boolean;
}) {
  const supabase = getV6Supabase();
  if (input.isDefault) {
    const { error: resetError } = await supabase
      .from('payment_methods')
      .update({ is_default: false })
      .eq('profile_id', input.profileId);
    fail(resetError);
  }
  const { data, error } = await getV6Supabase()
    .from('payment_methods')
    .upsert({
      profile_id: input.profileId,
      type: input.type,
      label: input.label,
      last4: input.last4 || null,
      is_default: input.isDefault ?? false,
    }, { onConflict: 'profile_id,type' })
    .select('*')
    .single();
  fail(error);
  return data as V6PaymentProfile;
}

export async function getV6UserSecurityPreferences(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('user_security_preferences')
    .select('*')
    .eq('profile_id', userId)
    .maybeSingle();
  if (isMissingV5Table(error)) return null;
  fail(error);
  return data as V6UserSecurityPreferences | null;
}

export async function upsertV6UserSecurityPreferences(input: {
  profileId: string;
  accountType: V6UserSecurityPreferences['account_type'];
  taxId?: string | null;
  trustedContact?: string | null;
  hidePhoneInChat: boolean;
}) {
  const { data, error } = await getV6Supabase()
    .from('user_security_preferences')
    .upsert({
      profile_id: input.profileId,
      account_type: input.accountType,
      tax_id: input.taxId || null,
      trusted_contact: input.trustedContact || null,
      hide_phone_in_chat: input.hidePhoneInChat,
    }, { onConflict: 'profile_id' })
    .select('*')
    .single();
  if (isMissingV5Table(error)) return null;
  fail(error);
  return data as V6UserSecurityPreferences;
}

export async function getV6ProfessionalPaymentAccount(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('professional_payment_accounts')
    .select('*')
    .eq('professional_id', userId)
    .eq('provider', 'mercado_pago')
    .maybeSingle();
  if (isMissingV5Table(error)) return null;
  fail(error);
  return data as V6ProfessionalPaymentAccount | null;
}

export async function saveV6ProfessionalServices(
  userId: string,
  serviceIds: number[],
  services: V6Service[],
  rates: Record<number, number | null> = {},
) {
  const supabase = getV6Supabase();
  const { error: deleteError } = await supabase
    .from('professional_services')
    .delete()
    .eq('professional_id', userId);
  fail(deleteError);

  if (!serviceIds.length) return [];

  const rows = serviceIds.map((serviceId) => ({
    professional_id: userId,
    service_id: serviceId,
    price_from:
      rates[serviceId] ??
      services.find((service) => service.id === serviceId)?.base_price ??
      null,
  }));
  const { data, error } = await supabase
    .from('professional_services')
    .insert(rows)
    .select('*');
  fail(error);
  return (data || []) as V6ProfessionalService[];
}

export async function listV6Orders() {
  const supabase = getV6Supabase();
  const { data, error } = await supabase
    .from('orders')
    .select(safeOrderSelect)
    .order('created_at', { ascending: false })
    .limit(100);
  fail(error);

  const ownOrders = await attachVisibleOrderPins((data || []) as unknown as V6Order[]);
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return ownOrders;

  const expiredManualOrders = ownOrders.filter(
    (order) =>
      order.client_id === userId &&
      order.assignment_mode === 'manual' &&
      order.manual_response_status === 'pending' &&
      order.manual_response_deadline_at &&
      new Date(order.manual_response_deadline_at).getTime() <= Date.now(),
  );
  if (expiredManualOrders.length) {
    await Promise.allSettled(
      expiredManualOrders.map((order) =>
        supabase.rpc('refresh_manual_order_request', { p_order_id: order.id }),
      ),
    );
    const { data: refreshed, error: refreshError } = await supabase
      .from('orders')
      .select(safeOrderSelect)
      .order('created_at', { ascending: false })
      .limit(100);
    if (!refreshError) {
      return attachVisibleOrderPins((refreshed || []) as unknown as V6Order[]);
    }
  }

  const expiredImmediateMatchingOrders = ownOrders.filter(
    (order) =>
      order.client_id === userId &&
      order.mode === 'immediate' &&
      (order.assignment_mode || 'auto') === 'auto' &&
      order.professional_id == null &&
      order.status === 'open' &&
      order.matching_status === 'round_pending' &&
      order.matching_round_deadline_at &&
      new Date(order.matching_round_deadline_at).getTime() <= Date.now(),
  );
  if (expiredImmediateMatchingOrders.length) {
    await Promise.allSettled(
      expiredImmediateMatchingOrders.map((order) =>
        supabase.rpc('refresh_immediate_matching', { p_order_id: order.id }),
      ),
    );
    const { data: refreshed, error: refreshError } = await supabase
      .from('orders')
      .select(safeOrderSelect)
      .order('created_at', { ascending: false })
      .limit(100);
    if (!refreshError) {
      return attachVisibleOrderPins((refreshed || []) as unknown as V6Order[]);
    }
  }

  const expiredPriceConfirmations = ownOrders.filter(
    (order) =>
      order.status === 'pending_client_confirmation' &&
      order.price_confirmation_status === 'pending' &&
      order.price_confirmation_deadline_at &&
      new Date(order.price_confirmation_deadline_at).getTime() <= Date.now(),
  );
  if (expiredPriceConfirmations.length) {
    await Promise.allSettled(
      expiredPriceConfirmations.map((order) =>
        supabase.rpc('refresh_order_price_confirmation', { p_order_id: order.id }),
      ),
    );
    const { data: refreshed, error: refreshError } = await supabase
      .from('orders')
      .select(safeOrderSelect)
      .order('created_at', { ascending: false })
      .limit(100);
    if (!refreshError) return attachVisibleOrderPins((refreshed || []) as unknown as V6Order[]);
  }

  const { data: profileData, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle();
  if (profileError || profileData?.role !== 'professional') return ownOrders;

  const { data: opportunityRows, error: opportunityError } = await supabase
    .rpc('list_professional_opportunities');
  if (isMissingV5Table(opportunityError)) return ownOrders;
  fail(opportunityError);

  const merged = new Map<string, V6Order>();
  for (const order of ownOrders) merged.set(order.id, order);
  for (const order of (opportunityRows || []) as V6Order[]) {
    merged.set(order.id, {
      ...order,
      mode: order.mode as V6Mode,
      status: order.status as V6Order['status'],
      payment_method: order.payment_method as V6PaymentMethod | null,
      payment_status: order.payment_status as V6Order['payment_status'],
      matching_status: order.matching_status as V6Order['matching_status'],
      matching_candidate_status: order.matching_candidate_status as V6Order['matching_candidate_status'],
    } as V6Order);
  }
  return [...merged.values()].sort(
    (left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime(),
  );
}

function initialOrderStatus(mode: V6Mode) {
  if (mode === 'quote') return 'waiting_quotes';
  if (mode === 'scheduled') return 'scheduled_open';
  return 'open';
}

export async function createV6Order(input: {
  clientId: string;
  locationId?: string | null;
  requiredSpecialtyId?: number | null;
  serviceId: number;
  description: string;
  address: string;
  mode: V6Mode;
  assignmentMode?: V6AssignmentMode;
  preferredProfessionalId?: string | null;
  paymentMethod?: V6PaymentMethod | null;
  etaMinutes?: number | null;
  scheduledAt: string | null;
  estimatedDurationMinutes?: number | null;
  price: number | null;
  estimatedPrice?: number | null;
  lat: number | null;
  lng: number | null;
}) {
  const supabase = getV6Supabase();
  const estimatedPrice = input.estimatedPrice ?? input.price;
  if (input.mode === 'scheduled') {
    const { data, error } = await supabase.rpc('create_scheduled_order', { p_data: {
      service_id: input.serviceId, description: input.description, address: input.address,
      location_id: input.locationId || null, required_specialty_id: input.requiredSpecialtyId ?? null,
      scheduled_at: input.scheduledAt, estimated_duration_minutes: input.estimatedDurationMinutes,
      preferred_professional_id: input.assignmentMode === 'manual' ? input.preferredProfessionalId : null,
      payment_method: input.paymentMethod, client_lat: input.lat, client_lng: input.lng,
    } });
    fail(error);
    if (!data?.id) throw new Error('No se pudo confirmar la creación del pedido.');
    return data as V6Order;
  }
  const { data, error } = await supabase
    .from('orders')
    .insert({
      client_id: input.clientId,
      service_id: input.serviceId,
      location_id: input.locationId || null,
      required_specialty_id: input.requiredSpecialtyId ?? null,
      description: input.description,
      address: input.address,
      mode: input.mode,
      status: initialOrderStatus(input.mode),
      assignment_mode: input.assignmentMode || 'auto',
      preferred_professional_id: input.preferredProfessionalId || null,
      payment_method: input.paymentMethod || null,
      eta_minutes: input.etaMinutes || null,
      scheduled_at: input.scheduledAt,
      estimated_duration_minutes: input.estimatedDurationMinutes || null,
      estimated_price: estimatedPrice,
      price: estimatedPrice,
      client_lat: input.lat,
      client_lng: input.lng,
    })
    .select(safeOrderColumns)
    .single();
  if (!isMissingV5Table(error)) {
    fail(error);
    return data as unknown as V6Order;
  }

  const { data: legacyData, error: legacyError } = await supabase
    .from('orders')
    .insert({
      client_id: input.clientId,
      service_id: input.serviceId,
      location_id: input.locationId || null,
      required_specialty_id: input.requiredSpecialtyId ?? null,
      description: input.description,
      address: input.address,
      mode: input.mode,
      status: initialOrderStatus(input.mode),
      scheduled_at: input.scheduledAt,
      estimated_duration_minutes: input.estimatedDurationMinutes || null,
      price: estimatedPrice,
      client_lat: input.lat,
      client_lng: input.lng,
    })
    .select(safeOrderColumns)
    .single();
  fail(legacyError);
  return legacyData as unknown as V6Order;
}

export async function createV6RecurringServicePlan(input: {
  sourceOrderId: string;
  frequency: V6RecurringServicePlan['frequency'];
}) {
  const { data, error } = await getV6Supabase()
    .rpc('create_recurring_plan', { p_source_order_id: input.sourceOrderId, p_frequency: input.frequency });
  fail(error);
  if (!data?.id) throw new Error('No se pudo confirmar la creación del plan.');
  return data as V6RecurringServicePlan;
}

export async function listV6OrderProposals(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('list_order_proposals', {
    p_order_id: orderId,
  });
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6OrderProposal[];
}

export async function listV6PaymentsForOrder(orderId: string) {
  const { data, error } = await getV6Supabase()
    .from('payments')
    .select('*')
    .eq('order_id', orderId)
    .order('created_at', { ascending: false });
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6Payment[];
}

export async function sendV6OrderProposal(input: {
  orderId: string;
  professionalId: string;
  laborPrice: number;
  materialsPrice: number;
  visitPrice: number;
  manitoFee: number;
  estimatedMinutes: number;
  availabilityLabel: string;
  availableFrom?: string | null;
  observation: string;
}) {
  void input.professionalId;
  const { data, error } = await getV6Supabase().rpc('send_order_proposal', {
    p_order_id: input.orderId,
    p_labor_price: input.laborPrice,
    p_materials_price: input.materialsPrice,
    p_visit_price: input.visitPrice,
    p_manito_fee: input.manitoFee,
    p_estimated_minutes: input.estimatedMinutes,
    p_availability_label: input.availabilityLabel,
    p_observation: input.observation,
    p_available_from: input.availableFrom || null,
  });
  fail(error);
  return data as V6OrderProposal;
}

export async function acceptV6Proposal(proposalId: string) {
  const { data, error } = await getV6Supabase().rpc('accept_proposal', {
    p_proposal_id: proposalId,
  });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo confirmar el presupuesto aceptado.');
}

export async function acceptV6Order(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('accept_order', {
    p_order_id: orderId,
  });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo confirmar el trabajo aceptado.');
}

export async function rejectV6ManualOrderRequest(orderId: string, reason?: string | null) {
  const { error } = await getV6Supabase().rpc('reject_manual_order_request', {
    p_order_id: orderId,
    p_reason: reason || null,
  });
  fail(error);
}

export async function refreshV6ManualOrderRequest(orderId: string) {
  const { error } = await getV6Supabase().rpc('refresh_manual_order_request', {
    p_order_id: orderId,
  });
  fail(error);
}

export async function rejectV6MatchingCandidate(orderId: string, reason?: string | null) {
  const { error } = await getV6Supabase().rpc('reject_matching_candidate', {
    p_order_id: orderId,
    p_reason: reason || null,
  });
  fail(error);
}

export async function refreshV6ImmediateMatching(orderId: string) {
  const { error } = await getV6Supabase().rpc('refresh_immediate_matching', {
    p_order_id: orderId,
  });
  fail(error);
}

export async function retryV6ImmediateMatching(orderId: string) {
  const { error } = await getV6Supabase().rpc('retry_immediate_matching', {
    p_order_id: orderId,
  });
  fail(error);
}

export async function retryV6OrderSearch(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('retry_order_search', {
    p_order_id: orderId,
  });
  fail(error);
  return (Array.isArray(data) ? data[0] : data) as V6Order;
}

export async function editV6UncontractedOrder(input: {
  orderId: string;
  locationId?: string | null;
  requiredSpecialtyId?: number | null;
  description: string;
  address: string;
  mode: V6Mode;
  assignmentMode: V6AssignmentMode;
  preferredProfessionalId?: string | null;
  scheduledAt?: string | null;
  estimatedDurationMinutes?: number | null;
  paymentMethod?: V6PaymentMethod | null;
  lat?: number | null;
  lng?: number | null;
}) {
  const { data, error } = await getV6Supabase().rpc('edit_uncontracted_order', {
    p_order_id: input.orderId,
    p_data: {
      location_id: input.locationId || null,
      required_specialty_id: input.requiredSpecialtyId ?? null,
      description: input.description,
      address: input.address,
      mode: input.mode,
      assignment_mode: input.assignmentMode,
      preferred_professional_id: input.assignmentMode === 'manual' ? input.preferredProfessionalId || null : null,
      scheduled_at: input.mode === 'scheduled' ? input.scheduledAt || null : null,
      estimated_duration_minutes: input.estimatedDurationMinutes ?? null,
      payment_method: input.paymentMethod || null,
      client_lat: input.lat ?? null,
      client_lng: input.lng ?? null,
    },
  });
  fail(error);
  return data as V6Order;
}

export async function chooseV6ManualOrderProfessional(orderId: string, professionalId: string) {
  const { error } = await getV6Supabase().rpc('choose_manual_order_professional', {
    p_order_id: orderId,
    p_professional_id: professionalId,
  });
  fail(error);
}

export async function fallbackV6ManualOrderToAuto(orderId: string) {
  const { error } = await getV6Supabase().rpc('fallback_manual_order_to_auto', {
    p_order_id: orderId,
  });
  fail(error);
}

export async function confirmV6OrderPayment(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('confirm_order_payment', {
    p_order_id: orderId,
  });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo confirmar el pago.');
}

export async function reportV6OrderPayment(orderId: string, receiptPath?: string | null) {
  const { error } = await getV6Supabase().rpc('report_order_payment', {
    p_order_id: orderId,
    p_receipt_path: receiptPath || null,
  });
  fail(error);
}

export async function confirmV6ManualPayment(orderId: string) {
  const { error } = await getV6Supabase().rpc('confirm_manual_payment', {
    p_order_id: orderId,
  });
  fail(error);
}

export async function disputeV6ManualPayment(orderId: string, reason?: string | null) {
  const { error } = await getV6Supabase().rpc('dispute_manual_payment', {
    p_order_id: orderId,
    p_reason: reason || null,
  });
  fail(error);
}

export async function advanceV6Order(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('advance_order', {
    p_order_id: orderId,
  });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo actualizar el trabajo.');
}

export async function startV6Order(orderId: string, pin: string) {
  const { data, error } = await getV6Supabase().rpc('start_order', {
    p_order_id: orderId,
    p_pin: pin,
  });
  fail(error);
  requireSuccessfulPinAttempt(data);
}

export async function completeTrackedV6Order(orderId: string, pin: string) {
  const { data, error } = await getV6Supabase().rpc('complete_order', {
    p_order_id: orderId,
    p_pin: pin,
  });
  fail(error);
  requireSuccessfulPinAttempt(data);
}

export async function cancelV6Order(orderId: string, reason: string, note?: string | null) {
  const { data, error } = await getV6Supabase().rpc('cancel_order', {
    p_order_id: orderId,
    p_reason: reason,
    p_note: note || null,
  });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo cancelar el trabajo.');
}

export async function listV6OrderExtras(orderId: string) {
  const { data, error } = await getV6Supabase()
    .from('order_extras')
    .select('*')
    .eq('order_id', orderId)
    .order('created_at', { ascending: false });
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6OrderExtra[];
}

export async function addV6OrderExtra(input: {
  orderId: string;
  professionalId: string;
  title: string;
  amount: number;
}) {
  void input.professionalId;
  const { data, error } = await getV6Supabase().rpc('propose_order_extra', {
    p_order_id: input.orderId,
    p_title: input.title,
    p_amount: input.amount,
  });
  fail(error);
  return data as V6OrderExtra;
}

export async function listV6OrderPhotos(orderId: string) {
  const { data, error } = await getV6Supabase()
    .rpc('list_order_evidence', { p_order_id: orderId });
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6OrderPhoto[];
}

export async function addV6OrderPhoto(input: {
  orderId: string;
  uploadedBy: string;
  stage: V6OrderPhoto['stage'];
  filePath: string;
  caption?: string | null;
}) {
  const { data, error } = await getV6Supabase()
    .rpc('add_order_evidence', {
      p_order_id: input.orderId,
      p_stage: input.stage,
      p_file_path: input.filePath,
      p_file_name: input.caption || null,
      p_caption: input.caption || null,
    });
  void input.uploadedBy;
  fail(error);
  return data as V6OrderPhoto;
}

export async function getV6MediaSignedUrl(filePath: string) {
  const { data, error } = await getV6Supabase()
    .storage
    .from('manito-media')
    .createSignedUrl(filePath, 600);
  if (error) return null;
  return data.signedUrl;
}

export async function removeV6MediaFiles(filePaths: string[]) {
  if (!filePaths.length) return;
  const { error } = await getV6Supabase()
    .storage
    .from('manito-media')
    .remove(filePaths);
  fail(error);
}

export async function decideV6OrderExtra(extraId: string, status: 'approved' | 'rejected') {
  const { data, error } = await getV6Supabase().rpc('decide_order_extra', {
    p_extra_id: extraId,
    p_status: status,
  });
  fail(error);
  return data as V6OrderExtra;
}

export async function addV6Rating(input: {
  orderId: string;
  stars: number;
  comment: string;
}) {
  const { data, error } = await getV6Supabase().rpc('submit_order_rating', {
    p_order_id: input.orderId,
    p_stars: input.stars,
    p_comment: input.comment || null,
  });
  fail(error);
  return singleRpcRow(data as V6Rating | V6Rating[] | null, 'No se pudo guardar la calificacion.');
}

export async function listV6OrderRatings(orderId: string) {
  const { data, error } = await getV6Supabase()
    .from('ratings')
    .select('*')
    .eq('order_id', orderId)
    .order('created_at', { ascending: false });
  fail(error);
  return (data || []) as V6Rating[];
}

export async function addV6Complaint(input: {
  orderId: string;
  reason: NonNullable<V6Complaint['claim_type']>;
  detail: string;
}) {
  const { data, error } = await getV6Supabase().rpc('open_order_complaint', {
    p_order_id: input.orderId,
    p_reason: input.reason,
    p_detail: input.detail,
  });
  fail(error);
  return data as V6Complaint;
}

export async function listV6Complaints(orderId: string) {
  const { data, error } = await getV6Supabase()
    .from('complaints')
    .select('*')
    .eq('order_id', orderId)
    .order('created_at', { ascending: false });
  fail(error);
  return (data || []) as V6Complaint[];
}

export async function listV6Workrooms() {
  const { data, error } = await getV6Supabase().rpc('list_my_workrooms');
  fail(error);
  return (data || []) as V6Workroom[];
}

export async function getV6WorkroomOrder(workroomId: string) {
  const { data, error } = await getV6Supabase().rpc('get_workroom_order', { p_workroom_id: workroomId });
  fail(error);
  return data as V6Order;
}

export async function listV6WorkroomTimeline(
  workroomId: string,
  before: string | null = null,
  limit = 30,
) {
  const { data, error } = await getV6Supabase().rpc('list_workroom_timeline', {
    p_workroom_id: workroomId,
    p_before: before,
    p_limit: limit,
  });
  fail(error);
  return (data || { items: [], has_more: false }) as V6WorkroomTimelinePage;
}

export async function markV6WorkroomRead(workroomId: string) {
  const { data, error } = await getV6Supabase().rpc('mark_workroom_read', { p_workroom_id: workroomId });
  fail(error);
  return data as string;
}

function notificationPage(value: unknown): V6NotificationPage {
  const page = (value || {}) as {
    items?: V6Notification[];
    total?: number;
    unread_count?: number;
  };
  return {
    items: Array.isArray(page.items) ? page.items : [],
    total: Number(page.total || 0),
    unreadCount: Number(page.unread_count || 0),
  };
}

export async function confirmV6OrderPrice(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('confirm_order_price', { p_order_id: orderId });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo confirmar el precio.');
}

export async function rejectV6OrderPrice(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('reject_order_price', { p_order_id: orderId });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo rechazar el precio.');
}

export async function refreshV6OrderPriceConfirmation(orderId: string) {
  const { data, error } = await getV6Supabase().rpc('refresh_order_price_confirmation', { p_order_id: orderId });
  fail(error);
  return singleRpcRow(data as V6Order | V6Order[] | null, 'No se pudo actualizar la confirmación.');
}

export async function listV6Notifications(limit = 8) {
  const { data, error } = await getV6Supabase().rpc('list_notifications', {
    p_view: 'center',
    p_limit: limit,
    p_offset: 0,
  });
  if (isMissingV5Table(error)) return { items: [], total: 0, unreadCount: 0 };
  fail(error);
  return notificationPage(data);
}

export async function listV6NotificationHistory(offset = 0, limit = 20) {
  const { data, error } = await getV6Supabase().rpc('list_notifications', {
    p_view: 'history',
    p_limit: limit,
    p_offset: offset,
  });
  if (isMissingV5Table(error)) return { items: [], total: 0, unreadCount: 0 };
  fail(error);
  return notificationPage(data);
}

export async function markV6NotificationRead(notificationId: string) {
  const { data, error } = await getV6Supabase().rpc('mark_notification_read', {
    p_notification_id: notificationId,
  });
  fail(error);
  return data as string;
}

export async function markV6NotificationsRead() {
  const { data, error } = await getV6Supabase().rpc('mark_all_notifications_read');
  fail(error);
  return Number(data || 0);
}

export async function archiveV6Notification(notificationId: string) {
  const { data, error } = await getV6Supabase().rpc('archive_notification', {
    p_notification_id: notificationId,
  });
  fail(error);
  return data as string;
}

export async function getV6NotificationDestination(notificationId: string) {
  const { data, error } = await getV6Supabase().rpc('get_notification_destination', {
    p_notification_id: notificationId,
  });
  fail(error);
  const row = Array.isArray(data) ? data[0] : data;
  return row as {
    notification_id: string;
    action_key: string | null;
    entity_type: string | null;
    entity_id: string | null;
    order_id: string | null;
  } | null;
}

export async function sendV6WorkroomMessage(input: {
  workroomId: string;
  body: string;
  kind?: V6Message['kind'];
  filePath?: string | null;
  fileName?: string | null;
  clientNonce: string;
}) {
  const { data, error } = await getV6Supabase().rpc('send_workroom_message', {
    p_workroom_id: input.workroomId,
    p_body: input.body,
    p_kind: input.kind || 'text',
    p_file_path: input.filePath || null,
    p_file_name: input.fileName || null,
    p_client_nonce: input.clientNonce,
  });
  fail(error);
  return data as V6Message;
}

export async function uploadV6WorkroomImage(input: { workroomId: string; ownerId: string; file: File }) {
  const extension = input.file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const path = `${input.workroomId}/${input.ownerId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await getV6Supabase().storage.from('manito-workroom').upload(path, input.file, {
    upsert: false,
    contentType: input.file.type,
  });
  fail(error);
  return path;
}

export async function getV6WorkroomImageSignedUrl(filePath: string) {
  const { data, error } = await getV6Supabase().storage.from('manito-workroom').createSignedUrl(filePath, 600);
  if (error) return null;
  return data.signedUrl;
}

export async function removeV6WorkroomImage(filePath: string) {
  const { error } = await getV6Supabase().storage.from('manito-workroom').remove([filePath]);
  fail(error);
}

export async function getV6ProfessionalProfile(userId: string) {
  const supabase = getV6Supabase();
  const [{ data, error }, trustResult] = await Promise.all([
    supabase
    .from('professional_profiles')
    .select('*')
    .eq('professional_id', userId)
    .maybeSingle(),
    supabase.rpc('get_professional_trust_signals', { p_professional_id: userId }),
  ]);
  if (isMissingV5Table(error)) return null;
  fail(error);
  if (trustResult.error && !isMissingV5Table(trustResult.error)) fail(trustResult.error);
  return data ? { ...(data as V6ProfessionalProfile), ...((trustResult.data || {}) as Partial<V6ProfessionalProfile>) } : null;
}

export async function getV6ProfessionalPayoutDetails(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('professional_payout_details')
    .select('*')
    .eq('professional_id', userId)
    .maybeSingle();
  if (isMissingV5Table(error)) return null;
  fail(error);
  return data as V6ProfessionalPayoutDetails | null;
}

export async function upsertV6ProfessionalPayoutDetails(input: {
  professionalId: string;
  payoutAlias?: string | null;
  payoutCbu?: string | null;
  walletPaymentLink?: string | null;
}) {
  const { data, error } = await getV6Supabase()
    .from('professional_payout_details')
    .upsert({
      professional_id: input.professionalId,
      payout_alias: input.payoutAlias || null,
      payout_cbu: input.payoutCbu || null,
      wallet_payment_link: input.walletPaymentLink || null,
    })
    .select('*')
    .single();
  if (isMissingV5Table(error)) return null;
  fail(error);
  return data as V6ProfessionalPayoutDetails;
}

export async function upsertV6ProfessionalProfile(input: {
  professionalId: string;
  headline: string;
  bio: string;
  yearsExperience: number;
  publicSlug?: string | null;
  responseMinutes?: number | null;
  insuranceLabel?: string | null;
  workCity?: string | null;
  serviceRadiusKm?: number | null;
  workDays?: string[];
  workStartsAt?: string | null;
  workEndsAt?: string | null;
}) {
  const { data, error } = await getV6Supabase()
    .from('professional_profiles')
    .upsert({
      professional_id: input.professionalId,
      headline: input.headline,
      bio: input.bio,
      years_experience: input.yearsExperience,
      public_slug: input.publicSlug || null,
      response_minutes: input.responseMinutes || null,
      insurance_label: input.insuranceLabel || null,
      work_city: input.workCity || null,
      service_radius_km: input.serviceRadiusKm || 8,
      work_days: input.workDays?.length ? input.workDays : ['Lun', 'Mar', 'Mie', 'Jue', 'Vie'],
      work_starts_at: input.workStartsAt || '08:00',
      work_ends_at: input.workEndsAt || '18:00',
    })
    .select('*')
    .single();
  fail(error);
  return data as V6ProfessionalProfile;
}

export async function getV6ProfessionalOnboarding(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('professional_onboarding')
    .select('*')
    .eq('professional_id', userId)
    .maybeSingle();
  if (isMissingV5Table(error)) return null;
  fail(error);
  return data as V6ProfessionalOnboarding | null;
}

export async function upsertV6ProfessionalOnboarding(input: {
  professionalId: string;
  status: V6ProfessionalOnboarding['status'];
  currentStep: number;
  notes?: string | null;
}) {
  const { data, error } = await getV6Supabase()
    .from('professional_onboarding')
    .upsert({
      professional_id: input.professionalId,
      status: input.status,
      current_step: input.currentStep,
      notes: input.notes || null,
      submitted_at: input.status === 'submitted' ? new Date().toISOString() : null,
    })
    .select('*')
    .single();
  fail(error);
  return data as V6ProfessionalOnboarding;
}

export async function listV6ProfessionalDocuments(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('professional_documents')
    .select('*')
    .eq('professional_id', userId)
    .order('created_at');
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6ProfessionalDocument[];
}

export async function upsertV6ProfessionalDocument(input: {
  id?: string;
  professionalId: string;
  kind: string;
  label: string;
  status: V6ProfessionalDocument['status'];
  filePath?: string | null;
  observation?: string | null;
}) {
  const { data, error } = await getV6Supabase()
    .from('professional_documents')
    .upsert({
      id: input.id,
      professional_id: input.professionalId,
      kind: input.kind,
      label: input.label,
      status: input.status,
      file_path: input.filePath || null,
      observation: input.observation || null,
    })
    .select('*')
    .single();
  fail(error);
  return data as V6ProfessionalDocument;
}

export async function uploadV6MediaFile(input: {
  ownerId: string;
  area: 'documents' | 'portfolio' | 'orders';
  file: File;
}) {
  const fileName = safeStorageFileName(input.file.name);
  const path = `${input.ownerId}/${input.area}/${Date.now()}-${fileName}`;
  const { data, error } = await getV6Supabase()
    .storage
    .from('manito-media')
    .upload(path, input.file, {
      cacheControl: '3600',
      contentType: input.file.type || undefined,
      upsert: false,
    });
  fail(error);
  if (!data?.path) throw new Error('No se pudo guardar el archivo.');
  return data.path;
}

export async function uploadV6OrderEvidenceFile(input: {
  orderId: string;
  ownerId: string;
  file: File;
}) {
  const fileName = safeStorageFileName(input.file.name);
  const path = `orders/${input.orderId}/evidence/${input.ownerId}/${uniqueStoragePart()}-${fileName}`;
  const { data, error } = await getV6Supabase()
    .storage
    .from('manito-media')
    .upload(path, input.file, {
      cacheControl: '3600',
      contentType: input.file.type || undefined,
      upsert: false,
    });
  fail(error);
  if (!data?.path) throw new Error('No se pudo guardar el archivo.');
  return data.path;
}

export async function listV6Portfolio(userId: string) {
  const { data, error } = await getV6Supabase()
    .from('professional_portfolio')
    .select('*')
    .eq('professional_id', userId)
    .order('created_at', { ascending: false });
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6PortfolioItem[];
}

export async function addV6PortfolioItem(input: {
  professionalId: string;
  title: string;
  description: string;
  beforePath?: string | null;
  afterPath?: string | null;
  serviceId?: number | null;
}) {
  const { data, error } = await getV6Supabase()
    .from('professional_portfolio')
    .insert({
      professional_id: input.professionalId,
      title: input.title,
      description: input.description || null,
      before_path: input.beforePath || null,
      after_path: input.afterPath || null,
      service_id: input.serviceId || null,
    })
    .select('*')
    .single();
  fail(error);
  return data as V6PortfolioItem;
}

export async function listV6AdminSettings() {
  const { data, error } = await getV6Supabase()
    .from('admin_settings')
    .select('*')
    .order('key');
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6AdminSetting[];
}

export async function listV6AdminProfessionalReviews() {
  const { data, error } = await getV6Supabase().rpc('list_admin_professional_reviews');
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6AdminProfessionalReview[];
}

export async function listV6AdminProfessionalReviewQueue(input: {
  scope: 'active' | 'resolved';
  queueState?: 'all' | 'ready' | 'incomplete' | 'correction' | 'approved' | 'rejected';
  serviceId?: number | null;
  search?: string;
  sort?: 'oldest' | 'newest' | 'complete';
  limit?: number;
  offset?: number;
}) {
  const { data, error } = await getV6Supabase().rpc('list_admin_professional_review_queue', {
    p_scope: input.scope,
    p_queue_state: input.queueState || 'all',
    p_service_id: input.serviceId ?? null,
    p_search: input.search?.trim() || null,
    p_sort: input.sort || 'oldest',
    p_limit: input.limit || 20,
    p_offset: input.offset || 0,
  });
  fail(error);
  return (data || []) as V6AdminProfessionalReviewSummary[];
}

export async function getV6AdminProfessionalReview(professionalId: string) {
  const { data, error } = await getV6Supabase().rpc('get_admin_professional_review', {
    p_professional_id: professionalId,
  });
  fail(error);
  return data as V6AdminProfessionalReview;
}

export async function reviewV6ProfessionalOnboarding(input: {
  professionalId: string;
  status: V6AdminReviewStatus;
  notes?: string | null;
  verified?: boolean | null;
  manitoPro?: boolean | null;
}) {
  const { data, error } = await getV6Supabase().rpc('review_professional_onboarding', {
    p_professional_id: input.professionalId,
    p_status: input.status,
    p_notes: input.notes || null,
    p_verified: input.verified ?? null,
    p_manito_pro: input.manitoPro ?? null,
  });
  fail(error);
  return data as V6ProfessionalOnboarding;
}

export async function reviewV6ProfessionalDocument(input: {
  documentId: string;
  status: V6ProfessionalDocument['status'];
  observation?: string | null;
}) {
  const { data, error } = await getV6Supabase().rpc('review_professional_document', {
    p_document_id: input.documentId,
    p_status: input.status,
    p_observation: input.observation || null,
  });
  fail(error);
  return data as V6ProfessionalDocument;
}

export async function listV6AdminComplaintReviews() {
  const { data, error } = await getV6Supabase().rpc('list_admin_complaint_reviews');
  if (isMissingV5Table(error)) return [];
  fail(error);
  return (data || []) as V6AdminComplaintReview[];
}

export async function reviewV6OrderComplaint(input: {
  complaintId: string;
  status: V6Complaint['status'];
  resolutionNote?: string | null;
  resolutionType?: V6Complaint['resolution_type'];
  resolutionAmount?: number | null;
}) {
  const { data, error } = await getV6Supabase().rpc('review_order_complaint', {
    p_complaint_id: input.complaintId,
    p_status: input.status,
    p_resolution_note: input.resolutionNote || null,
    p_resolution_type: input.resolutionType || null,
    p_resolution_amount: input.resolutionAmount ?? null,
  });
  fail(error);
  return data as V6Complaint;
}

export function subscribeV6Orders(onChange: () => void) {
  const channel = getV6Supabase()
    .channel('manito-v6-orders')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'orders' },
      onChange,
    )
    .on('system', {}, (payload) => {
      if (payload.extension === 'postgres_changes' && payload.status === 'ok') onChange();
    })
    .subscribe();
  return channel;
}

export function subscribeV6Workroom(
  workroomId: string,
  onChange: () => void,
) {
  const channel = getV6Supabase()
    .channel(`manito-v6-workroom-${workroomId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'messages',
        filter: `workroom_id=eq.${workroomId}`,
      },
      onChange,
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'workrooms', filter: `id=eq.${workroomId}` },
      onChange,
    )
    .subscribe();
  return channel;
}

export function subscribeV6WorkroomList(onChange: () => void) {
  return getV6Supabase()
    .channel('manito-v6-workroom-list')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'workrooms' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'workroom_reads' }, onChange)
    .subscribe();
}

export function removeV6Channel(channel: RealtimeChannel | null) {
  if (channel) {
    void getV6Supabase().removeChannel(channel);
  }
}
