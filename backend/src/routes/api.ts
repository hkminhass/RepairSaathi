import { Router } from 'express';
import { z } from 'zod';
import {
  createCustomer,
  createJob,
  deleteCustomer,
  deleteJob,
  findCustomersByName,
  formatInr,
  getCustomerDetail,
  getDashboardSummary,
  getJobById,
  getSettings,
  listCustomers,
  listJobs,
  listPayments,
  logActivity,
  recordPayment,
  resetDemoData,
  updateCustomer,
  updateJob,
  updateSettings,
} from '../services/businessService.js';
import { interpretVoiceCommand } from '../services/voiceNlp.js';
import { cancelUpdateDraft, confirmUpdateDraft, isAcceptablePhone, UpdateDraftError } from '../services/voiceUpdateDraft.js';
import type { JobStatus, VoiceUpdateDraftPayload } from '../types.js';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'repairsaathi-api', timestamp: new Date().toISOString() });
});

apiRouter.get('/dashboard', (_req, res) => {
  res.json(getDashboardSummary());
});

// Customers
apiRouter.get('/customers', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  res.json(listCustomers(search));
});

apiRouter.get('/customers/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid customer ID' });
    return;
  }
  const detail = getCustomerDetail(id);
  if (!detail) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  res.json(detail);
});

const customerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(120),
  phone: z.string().trim().max(30).optional().default(''),
  address: z.string().trim().max(300).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

apiRouter.post('/customers', (req, res) => {
  const parsed = customerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customer data' });
    return;
  }
  const created = createCustomer(parsed.data);
  res.status(201).json(created);
});

apiRouter.patch('/customers/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid customer ID' });
    return;
  }
  const parsed = customerSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customer update' });
    return;
  }
  const updated = updateCustomer(id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  res.json(updated);
});

apiRouter.delete('/customers/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid customer ID' });
    return;
  }
  const deleted = deleteCustomer(id);
  if (!deleted) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  res.json({ deleted: true });
});

// Jobs
apiRouter.get('/jobs', (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const customerId = req.query.customerId ? Number(req.query.customerId) : undefined;
  const dateFilter =
    req.query.dateFilter === 'today' || req.query.dateFilter === 'tomorrow' || req.query.dateFilter === 'upcoming'
      ? req.query.dateFilter
      : undefined;

  res.json(listJobs({ status, search, customerId, dateFilter }));
});

const jobStatusEnum = z.enum(['New', 'Scheduled', 'In Progress', 'Completed', 'Cancelled']);

const jobCreateSchema = z.object({
  customer_id: z.number().int().positive(),
  service_type: z.string().trim().min(1, 'Service description is required').max(200),
  description: z.string().trim().max(500).optional().default(''),
  appointment_at: z.string().nullable().optional(),
  estimated_cost: z.number().min(0).optional().default(0),
  final_cost: z.number().min(0).nullable().optional(),
  status: jobStatusEnum.optional(),
  notes: z.string().trim().max(500).optional().default(''),
});

apiRouter.post('/jobs', (req, res) => {
  const parsed = jobCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid job data' });
    return;
  }
  try {
    const job = createJob(parsed.data);
    res.status(201).json(job);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create job' });
  }
});

const jobUpdateSchema = jobCreateSchema.partial();

apiRouter.patch('/jobs/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid job ID' });
    return;
  }
  const parsed = jobUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid job update' });
    return;
  }
  const updated = updateJob(id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json(updated);
});

apiRouter.delete('/jobs/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid job ID' });
    return;
  }
  const deleted = deleteJob(id);
  if (!deleted) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json({ deleted: true });
});

// Payments
apiRouter.get('/payments', (req, res) => {
  const customerId = req.query.customerId ? Number(req.query.customerId) : undefined;
  const jobId = req.query.jobId ? Number(req.query.jobId) : undefined;
  res.json(listPayments({ customerId, jobId }));
});

const paymentCreateSchema = z.object({
  customer_id: z.number().int().positive(),
  job_id: z.number().int().positive().nullable().optional(),
  amount: z.number().positive('Payment amount must be greater than zero'),
  method: z.string().trim().min(1).max(40).optional().default('Cash'),
  idempotency_key: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(300).optional().default(''),
  paid_at: z.string().optional(),
});

