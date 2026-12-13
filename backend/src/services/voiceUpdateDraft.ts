import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDb } from '../db/database.js';
import type { CustomerWithStats, JobWithPayment } from '../types.js';
import { formatInr, getCustomerById, getJobById, updateCustomer, updateJob } from './businessService.js';
import { extractCorrectedMoneyAmount } from './voiceMoneyCorrections.js';

export type UpdateDraftField = 'estimate' | 'service' | 'phone' | 'appointment' | 'status';

export interface VoiceUpdateDraft {
  draftId: string;
  action: 'UPDATE_JOB_FIELD' | 'UPDATE_JOB_APPOINTMENT' | 'UPDATE_CUSTOMER_FIELD';
  jobId: number;
  customerId: number;
  field: UpdateDraftField;
  existingValue: string;
  proposedValue: string;
  /** Job or customer updated_at captured when the proposal was made. */
  recordUpdatedAt: string;
  expiresAt: string;
  signature: string;
  displayExisting: string;
  displayProposed: string;
}

export class UpdateDraftError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const DRAFT_TTL_MS = 30 * 60 * 1000;

function draftSecret(): string {
  return process.env.VOICE_DRAFT_SECRET || 'repairsaathi-voice-draft-v1';
}

function signPayload(draft: Omit<VoiceUpdateDraft, 'signature' | 'displayExisting' | 'displayProposed'>): string {
  const body = [
    draft.draftId,
    draft.action,
    draft.jobId,
    draft.customerId,
    draft.field,
    draft.existingValue,
    draft.proposedValue,
    draft.recordUpdatedAt,
    draft.expiresAt,
  ].join('\n');
  return createHmac('sha256', draftSecret()).update(body).digest('hex');
}

export function issueUpdateDraft(input: {
  action: VoiceUpdateDraft['action'];
  jobId: number;
  customerId: number;
  field: UpdateDraftField;
  existingValue: string;
  proposedValue: string;
  recordUpdatedAt: string;
  displayExisting: string;
  displayProposed: string;
  ttlMs?: number;
}): VoiceUpdateDraft {
  const ttl = input.ttlMs ?? DRAFT_TTL_MS;
  const unsigned = {
    draftId: randomUUID(),
    action: input.action,
    jobId: input.jobId,
    customerId: input.customerId,
    field: input.field,
    existingValue: input.existingValue,
    proposedValue: input.proposedValue,
    recordUpdatedAt: input.recordUpdatedAt,
    expiresAt: new Date(Date.now() + ttl).toISOString(),
  };
  return {
    ...unsigned,
    signature: signPayload(unsigned),
    displayExisting: input.displayExisting,
    displayProposed: input.displayProposed,
  };
}

export function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return raw.trim();
  return `${digits.slice(0, 2)}••••${digits.slice(-4)}`;
}

export function verifyUpdateDraft(draft: VoiceUpdateDraft): void {
  const expected = signPayload(draft);
  const a = Buffer.from(expected);
  const b = Buffer.from(draft.signature || '');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new UpdateDraftError('This confirmation is not valid. Please say the change again.', 400);
  }
  if (Date.parse(draft.expiresAt) <= Date.now()) {
    throw new UpdateDraftError('This confirmation has expired. Please say the change again.', 400);
  }
}

type DraftRow = {
  draft_id: string;
  idempotency_key: string | null;
  status: string;
  job_id: number;
  field: string;
  proposed_value: string;
};

function liveFieldValue(field: UpdateDraftField, job: JobWithPayment, customer: CustomerWithStats): string {
  if (field === 'estimate') return String(Number(job.estimated_cost));
  if (field === 'service') return job.service_type;
  if (field === 'phone') return customer.phone || '';
  if (field === 'status') return job.status;
  return job.appointment_at || '';
}

function liveStamp(field: UpdateDraftField, job: JobWithPayment, customer: CustomerWithStats): string {
  return field === 'phone' ? customer.updated_at : job.updated_at;
}

function sameFieldValue(field: UpdateDraftField, current: string, expected: string): boolean {
  if (field === 'estimate') return Number(current) === Number(expected);
  return current.trim() === expected.trim();
}

