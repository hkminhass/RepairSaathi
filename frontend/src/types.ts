export type JobStatus = 'New' | 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled';
export type PaymentStatus = 'Unpaid' | 'Partially Paid' | 'Paid';
export type VoiceLanguage = 'hinglish' | 'hi-IN' | 'mr-IN' | 'en-IN';
export type ResponseLanguage = 'hinglish' | 'hi' | 'mr' | 'en';

export interface Customer {
  id: number;
  name: string;
  phone: string;
  address: string;
  notes: string;
  created_at: string;
  updated_at: string;
  job_count: number;
  active_job_count: number;
  total_billed: number;
  total_paid: number;
  outstanding_balance: number;
  payment_status: PaymentStatus;
  last_job_at: string | null;
}

export interface Job {
  id: number;
  customer_id: number;
  customer_name: string;
  customer_phone: string;
  service_type: string;
  description: string;
  appointment_at: string | null;
  estimated_cost: number;
  final_cost: number | null;
  status: JobStatus;
  notes: string;
  created_at: string;
  updated_at: string;
  total_cost: number;
  paid_amount: number;
  balance: number;
  payment_status: PaymentStatus;
}

export interface Payment {
  id: number;
  job_id: number | null;
  customer_id: number;
  customer_name: string;
  service_type?: string | null;
  amount: number;
  method: string;
  idempotency_key: string | null;
  notes: string;
  paid_at: string;
  created_at: string;
}

export interface ActivityLog {
  id: number;
  type: string;
  entity_type: string | null;
  entity_id: number | null;
  summary: string;
  voice_transcript: string | null;
  created_at: string;
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  owner_name: string;
  business_type: string;
  phone: string;
  preferred_language: VoiceLanguage;
  response_language: ResponseLanguage;
  currency: string;
  voice_tts_enabled: boolean;
  voice_auto_confirm: boolean;
  updated_at: string;
}

export interface DashboardData {
  stats: {
    todaysJobsCount: number;
    upcomingAppointmentsCount: number;
    tomorrowsPendingCount: number;
    activeJobsCount: number;
    completedJobsCount: number;
    totalCustomersCount: number;
    pendingCustomersCount: number;
    totalPendingPayments: number;
    totalPaymentsReceived: number;
    paymentsThisMonth: number;
  };
  todaysJobs: Job[];
  upcomingAppointments: Job[];
  pendingCustomers: Customer[];
  recentActivity: ActivityLog[];
}

export type VoiceIntent =
  | 'CREATE_CUSTOMER'
  | 'CREATE_JOB'
  | 'UPDATE_JOB_STATUS'
  | 'UPDATE_JOB_APPOINTMENT'
  | 'RECORD_PAYMENT'
  | 'CHECK_PENDING_PAYMENTS'
  | 'LIST_TODAYS_JOBS'
  | 'LIST_UPCOMING_JOBS'
  | 'GET_CUSTOMER_HISTORY'
  | 'GET_DASHBOARD_SUMMARY'
  | 'UNKNOWN';

export interface ParsedVoiceCommand {
  intent: VoiceIntent;
  confidence: number;
  source: 'deterministic' | 'openai' | 'gemini';
  transcript: string;
  normalizedTranscript: string;
  requiresConfirmation: boolean;
  needsClarification: boolean;
  missingFields: string[];
  clarificationQuestion?: string;
  ambiguousCustomers?: Array<{ id: number; name: string; phone: string }>;
  extracted: {
    customerId?: number;
    customerName?: string;
    phone?: string;
    address?: string;
    service?: string;
    appointmentAt?: string | null;
    appointmentDisplay?: string | null;
    estimatedCost?: number;
    paymentAmount?: number;
    paymentMethod?: string;
    jobStatus?: JobStatus;
    jobId?: number;
    timeframe?: 'today' | 'tomorrow' | 'upcoming' | 'week' | 'month' | 'all';
    querySubject?: 'payments' | 'jobs' | 'revenue' | 'history' | 'summary';
  };
  assistantReply: string;
  queryResult?: {
    answer: string;
    data: unknown;
  };
  jobDraft?: JobVoiceDraft | null;
  draftCleared?: boolean;
}

export interface JobVoiceDraft {
  draftId: string;
  intent: 'CREATE_JOB';
  transcripts: string[];
  sourceTranscript: string;
  extracted: ParsedVoiceCommand['extracted'];
  missingFields: string[];
  updatedAt: string;
}