apiRouter.post('/payments', (req, res) => {
  const parsed = paymentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment data' });
    return;
  }
  try {
    const result = recordPayment(parsed.data);
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to record payment' });
  }
});

// Settings & Demo
apiRouter.get('/settings', (_req, res) => {
  res.json(getSettings());
});

const settingsSchema = z.object({
  business_name: z.string().trim().min(1).max(120).optional(),
  owner_name: z.string().trim().min(1).max(120).optional(),
  business_type: z.string().trim().min(1).max(160).optional(),
  phone: z.string().trim().max(40).optional(),
  preferred_language: z.enum(['hinglish', 'hi-IN', 'mr-IN', 'en-IN']).optional(),
  response_language: z.enum(['hinglish', 'hi', 'mr', 'en']).optional(),
  currency: z.string().trim().max(10).optional(),
  voice_tts_enabled: z.boolean().optional(),
  voice_auto_confirm: z.boolean().optional(),
});

apiRouter.patch('/settings', (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings' });
    return;
  }
  res.json(updateSettings(parsed.data));
});

apiRouter.post('/demo/reset', (_req, res) => {
  resetDemoData();
  res.json({ ok: true, dashboard: getDashboardSummary() });
});

// Voice Command Processing
const jobDraftSchema = z
  .object({
    draftId: z.string().min(1),
    intent: z.literal('CREATE_JOB'),
    transcripts: z.array(z.string()),
    sourceTranscript: z.string(),
    extracted: z.object({}).passthrough(),
    missingFields: z.array(z.string()),
    updatedAt: z.string(),
  })
  .optional()
  .nullable();

const conversationSchema = z
  .object({
    conversationId: z.string().min(8),
    activeAction: z.enum(['CREATE_JOB', 'MARK_JOB_COMPLETE', 'RECORD_PAYMENT', 'CHECK_BALANCE', 'LIST_PENDING_PAYMENTS']),
    pendingQuestion: z.enum(['CUSTOMER_NAME', 'SERVICE', 'JOB', 'AMOUNT', 'APPOINTMENT', 'PICK_LIST']).nullable(),
    listScope: z.enum(['today_jobs', 'open_jobs', 'outstanding_customers']).nullable().optional(),
    allowedJobIds: z.array(z.number().int().positive()).optional().default([]),
    allowedCustomerIds: z.array(z.number().int().positive()).optional().default([]),
    collectedSlots: z
      .object({
        customerName: z.string().optional(),
        customerId: z.number().optional(),
        service: z.string().optional(),
        jobId: z.number().optional(),
        amount: z.number().optional(),
        estimatedCost: z.number().optional(),
        appointmentPhrase: z.string().optional(),
      })
      .passthrough(),
    missingSlots: z.array(z.string()),
    activeCustomerId: z.number().nullable().optional(),
    activeJobId: z.number().nullable().optional(),
    activeDraftId: z.string().nullable().optional(),
    conversationStatus: z.enum(['AWAITING_INPUT', 'READY', 'CANCELLED', 'EXPIRED', 'ANSWERED']),
    createdAt: z.string(),
    expiresAt: z.string(),
    signature: z.string(),
  })
  .optional()
  .nullable();

const interpretSchema = z.object({
  transcript: z.string().trim().min(1, 'Transcript is empty').max(600),
  jobDraft: jobDraftSchema,
  conversation: conversationSchema,
  quickAction: z.enum(['CREATE_JOB', 'MARK_JOB_COMPLETE', 'RECORD_PAYMENT', 'CHECK_BALANCE', 'LIST_PENDING_PAYMENTS']).optional(),
  conversationSelection: z
    .object({
      jobId: z.number().int().positive().optional(),
      customerId: z.number().int().positive().optional(),
    })
    .optional(),
  confirmationRevision: z
    .object({
      intent: z.string(),
      extracted: z.object({}).passthrough(),
      updateDraft: z
        .object({
          draftId: z.string(),
          action: z.enum(['UPDATE_JOB_FIELD', 'UPDATE_JOB_APPOINTMENT', 'UPDATE_CUSTOMER_FIELD']),
          jobId: z.number().int().nonnegative(),
          customerId: z.number(),
          field: z.enum(['estimate', 'service', 'phone', 'appointment', 'status']),
          existingValue: z.string(),
          proposedValue: z.string(),
          recordUpdatedAt: z.string(),
          expiresAt: z.string(),
          signature: z.string(),
          displayExisting: z.string(),
          displayProposed: z.string(),
        })
        .optional(),
    })
    .optional()
    .nullable(),
});

