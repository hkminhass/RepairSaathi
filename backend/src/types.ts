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
}

export interface CustomerWithStats extends Customer {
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
  customer_name?: string;
  customer_phone?: string;
  service_type: string;
  description: string;
  appointment_at: string | null;
  estimated_cost: number;
  final_cost: number | null;
  status: JobStatus;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface JobWithPayment extends Job {
  total_cost: number;
  paid_amount: number;
  balance: number;
  payment_status: PaymentStatus;
}

export interface Payment {
  id: number;
  job_id: number | null;
  customer_id: number;
  customer_name?: string;
  service_type?: string;
  amount: number;
  method: string;
  idempotency_key: string | null;
  notes: string;
  paid_at: string;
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

export interface ActivityLog {
  id: number;
  type: string;
  entity_type: string | null;
  entity_id: number | null;
  summary: string;
  voice_transcript: string | null;
  created_at: string;
}

export type UpdateField = 'appointment' | 'estimate' | 'service' | 'status' | 'customer';

export type VoiceIntent =
  | 'CREATE_CUSTOMER'
  | 'UPDATE_CUSTOMER'
  | 'CREATE_JOB'
  | 'UPDATE_JOB_STATUS'
  | 'UPDATE_JOB_APPOINTMENT'
  | 'UPDATE_JOB_FIELD'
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
    /** Which field the utterance is trying to change. Confirm ignores this. */
    updateField?: UpdateField;
    timeframe?: 'today' | 'tomorrow' | 'upcoming' | 'week' | 'month' | 'all';
    querySubject?: 'payments' | 'jobs' | 'revenue' | 'history' | 'summary';
  };
  assistantReply: string;
  queryResult?: {
    answer: string;
    data: unknown;
  };
  jobDraft?: JobVoiceDraftPayload | null;
  draftCleared?: boolean;
  actionCancelled?: boolean;
  /** User spoke an explicit save/confirm during CREATE_JOB review. */
  jobReviewConfirm?: boolean;
  /** Signed proposal. Interpret does not write it; confirm checks it before saving. */
  updateDraft?: VoiceUpdateDraftPayload;
  /** Client-held quick-action context. Interpret checks it and does not store it. */
  conversation?: VoiceConversationPayload | null;
  conversationChoices?: VoiceConversationChoices | null;
}

export interface VoiceConversationChoices {
  kind: 'today_jobs' | 'open_jobs' | 'outstanding_customers';
  jobs?: Array<{
    jobId: number;
    customerId: number;
    customerName: string;
    serviceType: string;
    appointmentDisplay: string | null;
    status: string;
  }>;
  customers?: Array<{
    customerId: number;
    name: string;
    outstandingBalance: number;
  }>;
}

export interface VoiceConversationPayload {
  conversationId: string;
  activeAction: 'CREATE_JOB' | 'MARK_JOB_COMPLETE' | 'RECORD_PAYMENT' | 'CHECK_BALANCE' | 'LIST_PENDING_PAYMENTS';
  pendingQuestion: 'CUSTOMER_NAME' | 'SERVICE' | 'JOB' | 'AMOUNT' | 'APPOINTMENT' | 'PICK_LIST' | null;
  listScope?: 'today_jobs' | 'open_jobs' | 'outstanding_customers' | null;
  allowedJobIds?: number[];
  allowedCustomerIds?: number[];
  collectedSlots: {
    customerName?: string;
    customerId?: number;
    service?: string;
    jobId?: number;
    amount?: number;
    estimatedCost?: number;
    appointmentPhrase?: string;
  };
  missingSlots: string[];
  activeCustomerId?: number | null;
  activeJobId?: number | null;
  activeDraftId?: string | null;
  conversationStatus: 'AWAITING_INPUT' | 'READY' | 'CANCELLED' | 'EXPIRED' | 'ANSWERED';
  createdAt: string;
  expiresAt: string;
  signature: string;
}

export interface VoiceUpdateDraftPayload {
  draftId: string;
  action: 'UPDATE_JOB_FIELD' | 'UPDATE_JOB_APPOINTMENT' | 'UPDATE_CUSTOMER_FIELD';
  jobId: number;
  customerId: number;
  field: 'estimate' | 'service' | 'phone' | 'appointment' | 'status';
  existingValue: string;
  proposedValue: string;
  recordUpdatedAt: string;
  expiresAt: string;
  signature: string;
  displayExisting: string;
  displayProposed: string;
}

export interface JobVoiceDraftPayload {
  draftId: string;
  intent: 'CREATE_JOB';
  transcripts: string[];
  sourceTranscript: string;
  extracted: ParsedVoiceCommand['extracted'];
  missingFields: string[];
  updatedAt: string;
}