export function confirmUpdateDraft(
  draft: VoiceUpdateDraft,
  options: {
    idempotencyKey?: string | null;
    transcript?: string | null;
    clientJobId?: number;
    /** Appointment card may carry the time the user left on the confirmation. Other fields must match the draft. */
    writeValue?: string | null;
  },
): { duplicate: boolean; message: string; job: JobWithPayment | null; customer: CustomerWithStats | null } {
  verifyUpdateDraft(draft);
  if (draft.action === 'UPDATE_CUSTOMER_FIELD') {
    return confirmCustomerFieldDraft(draft, options);
  }
  if (options.clientJobId && draft.jobId > 0 && options.clientJobId !== draft.jobId) {
    throw new UpdateDraftError('This confirmation is for a different job than the one that was matched.', 400);
  }
  const writeValue = options.writeValue?.trim() || '';
  if (writeValue && draft.field !== 'appointment' && writeValue !== draft.proposedValue.trim()) {
    throw new UpdateDraftError('The confirmation card does not match the spoken change.', 400);
  }
  const proposed = draft.field === 'appointment' && writeValue ? writeValue : draft.proposedValue;

  const db = getDb();
  const key = options.idempotencyKey?.trim() || null;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (key) {
      const prior = db.prepare(`SELECT * FROM voice_update_drafts WHERE idempotency_key = ?`).get(key) as DraftRow | undefined;
      if (prior) {
        if (prior.status === 'confirmed' && prior.draft_id === draft.draftId) {
          db.exec('COMMIT');
          return {
            duplicate: true,
            message: 'This confirmation was already saved.',
            job: getJobById(prior.job_id),
            customer: getCustomerById(draft.customerId),
          };
        }
        throw new UpdateDraftError('This confirmation key was already used.', 409);
      }
    }

    const existing = db.prepare(`SELECT * FROM voice_update_drafts WHERE draft_id = ?`).get(draft.draftId) as DraftRow | undefined;
    if (existing?.status === 'confirmed') {
      throw new UpdateDraftError('This change was already confirmed.', 409);
    }
    if (existing?.status === 'cancelled') {
      throw new UpdateDraftError('This change was cancelled. Nothing was saved.', 409);
    }

    const job = getJobById(draft.jobId);
    if (!job) throw new UpdateDraftError('Job not found.', 404);
    if (job.customer_id !== draft.customerId) {
      throw new UpdateDraftError('This job is no longer linked to the customer on the confirmation.', 409);
    }
    const customer = getCustomerById(draft.customerId);
    if (!customer) throw new UpdateDraftError('Customer not found.', 404);

    const current = liveFieldValue(draft.field, job, customer);
    const stamp = liveStamp(draft.field, job, customer);
    if (stamp !== draft.recordUpdatedAt || !sameFieldValue(draft.field, current, draft.existingValue)) {
      throw new UpdateDraftError(
        'This record changed after the confirmation was prepared. Please review it and say the change again.',
        409,
      );
    }

    let message = '';
    if (draft.field === 'estimate') {
      const amount = Number(proposed);
      if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) {
        throw new UpdateDraftError('That estimate is not a valid amount.', 400);
      }
      updateJob(job.id, { estimated_cost: amount }, options.transcript || null);
      message = `${job.customer_name}'s "${job.service_type}" estimate is now ${formatInr(amount)}.`;
    } else if (draft.field === 'service') {
      const service = proposed.trim();
      if (!service) throw new UpdateDraftError('The new service is missing.', 400);
      updateJob(job.id, { service_type: service }, options.transcript || null);
      message = `${job.customer_name}'s job service is now "${service}".`;
    } else if (draft.field === 'phone') {
      const phone = proposed.trim();
      if (!isAcceptablePhone(phone)) throw new UpdateDraftError('That phone number is not valid.', 400);
      updateCustomer(customer.id, { phone });
      message = `${customer.name}'s phone number is now ${maskPhone(phone)}.`;
    } else if (draft.field === 'status') {
      const allowed = ['New', 'Scheduled', 'In Progress', 'Completed', 'Cancelled'];
      if (!allowed.includes(proposed)) throw new UpdateDraftError('That status cannot be saved.', 400);
      updateJob(job.id, { status: proposed as 'New' | 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled' }, options.transcript || null);
      message = `${job.customer_name}'s "${job.service_type}" job is now ${proposed}.`;
    } else if (draft.field === 'appointment') {
      if (!proposed) throw new UpdateDraftError('The new appointment time is missing.', 400);
      updateJob(
        job.id,
        {
          appointment_at: proposed,
          status: job.status === 'New' ? 'Scheduled' : job.status,
        },
        options.transcript || null,
      );
      message = `${job.customer_name}'s "${job.service_type}" appointment is updated.`;
    } else {
      throw new UpdateDraftError('This confirmation does not name a field that can be saved.', 400);
    }

    db.prepare(`
      INSERT INTO voice_update_drafts (
        draft_id, idempotency_key, job_id, customer_id, field, existing_value, proposed_value, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)
    `).run(
      draft.draftId,
      key,
      draft.jobId,
      draft.customerId,
      draft.field,
      draft.existingValue,
      proposed,
      new Date().toISOString(),
    );
    db.exec('COMMIT');
    return {
      duplicate: false,
      message,
      job: getJobById(draft.jobId),
      customer: getCustomerById(draft.customerId),
    };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    throw err;
  }
}