apiRouter.post('/voice/interpret', async (req, res) => {
  const parsed = interpretSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Transcript required' });
    return;
  }
  const result = await interpretVoiceCommand(parsed.data.transcript, {
    jobDraft: parsed.data.jobDraft as import('../services/voiceJobDraft.js').JobVoiceDraft | null | undefined,
    conversation: parsed.data.conversation as import('../services/voiceConversation.js').VoiceConversation | null | undefined,
    quickAction: parsed.data.quickAction,
    conversationSelection: parsed.data.conversationSelection,
    confirmationRevision: parsed.data.confirmationRevision as
      | import('../services/voicePendingConfirmation.js').ConfirmationRevisionContext
      | null
      | undefined,
  });
  if (!result.requiresConfirmation && !result.needsClarification && result.queryResult) {
    logActivity('voice_query', `Voice query: "${parsed.data.transcript}"`, 'voice', null, parsed.data.transcript);
  }
  res.json(result);
});

const confirmSchema = z.object({
  intent: z.enum([
    'CREATE_CUSTOMER',
    'UPDATE_CUSTOMER',
    'CREATE_JOB',
    'UPDATE_JOB_STATUS',
    'UPDATE_JOB_APPOINTMENT',
    'UPDATE_JOB_FIELD',
    'RECORD_PAYMENT',
  ]),
  transcript: z.string().optional().default(''),
  idempotency_key: z.string().optional(),
  extracted: z.object({
    customerId: z.number().int().positive().optional(),
    customerName: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    address: z.string().trim().optional(),
    service: z.string().trim().optional(),
    appointmentAt: z.string().nullable().optional(),
    estimatedCost: z.number().min(0).optional(),
    paymentAmount: z.number().positive().optional(),
    paymentMethod: z.string().trim().optional(),
    jobStatus: jobStatusEnum.optional(),
    jobId: z.number().int().positive().optional(),
  }),
  updateDraft: z
    .object({
      draftId: z.string().min(8),
      action: z.enum(['UPDATE_JOB_FIELD', 'UPDATE_JOB_APPOINTMENT', 'UPDATE_CUSTOMER_FIELD']),
      jobId: z.number().int().nonnegative(),
      customerId: z.number().int().positive(),
      field: z.enum(['estimate', 'service', 'phone', 'appointment', 'status']),
      existingValue: z.string(),
      proposedValue: z.string(),
      recordUpdatedAt: z.string().min(1),
      expiresAt: z.string().min(1),
      signature: z.string().min(16),
      displayExisting: z.string().optional().default(''),
      displayProposed: z.string().optional().default(''),
    })
    .optional(),
});

function sendDraftError(res: import('express').Response, err: unknown): boolean {
  if (err instanceof UpdateDraftError) {
    res.status(err.status).json({ error: err.message });
    return true;
  }
  return false;
}

