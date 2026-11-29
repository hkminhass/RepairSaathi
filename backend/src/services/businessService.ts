import { getDb, resetAndSeedSampleData } from '../db/database.js';
import type {
  ActivityLog,
  BusinessSettings,
  Customer,
  CustomerWithStats,
  JobStatus,
  JobWithPayment,
  Payment,
  PaymentStatus,
} from '../types.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function nowIstIso(): string {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  return ist.toISOString().replace('Z', '+05:30');
}

export function getIstDateStr(dayOffset = 0): string {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  ist.setUTCDate(ist.getUTCDate() + dayOffset);
  return ist.toISOString().slice(0, 10);
}

export function getIstMonthPrefix(): string {
  return getIstDateStr(0).slice(0, 7);
}

export function extractIstDatePart(isoLike: string | null | undefined): string | null {
  if (!isoLike) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(isoLike) && isoLike.includes('+05:30')) {
    return isoLike.slice(0, 10);
  }
  const parsed = new Date(isoLike);
  if (Number.isNaN(parsed.getTime())) return null;
  const ist = new Date(parsed.getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

function computePaymentStatus(totalCost: number, paidAmount: number): PaymentStatus {
  if (totalCost <= 0) {
    return paidAmount > 0 ? 'Paid' : 'Unpaid';
  }
  if (paidAmount <= 0) return 'Unpaid';
  if (paidAmount + 0.01 < totalCost) return 'Partially Paid';
  return 'Paid';
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function logActivity(
  type: string,
  summary: string,
  entityType: string | null = null,
  entityId: number | null = null,
  voiceTranscript: string | null = null
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO activity_logs (type, entity_type, entity_id, summary, voice_transcript, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(type, entityType, entityId, summary, voiceTranscript, nowIstIso());
}

export function listCustomers(search?: string): CustomerWithStats[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      c.*,
      COALESCE((SELECT COUNT(*) FROM jobs j WHERE j.customer_id = c.id), 0) AS job_count,
      COALESCE((SELECT COUNT(*) FROM jobs j WHERE j.customer_id = c.id AND j.status IN ('New', 'Scheduled', 'In Progress')), 0) AS active_job_count,
      COALESCE((SELECT SUM(COALESCE(j.final_cost, j.estimated_cost)) FROM jobs j WHERE j.customer_id = c.id AND j.status != 'Cancelled'), 0) AS total_billed,
      COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id), 0) AS total_paid,
      (SELECT MAX(COALESCE(j.appointment_at, j.created_at)) FROM jobs j WHERE j.customer_id = c.id) AS last_job_at
    FROM customers c
    ORDER BY c.updated_at DESC, c.id DESC
  `).all() as unknown as Array<Customer & {
    job_count: number;
    active_job_count: number;
    total_billed: number;
    total_paid: number;
    last_job_at: string | null;
  }>;

  const normalizedSearch = search?.trim().toLowerCase();

  return rows
    .filter((r) => {
      if (!normalizedSearch) return true;
      return (
        r.name.toLowerCase().includes(normalizedSearch) ||
        r.phone.toLowerCase().includes(normalizedSearch) ||
        r.address.toLowerCase().includes(normalizedSearch) ||
        r.notes.toLowerCase().includes(normalizedSearch)
      );
    })
    .map((r) => {
      const totalBilled = Number(r.total_billed) || 0;
      const totalPaid = Number(r.total_paid) || 0;
      const outstanding = Math.max(0, totalBilled - totalPaid);
      return {
        ...r,
        total_billed: totalBilled,
        total_paid: totalPaid,
        outstanding_balance: outstanding,
        payment_status: computePaymentStatus(totalBilled, totalPaid),
      };
    });
}

export function findCustomersByName(name: string): CustomerWithStats[] {
  const clean = name.trim().toLowerCase();
  if (!clean) return [];
  const all = listCustomers();
  const exact = all.filter((c) => c.name.toLowerCase() === clean);
  if (exact.length > 0) return exact;

  const firstWord = clean.split(/\s+/)[0];
  const startsWith = all.filter((c) => c.name.toLowerCase().startsWith(clean) || c.name.toLowerCase().split(/\s+/)[0] === firstWord);
  if (startsWith.length > 0) return startsWith;

  return all.filter((c) => c.name.toLowerCase().includes(clean));
}

/** Voice/command matching: exact full name or exact first token only (no substring fuzzy match). */
export function findCustomersByNameForVoice(name: string): CustomerWithStats[] {
  const clean = name.trim().toLowerCase();
  if (!clean) return [];
  const all = listCustomers();
  const exact = all.filter((c) => c.name.toLowerCase() === clean);
  if (exact.length > 0) return exact;

  const spokenTokens = clean.split(/\s+/).filter(Boolean);
  if (spokenTokens.length >= 2) {
    const prefixHits = all.filter((c) => {
      const parts = c.name.toLowerCase().split(/\s+/);
      return spokenTokens.every((tok, i) => parts[i] === tok);
    });
    if (prefixHits.length > 0) return prefixHits;
  }

  return all.filter((c) => c.name.toLowerCase().split(/\s+/)[0] === clean);
}

export function getCustomerById(id: number): CustomerWithStats | null {
  const all = listCustomers();
  return all.find((c) => c.id === id) || null;
}

export function getCustomerDetail(id: number): {
  customer: CustomerWithStats;
  jobs: JobWithPayment[];
  payments: Payment[];
} | null {
  const customer = getCustomerById(id);
  if (!customer) return null;
  const jobs = listJobs({ customerId: id });
  const payments = listPayments({ customerId: id });
  return { customer, jobs, payments };
}

export function createCustomer(input: {
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  voiceTranscript?: string | null;
}): CustomerWithStats {
  const db = getDb();
  const now = nowIstIso();
  const res = db.prepare(`
    INSERT INTO customers (name, phone, address, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    input.name.trim(),
    (input.phone || '').trim(),
    (input.address || '').trim(),
    (input.notes || '').trim(),
    now,
    now
  );

  const id = Number(res.lastInsertRowid);
  logActivity('customer_created', `Added customer ${input.name.trim()}`, 'customer', id, input.voiceTranscript || null);
  return getCustomerById(id)!;
}

export function updateCustomer(
  id: number,
  input: Partial<{ name: string; phone: string; address: string; notes: string }>
): CustomerWithStats | null {
  const db = getDb();
  const existing = getCustomerById(id);
  if (!existing) return null;

  const now = nowIstIso();
  db.prepare(`
    UPDATE customers
    SET name = ?, phone = ?, address = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    input.name !== undefined ? input.name.trim() : existing.name,
    input.phone !== undefined ? input.phone.trim() : existing.phone,
    input.address !== undefined ? input.address.trim() : existing.address,
    input.notes !== undefined ? input.notes.trim() : existing.notes,
    now,
    id
  );

  logActivity('customer_updated', `Updated details for ${input.name?.trim() || existing.name}`, 'customer', id);
  return getCustomerById(id);
}

export function deleteCustomer(id: number): boolean {
  const db = getDb();
  const existing = getCustomerById(id);
  if (!existing) return false;
  db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  logActivity('customer_deleted', `Removed customer ${existing.name}`, 'customer', id);
  return true;
}

export function listJobs(filters?: {
  status?: string;
  customerId?: number;
  search?: string;
  dateFilter?: 'today' | 'tomorrow' | 'upcoming';
}): JobWithPayment[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      j.*,
      c.name AS customer_name,
      c.phone AS customer_phone,
      COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.job_id = j.id), 0) AS paid_amount
    FROM jobs j
    JOIN customers c ON c.id = j.customer_id
    ORDER BY
      CASE j.status
        WHEN 'In Progress' THEN 1
        WHEN 'Scheduled' THEN 2
        WHEN 'New' THEN 3
        WHEN 'Completed' THEN 4
        ELSE 5
      END,
      COALESCE(j.appointment_at, j.created_at) ASC,
      j.id DESC
  `).all() as Array<{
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
    paid_amount: number;
  }>;

  const today = getIstDateStr(0);
  const tomorrow = getIstDateStr(1);
  const q = filters?.search?.trim().toLowerCase();

  return rows
    .filter((r) => {
      if (filters?.customerId && r.customer_id !== filters.customerId) return false;
      if (filters?.status && filters.status !== 'All' && r.status !== filters.status) return false;
      if (filters?.dateFilter) {
        const apptDate = extractIstDatePart(r.appointment_at);
        if (filters.dateFilter === 'today' && apptDate !== today) return false;
        if (filters.dateFilter === 'tomorrow' && apptDate !== tomorrow) return false;
        if (filters.dateFilter === 'upcoming' && (!apptDate || apptDate < today || r.status === 'Cancelled' || r.status === 'Completed')) {
          return false;
        }
      }
      if (q) {
        const hay = `${r.customer_name} ${r.service_type} ${r.description} ${r.notes} ${r.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((r) => {
      const totalCost = r.status === 'Cancelled' ? 0 : Number(r.final_cost ?? r.estimated_cost) || 0;
      const paidAmount = Number(r.paid_amount) || 0;
      const balance = Math.max(0, totalCost - paidAmount);
      return {
        ...r,
        estimated_cost: Number(r.estimated_cost) || 0,
        final_cost: r.final_cost !== null && r.final_cost !== undefined ? Number(r.final_cost) : null,
        total_cost: totalCost,
        paid_amount: paidAmount,
        balance,
        payment_status: r.status === 'Cancelled' ? 'Paid' : computePaymentStatus(totalCost, paidAmount),
      };
    });
}

export function getJobById(id: number): JobWithPayment | null {
  return listJobs().find((j) => j.id === id) || null;
}

export function createJob(input: {
  customer_id: number;
  service_type: string;
  description?: string;
  appointment_at?: string | null;
  estimated_cost?: number;
  final_cost?: number | null;
  status?: JobStatus;
  notes?: string;
  voiceTranscript?: string | null;
}): JobWithPayment {
  const db = getDb();
  const customer = getCustomerById(input.customer_id);
  if (!customer) {
    throw new Error('Customer not found');
  }

  const now = nowIstIso();
  const status: JobStatus = input.status || (input.appointment_at ? 'Scheduled' : 'New');
  const estimated = Math.max(0, Number(input.estimated_cost) || 0);
  const finalCost = input.final_cost !== undefined && input.final_cost !== null ? Math.max(0, Number(input.final_cost)) : null;

  const res = db.prepare(`
    INSERT INTO jobs (customer_id, service_type, description, appointment_at, estimated_cost, final_cost, status, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.customer_id,
    input.service_type.trim(),
    (input.description || '').trim(),
    input.appointment_at || null,
    estimated,
    finalCost,
    status,
    (input.notes || '').trim(),
    now,
    now
  );

  db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, input.customer_id);

  const id = Number(res.lastInsertRowid);
  const costText = estimated > 0 ? ` (Est. ${formatInr(estimated)})` : '';
  logActivity(
    'job_created',
    `Created ${status} job "${input.service_type.trim()}" for ${customer.name}${costText}`,
    'job',
    id,
    input.voiceTranscript || null
  );

  return getJobById(id)!;
}

export function updateJob(
  id: number,
  input: Partial<{
    customer_id: number;
    service_type: string;
    description: string;
    appointment_at: string | null;
    estimated_cost: number;
    final_cost: number | null;
    status: JobStatus;
    notes: string;
  }>,
  voiceTranscript?: string | null
): JobWithPayment | null {
  const db = getDb();
  const existing = getJobById(id);
  if (!existing) return null;

  const now = nowIstIso();
  const nextStatus = input.status ?? existing.status;

  db.prepare(`
    UPDATE jobs
    SET customer_id = ?, service_type = ?, description = ?, appointment_at = ?, estimated_cost = ?, final_cost = ?, status = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    input.customer_id ?? existing.customer_id,
    input.service_type !== undefined ? input.service_type.trim() : existing.service_type,
    input.description !== undefined ? input.description.trim() : existing.description,
    input.appointment_at !== undefined ? input.appointment_at : existing.appointment_at,
    input.estimated_cost !== undefined ? Math.max(0, Number(input.estimated_cost) || 0) : existing.estimated_cost,
    input.final_cost !== undefined ? (input.final_cost === null ? null : Math.max(0, Number(input.final_cost))) : existing.final_cost,
    nextStatus,
    input.notes !== undefined ? input.notes.trim() : existing.notes,
    now,
    id
  );

  db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, input.customer_id ?? existing.customer_id);

  const summary =
    input.status && input.status !== existing.status
      ? `Updated ${existing.customer_name}'s "${existing.service_type}" status to ${nextStatus}`
      : `Updated job "${input.service_type?.trim() || existing.service_type}" for ${existing.customer_name}`;

  logActivity('job_updated', summary, 'job', id, voiceTranscript || null);
  return getJobById(id);
}

export function deleteJob(id: number): boolean {
  const db = getDb();
  const existing = getJobById(id);
  if (!existing) return false;
  db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  logActivity('job_deleted', `Deleted job "${existing.service_type}" for ${existing.customer_name}`, 'job', id);
  return true;
}

export function listPayments(filters?: { customerId?: number; jobId?: number }): Payment[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      p.*,
      c.name AS customer_name,
      j.service_type AS service_type
    FROM payments p
    JOIN customers c ON c.id = p.customer_id
    LEFT JOIN jobs j ON j.id = p.job_id
    ORDER BY p.paid_at DESC, p.id DESC
  `).all() as unknown as Payment[];

  return rows.filter((r) => {
    if (filters?.customerId && r.customer_id !== filters.customerId) return false;
    if (filters?.jobId && r.job_id !== filters.jobId) return false;
    return true;
  });
}

export function recordPayment(input: {
  customer_id: number;
  job_id?: number | null;
  amount: number;
  method?: string;
  idempotency_key?: string | null;
  notes?: string;
  paid_at?: string;
  voiceTranscript?: string | null;
}): { payment: Payment; duplicate: boolean; customer: CustomerWithStats; job: JobWithPayment | null } {
  const db = getDb();

  if (input.idempotency_key) {
    const existing = db.prepare('SELECT id FROM payments WHERE idempotency_key = ?').get(input.idempotency_key) as { id: number } | undefined;
    if (existing) {
      const payment = listPayments().find((p) => p.id === existing.id)!;
      const customer = getCustomerById(payment.customer_id)!;
      const job = payment.job_id ? getJobById(payment.job_id) : null;
      return { payment, duplicate: true, customer, job };
    }
  }

  const customer = getCustomerById(input.customer_id);
  if (!customer) {
    throw new Error('Customer not found');
  }

  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Payment amount must be greater than zero');
  }

  let resolvedJobId: number | null = input.job_id ?? null;
  if (resolvedJobId === null) {
    const customerJobs = listJobs({ customerId: input.customer_id }).filter((j) => j.status !== 'Cancelled');
    // Prefer latest job with positive remaining balance; otherwise latest non-cancelled job
    const unpaidJob = customerJobs
      .filter((j) => j.balance > 0)
      .sort((a, b) => b.id - a.id)[0];
    if (unpaidJob) {
      resolvedJobId = unpaidJob.id;
    } else if (customerJobs.length > 0) {
      resolvedJobId = customerJobs.sort((a, b) => b.id - a.id)[0].id;
    }
  }

  const now = nowIstIso();
  const paidAt = input.paid_at || now;
  const method = (input.method || 'Cash').trim();

  const res = db.prepare(`
    INSERT INTO payments (job_id, customer_id, amount, method, idempotency_key, notes, paid_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    resolvedJobId,
    input.customer_id,
    amount,
    method,
    input.idempotency_key || null,
    (input.notes || '').trim(),
    paidAt,
    now
  );

  db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, input.customer_id);

  const paymentId = Number(res.lastInsertRowid);
  const payment = listPayments().find((p) => p.id === paymentId)!;
  const updatedCustomer = getCustomerById(input.customer_id)!;
  const updatedJob = resolvedJobId ? getJobById(resolvedJobId) : null;

  const balanceNote =
    updatedCustomer.outstanding_balance > 0
      ? ` (${formatInr(updatedCustomer.outstanding_balance)} balance pending)`
      : ' (Fully settled)';

  logActivity(
    'payment_recorded',
    `Recorded ${formatInr(amount)} via ${method} from ${updatedCustomer.name}${balanceNote}`,
    'payment',
    paymentId,
    input.voiceTranscript || null
  );

  return { payment, duplicate: false, customer: updatedCustomer, job: updatedJob };
}

export function getDashboardSummary() {
  const db = getDb();
  const allJobs = listJobs();
  const allCustomers = listCustomers();
  const allPayments = listPayments();
  const today = getIstDateStr(0);
  const tomorrow = getIstDateStr(1);
  const monthPrefix = getIstMonthPrefix();

  const todaysJobs = allJobs.filter((j) => j.status !== 'Cancelled' && extractIstDatePart(j.appointment_at) === today);
  const upcomingAppointments = allJobs.filter((j) => {
    if (j.status === 'Cancelled' || j.status === 'Completed') return false;
    const d = extractIstDatePart(j.appointment_at);
    return d !== null && d >= today;
  });
  const tomorrowsPendingJobs = allJobs.filter(
    (j) => j.status !== 'Cancelled' && j.status !== 'Completed' && extractIstDatePart(j.appointment_at) === tomorrow
  );

  const activeJobs = allJobs.filter((j) => j.status === 'New' || j.status === 'Scheduled' || j.status === 'In Progress');
  const completedJobs = allJobs.filter((j) => j.status === 'Completed');

  const pendingCustomers = allCustomers.filter((c) => c.outstanding_balance > 0);
  const totalPendingPayments = pendingCustomers.reduce((sum, c) => sum + c.outstanding_balance, 0);
  const totalPaymentsReceived = allPayments.reduce((sum, p) => sum + p.amount, 0);
  const paymentsThisMonth = allPayments
    .filter((p) => (extractIstDatePart(p.paid_at) || '').startsWith(monthPrefix))
    .reduce((sum, p) => sum + p.amount, 0);

  const recentActivity = db
    .prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 12')
    .all() as unknown as ActivityLog[];

  return {
    stats: {
      todaysJobsCount: todaysJobs.length,
      upcomingAppointmentsCount: upcomingAppointments.length,
      tomorrowsPendingCount: tomorrowsPendingJobs.length,
      activeJobsCount: activeJobs.length,
      completedJobsCount: completedJobs.length,
      totalCustomersCount: allCustomers.length,
      pendingCustomersCount: pendingCustomers.length,
      totalPendingPayments,
      totalPaymentsReceived,
      paymentsThisMonth,
    },
    todaysJobs,
    upcomingAppointments,
    pendingCustomers,
    recentActivity,
  };
}

export function getSettings(): BusinessSettings {
  const db = getDb();
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as {
    id: number;
    business_name: string;
    owner_name: string;
    business_type: string;
    phone: string;
    preferred_language: BusinessSettings['preferred_language'];
    response_language: BusinessSettings['response_language'];
    currency: string;
    voice_tts_enabled: number;
    voice_auto_confirm: number;
    updated_at: string;
  };
  return {
    ...row,
    voice_tts_enabled: Boolean(row.voice_tts_enabled),
    voice_auto_confirm: Boolean(row.voice_auto_confirm),
  };
}

export function updateSettings(input: Partial<Omit<BusinessSettings, 'id' | 'updated_at'>>): BusinessSettings {
  const db = getDb();
  const current = getSettings();
  const now = nowIstIso();

  db.prepare(`
    UPDATE settings
    SET business_name = ?, owner_name = ?, business_type = ?, phone = ?,
        preferred_language = ?, response_language = ?, currency = ?,
        voice_tts_enabled = ?, voice_auto_confirm = ?, updated_at = ?
    WHERE id = 1
  `).run(
    input.business_name !== undefined ? input.business_name.trim() : current.business_name,
    input.owner_name !== undefined ? input.owner_name.trim() : current.owner_name,
    input.business_type !== undefined ? input.business_type.trim() : current.business_type,
    input.phone !== undefined ? input.phone.trim() : current.phone,
    input.preferred_language ?? current.preferred_language,
    input.response_language ?? current.response_language,
    input.currency ?? current.currency,
    input.voice_tts_enabled !== undefined ? (input.voice_tts_enabled ? 1 : 0) : current.voice_tts_enabled ? 1 : 0,
    input.voice_auto_confirm !== undefined ? (input.voice_auto_confirm ? 1 : 0) : current.voice_auto_confirm ? 1 : 0,
    now
  );

  return getSettings();
}

export function resetDemoData(): void {
  const db = getDb();
  resetAndSeedSampleData(db);
}
