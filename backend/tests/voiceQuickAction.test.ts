import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-quick-'));
process.env.DB_PATH = path.join(tmpDir, 'quick.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretVoiceCommand, interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { createCustomer, createJob, getJobById, resetDemoData } = await import('../src/services/businessService.ts');
const { closeDb, getDb } = await import('../src/db/database.ts');
const { expireVoiceConversation } = await import('../src/services/voiceConversation.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-12-09T01:00:00+05:30');
  resetDemoData();
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function rajesh(services: string[]) {
  const customer = createCustomer({ name: 'Rajesh', phone: '9000099999', address: 'Shop 2' });
  const jobs = services.map((service) =>
    createJob({
      customer_id: customer.id,
      service_type: service,
      appointment_at: '2026-12-09T11:00:00+05:30',
      estimated_cost: 1500,
      status: 'Scheduled',
    }),
  );
  return { customer, jobs };
}

function paymentCount(): number {
  const row = getDb().prepare(`SELECT COUNT(*) AS n FROM payments`).get() as { n: number };
  return Number(row.n);
}

async function withServer(): Promise<{ base: string; close: () => Promise<void> }> {
  const { createApp } = await import('../src/index.ts');
  const server = await new Promise<Server>((resolve) => {
    const app = createApp();
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('tapping Mark complete shows today job list or empty state', async () => {
  const result = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  assert.equal(result.requiresConfirmation, false);
  assert.equal(result.conversation?.activeAction, 'MARK_JOB_COMPLETE');
  if ((result.conversationChoices?.jobs?.length ?? 0) > 0) {
    assert.equal(result.needsClarification, true);
    assert.equal(result.conversation?.pendingQuestion, 'PICK_LIST');
    assert.equal(result.conversation?.conversationStatus, 'AWAITING_INPUT');
    assert.ok(result.conversationChoices?.jobs?.length);
    assert.match(result.clarificationQuestion || '', /today|due|aaj|pending|complete/i);
  } else {
    assert.equal(result.conversation?.conversationStatus, 'ANSWERED');
    assert.match(result.clarificationQuestion || result.assistantReply, /no incomplete|koi incomplete|नहीं मिला/i);
  }
  assert.equal(result.updateDraft, undefined);
});

test('replying Rajesh fills the customer slot', async () => {
  rajesh(['AC Repair']);
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const result = await interpretVoiceCommand('Rajesh', { conversation: started.conversation });
  assert.equal(result.conversation?.collectedSlots.customerName || result.extracted.customerName, 'Rajesh');
  assert.equal(result.conversation?.activeAction, 'MARK_JOB_COMPLETE');
  assert.equal(result.requiresConfirmation, true);
  assert.equal(result.intent, 'UPDATE_JOB_STATUS');
});

test('replying Rajesh ka AC repair fills customer and service', async () => {
  rajesh(['AC Repair']);
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const result = await interpretVoiceCommand('Rajesh ka AC repair', { conversation: started.conversation });
  assert.equal(result.conversation?.collectedSlots.customerName || result.extracted.customerName, 'Rajesh');
  assert.match(result.conversation?.collectedSlots.service || '', /AC Repair/i);
  assert.equal(result.conversation?.activeAction, 'MARK_JOB_COMPLETE');
  assert.equal(result.requiresConfirmation, true);
});

test('multiple jobs for Rajesh trigger a job clarification', async () => {
  const { jobs } = rajesh(['AC Repair', 'TV Repair']);
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const asked = await interpretVoiceCommand('Rajesh', { conversation: started.conversation });
  assert.equal(asked.requiresConfirmation, false);
  assert.equal(asked.needsClarification, true);
  assert.equal(asked.conversation?.pendingQuestion, 'JOB');
  assert.match(asked.clarificationQuestion || '', /AC Repair/i);
  assert.match(asked.clarificationQuestion || '', /TV Repair/i);
  assert.equal(getJobById(jobs[0].id)?.status, 'Scheduled');
  assert.equal(getJobById(jobs[1].id)?.status, 'Scheduled');
  assert.equal(asked.updateDraft, undefined);

  const chosen = await interpretVoiceCommand('AC repair', { conversation: asked.conversation });
  assert.equal(chosen.requiresConfirmation, true);
  assert.equal(chosen.needsClarification, false);
  assert.equal(chosen.extracted.jobId, jobs[0].id);
  assert.equal(chosen.updateDraft?.field, 'status');
  assert.equal(chosen.updateDraft?.proposedValue, 'Completed');
  assert.equal(getJobById(jobs[0].id)?.status, 'Scheduled');
});

test('tapping Record payment shows outstanding customers or empty state', async () => {
  const result = await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' });
  assert.equal(result.conversation?.activeAction, 'RECORD_PAYMENT');
  assert.equal(result.requiresConfirmation, false);
  if ((result.conversationChoices?.customers?.length ?? 0) > 0) {
    assert.equal(result.conversation?.pendingQuestion, 'PICK_LIST');
    assert.equal(result.needsClarification, true);
    assert.ok(result.conversation?.missingSlots.includes('customerName'));
    assert.match(result.clarificationQuestion || '', /pending|baaki|payment|customer/i);
  } else {
    assert.equal(result.conversation?.conversationStatus, 'ANSWERED');
    assert.match(result.clarificationQuestion || result.assistantReply, /nobody|kisi ka payment baaki nahi|नहीं है/i);
  }
});

test('Rajesh followed by 500 rupees completes the payment slots', async () => {
  rajesh(['AC Repair']);
  const before = paymentCount();
  const started = await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' });
  const named = await interpretVoiceCommand('Rajesh', { conversation: started.conversation });
  assert.equal(named.conversation?.collectedSlots.customerName, 'Rajesh');
  assert.equal(named.conversation?.pendingQuestion, 'AMOUNT');
  assert.match(named.clarificationQuestion || '', /kitna|how much|amount/i);
  assert.equal(named.requiresConfirmation, false);

  const paid = await interpretVoiceCommand('500 rupees', { conversation: named.conversation });
  assert.equal(paid.intent, 'RECORD_PAYMENT');
  assert.equal(paid.requiresConfirmation, true);
  assert.equal(paid.needsClarification, false);
  assert.equal(paid.extracted.paymentAmount, 500);
  assert.equal(paid.conversation?.collectedSlots.amount, 500);
  assert.equal(paid.conversation?.collectedSlots.customerName, 'Rajesh');
  assert.equal(paid.conversation?.activeAction, 'RECORD_PAYMENT');
  assert.equal(paymentCount(), before);
});

test('tapping Check balance asks for a customer', async () => {
  const result = await interpretVoiceCommand('Check balance', { quickAction: 'CHECK_BALANCE' });
  assert.equal(result.conversation?.activeAction, 'CHECK_BALANCE');
  assert.equal(result.conversation?.pendingQuestion, 'CUSTOMER_NAME');
  assert.equal(result.needsClarification, true);
  assert.equal(result.queryResult, undefined);
  assert.equal(result.requiresConfirmation, false);
});

test('tapping Who owes money runs the read-only query', async () => {
  const jobsBefore = getDb().prepare(`SELECT COUNT(*) AS n FROM jobs`).get() as { n: number };
  const result = await interpretVoiceCommand('Who owes money?', { quickAction: 'LIST_PENDING_PAYMENTS' });
  assert.equal(result.intent, 'CHECK_PENDING_PAYMENTS');
  assert.equal(result.requiresConfirmation, false);
  assert.equal(result.needsClarification, false);
  assert.ok(result.queryResult?.answer);
  assert.equal(result.conversation?.conversationStatus, 'ANSWERED');
  const jobsAfter = getDb().prepare(`SELECT COUNT(*) AS n FROM jobs`).get() as { n: number };
  assert.equal(Number(jobsAfter.n), Number(jobsBefore.n));
});

test('cancel clears pending conversation context', async () => {
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const cancelled = await interpretVoiceCommand('cancel', { conversation: started.conversation });
  assert.equal(cancelled.conversation ?? null, null);
  assert.equal(cancelled.requiresConfirmation, false);
  assert.equal(cancelled.actionCancelled, true);
  assert.match(cancelled.assistantReply, /cancel/i);
  const later = await interpretVoiceCommand('Rajesh');
  assert.notEqual(later.intent, 'UPDATE_JOB_STATUS');
  assert.equal(later.conversation ?? null, null);
});

test('an explicit new action does not inherit the previous context', async () => {
  const { jobs } = rajesh(['AC Repair']);
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const result = await interpretVoiceCommand('Add an AC repair job for Rajesh', { conversation: started.conversation });
  assert.equal(result.intent, 'CREATE_JOB');
  assert.equal(result.conversation ?? null, null);
  assert.notEqual(result.extracted.jobStatus, 'Completed');
  assert.equal(getJobById(jobs[0].id)?.status, 'Scheduled');
});

test('cancel record payment at confirmation saves nothing', async () => {
  rajesh(['AC Repair']);
  const before = paymentCount();
  const started = await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' });
  const named = await interpretVoiceCommand('Rajesh', { conversation: started.conversation });
  const ready = await interpretVoiceCommand('500 rupees', { conversation: named.conversation });
  assert.equal(ready.requiresConfirmation, true);
  const cancelled = await interpretVoiceCommand('cancel', { conversation: ready.conversation });
  assert.equal(cancelled.actionCancelled, true);
  assert.equal(paymentCount(), before);
});

test('cancel mark complete at confirmation does not change job status', async () => {
  const { jobs } = rajesh(['AC Repair']);
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const ready = await interpretVoiceCommand('Rajesh', { conversation: started.conversation });
  assert.equal(ready.requiresConfirmation, true);
  const cancelled = await interpretVoiceCommand('cancel', { conversation: ready.conversation });
  assert.equal(cancelled.actionCancelled, true);
  assert.equal(getJobById(jobs[0].id)?.status, 'Scheduled');
});

test('spoken cancel the job or isko cancel karo ends the quick action', async () => {
  const started = await interpretVoiceCommand('Add a job', { quickAction: 'CREATE_JOB' });
  assert.equal(started.conversation?.activeAction, 'CREATE_JOB');
  const byJob = await interpretVoiceCommand('cancel the job', { conversation: started.conversation });
  assert.equal(byJob.actionCancelled, true);
  const restarted = await interpretVoiceCommand('Add a job', { quickAction: 'CREATE_JOB' });
  const byHinglish = await interpretVoiceCommand('isko cancel karo', { conversation: restarted.conversation });
  assert.equal(byHinglish.actionCancelled, true);
});

test('cancel add job quick action then start payment is a fresh flow', async () => {
  const started = await interpretVoiceCommand('Add a job', { quickAction: 'CREATE_JOB' });
  assert.ok(started.conversation?.activeAction === 'CREATE_JOB');
  const cancelled = await interpretVoiceCommand('cancel', { conversation: started.conversation });
  assert.equal(cancelled.actionCancelled, true);
  const payment = await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' });
  assert.equal(payment.conversation?.activeAction, 'RECORD_PAYMENT');
  assert.notEqual(payment.conversation?.activeAction, 'CREATE_JOB');
});

test('an expired conversation cannot execute', async () => {
  const { jobs } = rajesh(['AC Repair']);
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const expired = expireVoiceConversation(started.conversation!);
  const result = await interpretVoiceCommand('Rajesh', { conversation: expired });
  assert.equal(result.requiresConfirmation, false);
  assert.equal(result.updateDraft, undefined);
  assert.equal(result.conversation ?? null, null);
  assert.match(result.assistantReply, /expire/i);
  assert.equal(getJobById(jobs[0].id)?.status, 'Scheduled');
});

test('signed confirmation and duplicate protection stay intact', async () => {
  const { customer, jobs } = rajesh(['AC Repair']);
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const ready = await interpretVoiceCommand('Rajesh', { conversation: started.conversation });
  assert.equal(ready.updateDraft?.field, 'status');
  assert.equal(ready.updateDraft?.jobId, jobs[0].id);
  assert.equal(ready.updateDraft?.customerId, customer.id);
  assert.equal(getJobById(jobs[0].id)?.status, 'Scheduled');
  assert.ok(ready.updateDraft?.signature);

  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_STATUS',
        transcript: 'Rajesh',
        idempotency_key: 'status-1',
        extracted: ready.extracted,
        updateDraft: ready.updateDraft,
      }),
    });
    assert.equal(saved.status, 200);
    assert.equal(getJobById(jobs[0].id)?.status, 'Completed');
    const savedAt = getJobById(jobs[0].id)?.updated_at;

    const again = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_STATUS',
        idempotency_key: 'status-1',
        extracted: ready.extracted,
        updateDraft: ready.updateDraft,
      }),
    });
    assert.equal(again.status, 200);
    const dup = (await again.json()) as { duplicate: boolean };
    assert.equal(dup.duplicate, true);
    assert.equal(getJobById(jobs[0].id)?.updated_at, savedAt);

    const second = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_STATUS',
        idempotency_key: 'status-2',
        extracted: ready.extracted,
        updateDraft: ready.updateDraft,
      }),
    });
    assert.equal(second.status, 409);

    const extra = createJob({
      customer_id: customer.id,
      service_type: 'Fridge Repair',
      appointment_at: '2026-12-11T11:00:00+05:30',
      estimated_cost: 800,
      status: 'Scheduled',
    });
    const estimate = interpretDeterministically('Change the estimate to 2500', { activeJobId: extra.id });
    assert.equal(estimate.intent, 'UPDATE_JOB_FIELD');
    assert.equal(estimate.requiresConfirmation, true);
    assert.equal(estimate.updateDraft?.field, 'estimate');
    assert.equal(estimate.updateDraft?.proposedValue, '2500');
    assert.equal(getJobById(extra.id)?.estimated_cost, 800);

    const savedEstimate = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        transcript: 'Change the estimate to 2500',
        idempotency_key: 'est-1',
        extracted: estimate.extracted,
        updateDraft: estimate.updateDraft,
      }),
    });
    assert.equal(savedEstimate.status, 200);
    assert.equal(getJobById(extra.id)?.estimated_cost, 2500);
    const estimateAgain = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        idempotency_key: 'est-2',
        extracted: estimate.extracted,
        updateDraft: estimate.updateDraft,
      }),
    });
    assert.equal(estimateAgain.status, 409);
    assert.equal(getJobById(extra.id)?.estimated_cost, 2500);
  } finally {
    await api.close();
  }
});