apiRouter.post('/voice/confirm', (req, res) => {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid confirmation payload' });
    return;
  }

  const { intent, transcript, idempotency_key, extracted, updateDraft } = parsed.data;

  try {
    if (intent === 'CREATE_CUSTOMER') {
      if (!extracted.customerName) {
        res.status(400).json({ error: 'Customer name is required' });
        return;
      }
      if (extracted.phone && !isAcceptablePhone(extracted.phone)) {
        res.status(400).json({ error: 'That phone number is not valid.' });
        return;
      }
      const existing = findCustomersByName(extracted.customerName).find(
        (c) => c.name.toLowerCase() === extracted.customerName!.toLowerCase()
      );
      if (existing) {
        res.json({
          ok: true,
          message: `Customer ${existing.name} pehle se saved hain (duplicate nahi banaya).`,
          customer: existing,
        });
        return;
      }
      const customer = createCustomer({
        name: extracted.customerName,
        phone: extracted.phone || '',
        address: extracted.address || '',
        voiceTranscript: transcript || null,
      });
      res.status(201).json({
        ok: true,
        message: `Customer ${customer.name} save ho gaye!`,
        customer,
      });
      return;
    }

    if (intent === 'CREATE_JOB') {
      if (!extracted.customerName || !extracted.service) {
        res.status(400).json({ error: 'Customer name and service are required' });
        return;
      }
      let customerId = extracted.customerId;
      if (!customerId) {
        const matches = findCustomersByName(extracted.customerName);
        if (matches.length > 0 && matches[0].name.toLowerCase() === extracted.customerName.toLowerCase()) {
          customerId = matches[0].id;
        } else {
          const newCustomer = createCustomer({
            name: extracted.customerName,
            phone: extracted.phone || '',
            address: extracted.address || '',
            voiceTranscript: transcript || null,
          });
          customerId = newCustomer.id;
        }
      }

      const status: JobStatus = extracted.jobStatus || (extracted.appointmentAt ? 'Scheduled' : 'New');
      const job = createJob({
        customer_id: customerId,
        service_type: extracted.service,
        appointment_at: extracted.appointmentAt ?? null,
        estimated_cost: extracted.estimatedCost ?? 0,
        status,
        voiceTranscript: transcript || null,
      });

      res.status(201).json({
        ok: true,
        message: `${job.customer_name} ka "${job.service_type}" job (${job.status}) save ho gaya!`,
        job,
      });
      return;
    }

    if (intent === 'UPDATE_CUSTOMER') {
      if (!updateDraft || updateDraft.action !== 'UPDATE_CUSTOMER_FIELD' || updateDraft.field !== 'phone') {
        res.status(400).json({ error: 'A signed customer phone confirmation is required.' });
        return;
      }
      const saved = confirmUpdateDraft(updateDraft as VoiceUpdateDraftPayload, {
        idempotencyKey: idempotency_key,
        transcript,
        writeValue: extracted.phone ?? undefined,
      });
      res.status(200).json({
        ok: true,
        duplicate: saved.duplicate,
        message: saved.message,
        job: saved.job,
        customer: saved.customer,
      });
      return;
    }

    if (
      intent === 'UPDATE_JOB_FIELD' ||
      (intent === 'UPDATE_JOB_APPOINTMENT' && updateDraft) ||
      (intent === 'UPDATE_JOB_STATUS' && updateDraft)
    ) {
      if (!updateDraft) {
        res.status(400).json({ error: 'A signed update confirmation is required.' });
        return;
      }
      if (updateDraft.action === 'UPDATE_CUSTOMER_FIELD') {
        res.status(400).json({ error: 'Use the customer phone confirmation for this change.' });
        return;
      }
      if (intent === 'UPDATE_JOB_FIELD' && updateDraft.field === 'appointment') {
        res.status(400).json({ error: 'Use the appointment confirmation for a time change.' });
        return;
      }
      if (intent === 'UPDATE_JOB_FIELD' && updateDraft.field === 'status') {
        res.status(400).json({ error: 'Use the status confirmation for a status change.' });
        return;
      }
      if (intent === 'UPDATE_JOB_APPOINTMENT' && updateDraft.field !== 'appointment') {
        res.status(400).json({ error: 'This confirmation is not an appointment change.' });
        return;
      }
      if (intent === 'UPDATE_JOB_STATUS' && updateDraft.field !== 'status') {
        res.status(400).json({ error: 'This confirmation is not a status change.' });
        return;
      }
      const writeValue =
        updateDraft.field === 'estimate' && extracted.estimatedCost != null
          ? String(extracted.estimatedCost)
          : updateDraft.field === 'service'
            ? extracted.service
            : updateDraft.field === 'phone'
              ? extracted.phone
              : updateDraft.field === 'appointment'
                ? extracted.appointmentAt || undefined
                : updateDraft.field === 'status'
                  ? extracted.jobStatus
                  : undefined;
      const saved = confirmUpdateDraft(updateDraft as VoiceUpdateDraftPayload, {
        idempotencyKey: idempotency_key,
        transcript,
        clientJobId: extracted.jobId,
        writeValue: writeValue ?? undefined,
      });
      res.status(saved.duplicate ? 200 : 200).json({
        ok: true,
        duplicate: saved.duplicate,
        message: saved.message,
        job: saved.job,
        customer: saved.customer,
      });
      return;
    }

    if (intent === 'UPDATE_JOB_APPOINTMENT') {
      if (!extracted.jobId || !extracted.appointmentAt) {
        res.status(400).json({ error: 'Job id and new appointment time are required' });
        return;
      }
      const job = getJobById(extracted.jobId);
      if (!job) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }
      const updated = updateJob(
        extracted.jobId,
        { appointment_at: extracted.appointmentAt, status: job.status === 'New' ? 'Scheduled' : job.status },
        transcript || null,
      )!;
      res.json({
        ok: true,
        message: `${updated.customer_name} ka "${updated.service_type}" appointment update ho gaya!`,
        job: updated,
      });
      return;
    }

    if (intent === 'UPDATE_JOB_STATUS') {
      if (!extracted.jobStatus) {
        res.status(400).json({ error: 'Target job status is required' });
        return;
      }
      let jobId = extracted.jobId;
      if (!jobId && extracted.customerId) {
        const jobs = listJobs({ customerId: extracted.customerId }).filter((j) => j.status !== 'Cancelled');
        jobId = (jobs.find((j) => j.status !== 'Completed') || jobs[0])?.id;
      }
      if (!jobId && extracted.customerName) {
        const matches = findCustomersByName(extracted.customerName);
        if (matches.length > 0) {
          const jobs = listJobs({ customerId: matches[0].id }).filter((j) => j.status !== 'Cancelled');
          jobId = (jobs.find((j) => j.status !== 'Completed') || jobs[0])?.id;
        }
      }
      if (!jobId || !getJobById(jobId)) {
        res.status(404).json({ error: 'Matching job not found to update' });
        return;
      }
      const updated = updateJob(jobId, { status: extracted.jobStatus }, transcript || null)!;
      res.json({
        ok: true,
        message: `${updated.customer_name} ka "${updated.service_type}" job ${updated.status} mark ho gaya!`,
        job: updated,
      });
      return;
    }

    if (intent === 'RECORD_PAYMENT') {
      if (!extracted.paymentAmount || extracted.paymentAmount <= 0) {
        res.status(400).json({ error: 'Valid payment amount is required' });
        return;
      }
      let customerId = extracted.customerId;
      if (!customerId && extracted.customerName) {
        const matches = findCustomersByName(extracted.customerName);
        if (matches.length > 0) {
          customerId = matches[0].id;
        }
      }
      if (!customerId) {
        res.status(404).json({ error: 'Customer not found for payment' });
        return;
      }
      const result = recordPayment({
        customer_id: customerId,
        job_id: extracted.jobId ?? null,
        amount: extracted.paymentAmount,
        method: extracted.paymentMethod || 'Cash',
        idempotency_key: idempotency_key || null,
        voiceTranscript: transcript || null,
      });
      res.status(result.duplicate ? 200 : 201).json({
        ok: true,
        duplicate: result.duplicate,
        message: `${result.customer.name} se ${formatInr(result.payment.amount)} (${result.payment.method}) record ho gaya. Baaki balance: ${formatInr(result.customer.outstanding_balance)}.`,
        payment: result.payment,
        customer: result.customer,
        job: result.job,
      });
    }
  } catch (err) {
    if (sendDraftError(res, err)) return;
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to execute confirmed action' });
  }
});

apiRouter.post('/voice/update-draft/cancel', (req, res) => {
  const parsed = z.object({ updateDraft: confirmSchema.shape.updateDraft.unwrap() }).safeParse(req.body);
  if (!parsed.success || !parsed.data.updateDraft) {
    res.status(400).json({ error: 'A signed update confirmation is required.' });
    return;
  }
  try {
    const result = cancelUpdateDraft(parsed.data.updateDraft as VoiceUpdateDraftPayload);
    res.json(result);
  } catch (err) {
    if (sendDraftError(res, err)) return;
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to cancel the update' });
  }
});
