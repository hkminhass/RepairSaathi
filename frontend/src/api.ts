import type {
  BusinessSettings,
  Customer,
  DashboardData,
  Job,
  JobStatus,
  JobVoiceDraft,
  ParsedVoiceCommand,
  VoiceConversation,
  VoiceQuickAction,
  VoiceUpdateDraft,
  Payment,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getDashboard: () => request<DashboardData>('/dashboard'),

  // Customers
  getCustomers: (search?: string) =>
    request<Customer[]>(`/customers${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  getCustomerDetail: (id: number) =>
    request<{ customer: Customer; jobs: Job[]; payments: Payment[] }>(`/customers/${id}`),
  createCustomer: (payload: { name: string; phone?: string; address?: string; notes?: string }) =>
    request<Customer>('/customers', { method: 'POST', body: JSON.stringify(payload) }),
  updateCustomer: (id: number, payload: Partial<{ name: string; phone: string; address: string; notes: string }>) =>
    request<Customer>(`/customers/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteCustomer: (id: number) => request<{ deleted: boolean }>(`/customers/${id}`, { method: 'DELETE' }),

  // Jobs
  getJobs: (params?: { status?: string; search?: string; customerId?: number; dateFilter?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'All') qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    if (params?.customerId) qs.set('customerId', String(params.customerId));
    if (params?.dateFilter) qs.set('dateFilter', params.dateFilter);
    const str = qs.toString();
    return request<Job[]>(`/jobs${str ? `?${str}` : ''}`);
  },
  createJob: (payload: {
    customer_id: number;
    service_type: string;
    description?: string;
    appointment_at?: string | null;
    estimated_cost?: number;
    final_cost?: number | null;
    status?: JobStatus;
    notes?: string;
  }) => request<Job>('/jobs', { method: 'POST', body: JSON.stringify(payload) }),
  updateJob: (
    id: number,
    payload: Partial<{
      customer_id: number;
      service_type: string;
      description: string;
      appointment_at: string | null;
      estimated_cost: number;
      final_cost: number | null;
      status: JobStatus;
      notes: string;
    }>
  ) => request<Job>(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteJob: (id: number) => request<{ deleted: boolean }>(`/jobs/${id}`, { method: 'DELETE' }),

  // Payments
  getPayments: (params?: { customerId?: number; jobId?: number }) => {
    const qs = new URLSearchParams();
    if (params?.customerId) qs.set('customerId', String(params.customerId));
    if (params?.jobId) qs.set('jobId', String(params.jobId));
    const str = qs.toString();
    return request<Payment[]>(`/payments${str ? `?${str}` : ''}`);
  },
  recordPayment: (payload: {
    customer_id: number;
    job_id?: number | null;
    amount: number;
    method?: string;
    idempotency_key: string;
    notes?: string;
  }) =>
    request<{ payment: Payment; duplicate: boolean; customer: Customer; job: Job | null }>('/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Settings & Demo
  getSettings: () => request<BusinessSettings>('/settings'),
  updateSettings: (payload: Partial<BusinessSettings>) =>
    request<BusinessSettings>('/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  resetDemo: () => request<{ ok: boolean; dashboard: DashboardData }>('/demo/reset', { method: 'POST' }),

  // Voice
  interpretVoice: (
    transcript: string,
    options?: {
      jobDraft?: JobVoiceDraft | null;
      conversation?: VoiceConversation | null;
      quickAction?: VoiceQuickAction;
      conversationSelection?: { jobId?: number; customerId?: number };
      confirmationRevision?: {
        intent: ParsedVoiceCommand['intent'];
        extracted: ParsedVoiceCommand['extracted'];
        updateDraft?: ParsedVoiceCommand['updateDraft'];
      } | null;
    },
  ) =>
    request<ParsedVoiceCommand>('/voice/interpret', {
      method: 'POST',
      body: JSON.stringify({
        transcript,
        jobDraft: options?.jobDraft ?? undefined,
        conversation: options?.conversation ?? undefined,
        quickAction: options?.quickAction,
        conversationSelection: options?.conversationSelection,
        confirmationRevision: options?.confirmationRevision ?? undefined,
      }),
    }),
  confirmVoice: (payload: {
    intent:
      | 'CREATE_CUSTOMER'
      | 'CREATE_JOB'
      | 'UPDATE_JOB_STATUS'
      | 'UPDATE_JOB_APPOINTMENT'
      | 'UPDATE_JOB_FIELD'
      | 'UPDATE_CUSTOMER'
      | 'RECORD_PAYMENT';
    transcript: string;
    idempotency_key?: string;
    extracted: ParsedVoiceCommand['extracted'];
    updateDraft?: VoiceUpdateDraft;
  }) =>
    request<{ ok: boolean; message: string; duplicate?: boolean; customer?: Customer; job?: Job; payment?: Payment }>(
      '/voice/confirm',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  cancelUpdateDraft: (updateDraft: VoiceUpdateDraft) =>
    request<{ ok: boolean; message: string }>('/voice/update-draft/cancel', {
      method: 'POST',
      body: JSON.stringify({ updateDraft }),
    }),
};