export function cancelUpdateDraft(draft: VoiceUpdateDraft): { ok: true; message: string } {
  verifyUpdateDraft(draft);
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare(`SELECT status FROM voice_update_drafts WHERE draft_id = ?`).get(draft.draftId) as
      | { status: string }
      | undefined;
    if (existing?.status === 'confirmed') {
      throw new UpdateDraftError('This change was already confirmed and cannot be cancelled.', 409);
    }
    if (existing?.status === 'cancelled') {
      db.exec('COMMIT');
      return { ok: true, message: 'This change was already cancelled. Nothing was saved.' };
    }
    db.prepare(`
      INSERT INTO voice_update_drafts (
        draft_id, idempotency_key, job_id, customer_id, field, existing_value, proposed_value, status, created_at
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, 'cancelled', ?)
    `).run(
      draft.draftId,
      draft.jobId,
      draft.customerId,
      draft.field,
      draft.existingValue,
      draft.proposedValue,
      new Date().toISOString(),
    );
    db.exec('COMMIT');
    return { ok: true, message: 'Update cancelled. Nothing was saved.' };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    throw err;
  }
}

export function isAcceptablePhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\+?[\d\s-]{8,20}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 && !/^0+$/.test(digits);
}

/** Last money amount in an estimate utterance. "1500 se 2000" uses 2000. Clocks and phone-length numbers are ignored. */
export function extractProposedEstimate(text: string): number | undefined {
  const corrected = extractCorrectedMoneyAmount(text.toLowerCase(), { field: 'estimate' });
  if (corrected.amount != null) return acceptMoney(corrected.amount);

  const withoutClocks = text.replace(/\b\d{1,2}(?::\d{2})?\s*(?:baje|vajta|am|pm)\b/gi, ' ');
  const fromTo = withoutClocks.match(/\b(\d{1,7})\s+se\s+(\d{1,7})\b/);
  if (fromTo) return acceptMoney(Number(fromTo[2]));
  const labeled = withoutClocks.match(
    /\b(?:estimate|estimated|amount|cost|bill|kharch|rate|paisa|kimmat)\b(?:\s+[a-z]+){0,5}\s+(\d{1,7})\b/i,
  );
  if (labeled) return acceptMoney(Number(labeled[1]));
  return undefined;
}

function acceptMoney(value: number): number | undefined {
  if (!Number.isFinite(value) || value < 0 || value > 10_000_000) return undefined;
  if (String(Math.trunc(value)).length >= 8) return undefined;
  return value;
}

export function displayPhoneForConfirm(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '—';
  return trimmed.replace(/\s+/g, ' ');
}

function normalizePhoneDigits(raw: string): string {
  const collapsed = raw.trim().replace(/[\s-]+/g, '');
  if (collapsed.startsWith('+')) return `+${collapsed.slice(1).replace(/\D/g, '')}`;
  return collapsed.replace(/\D/g, '');
}

/** Extract phone for customer updates; preserves leading zeros (stored as string). */
export function extractCustomerPhoneFromText(text: string): string | undefined {
  const normalized = text
    .replace(/\b(that is|that'?s|i\.e\.|matlab|means)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const patterns = [
    /\b(?:phone|mobile|number|contact|whatsapp)\b[^0-9+]{0,28}(\+?\d[\d\s-]{7,18}\d)\b/i,
    /\b(?:[:]\s*|,\s*)(\+?\d[\d\s-]{7,18}\d)\b/,
    /\bfor\s+\w[^:]{0,24}[:]\s*(\+?\d[\d\s-]{7,18}\d)\b/i,
    /\b(\+?\d[\d\s-]{9,14}\d)\s*(?:hai|hain|is|are)\b/i,
  ];
  for (const pattern of patterns) {
    const m = normalized.match(pattern);
    if (m?.[1] && isAcceptablePhone(m[1])) return normalizePhoneDigits(m[1]);
  }
  const runs = Array.from(normalized.matchAll(/(?<!\d)(\+?\d[\d\s-]{7,18}\d)(?!\d)/g));
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const raw = runs[i][1];
    if (isAcceptablePhone(raw)) return normalizePhoneDigits(raw);
  }
  return undefined;
}

export function extractUpdatePhone(text: string): string | undefined {
  if (!/\b(?:phone|mobile|whatsapp|number|contact)\b/i.test(text)) return undefined;
  const fromCustomer = extractCustomerPhoneFromText(text);
  if (fromCustomer) return fromCustomer;
  const matches = Array.from(text.matchAll(/(?:\+\d{1,3}[\s-]?)?(?:\d[\d\s-]{6,18}\d)/g));
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const raw = matches[i][0].trim();
    if (isAcceptablePhone(raw)) return normalizePhoneDigits(raw);
  }
  return undefined;
}

function confirmCustomerFieldDraft(
  draft: VoiceUpdateDraft,
  options: {
    idempotencyKey?: string | null;
    transcript?: string | null;
    writeValue?: string | null;
  },
): { duplicate: boolean; message: string; job: JobWithPayment | null; customer: CustomerWithStats | null } {
  const writeValue = options.writeValue?.trim() || '';
  if (writeValue && writeValue !== draft.proposedValue.trim()) {
    throw new UpdateDraftError('The confirmation card does not match the spoken change.', 400);
  }
  const proposed = draft.proposedValue;
  const db = getDb();
  const key = options.idempotencyKey?.trim() || null;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (key) {
      const prior = db.prepare(`SELECT * FROM voice_update_drafts WHERE idempotency_key = ?`).get(key) as DraftRow | undefined;
      if (prior) {
        if (prior.status === 'confirmed' && prior.draft_id === draft.draftId) {
          db.exec('COMMIT');
          return {
            duplicate: true,
            message: 'This confirmation was already saved.',
            job: null,
            customer: getCustomerById(draft.customerId),
          };
        }
        throw new UpdateDraftError('This confirmation key was already used.', 409);
      }
    }
    const existing = db.prepare(`SELECT * FROM voice_update_drafts WHERE draft_id = ?`).get(draft.draftId) as DraftRow | undefined;
    if (existing?.status === 'confirmed') {
      throw new UpdateDraftError('This change was already confirmed.', 409);
    }
    if (existing?.status === 'cancelled') {
      throw new UpdateDraftError('This change was cancelled. Nothing was saved.', 409);
    }

    const customer = getCustomerById(draft.customerId);
    if (!customer) throw new UpdateDraftError('Customer not found.', 404);

    if (draft.field !== 'phone') {
      throw new UpdateDraftError('Only customer phone can be updated through this confirmation.', 400);
    }
    if (customer.updated_at !== draft.recordUpdatedAt || (customer.phone || '').trim() !== draft.existingValue.trim()) {
      throw new UpdateDraftError(
        'This record changed after the confirmation was prepared. Please review it and say the change again.',
        409,
      );
    }

    const phone = proposed.trim();
    if (!isAcceptablePhone(phone)) throw new UpdateDraftError('That phone number is not valid.', 400);
    updateCustomer(customer.id, { phone: normalizePhoneDigits(phone) });

    db.prepare(`
      INSERT INTO voice_update_drafts (
        draft_id, idempotency_key, job_id, customer_id, field, existing_value, proposed_value, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)
    `).run(
      draft.draftId,
      key,
      0,
      draft.customerId,
      draft.field,
      draft.existingValue,
      phone,
      new Date().toISOString(),
    );
    db.exec('COMMIT');
    const refreshed = getCustomerById(draft.customerId);
    return {
      duplicate: false,
      message: `${customer.name}'s phone number has been updated successfully.`,
      job: null,
      customer: refreshed,
    };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    throw err;
  }
}
