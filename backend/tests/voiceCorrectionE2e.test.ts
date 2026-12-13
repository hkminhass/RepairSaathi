import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-corr-e2e-'));
process.env.DB_PATH = path.join(tmpDir, 'e2e.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretVoiceCommand, interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { cancelUpdateDraft } = await import('../src/services/voiceUpdateDraft.ts');
const {
  createCustomer,
  createJob,
  getJobById,
  resetDemoData,
} = await import('../src/services/businessService.ts');
const { closeDb, getDb } = await import('../src/db/database.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-11-29T10:00:00+05:30');
  resetDemoData();
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function withServer(): Promise<{ base: string; close: () => Promise<void> }> {
  const { createApp } = await import('../src/index.ts');
  const server = await new Promise<Server>((resolve) => {
    const app = createApp();
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function readyCreateJobConversation() {
  let conv = (await interpretVoiceCommand('', { quickAction: 'CREATE_JOB' })).conversation!;
  let step = await interpretVoiceCommand('Zeldaq', { conversation: conv });
  conv = step.conversation!;
  step = await interpretVoiceCommand('AC repair', { conversation: conv });
  conv = step.conversation!;
  step = await interpretVoiceCommand('today at 5 pm', { conversation: conv });
  conv = step.conversation!;
  step = await interpretVoiceCommand('150', { conversation: conv });
  assert.equal(step.conversation?.conversationStatus, 'READY');
  assert.equal(step.conversation?.collectedSlots.customerName, 'Zeldaq');
  assert.equal(step.conversation?.collectedSlots.service, 'AC Repair');
  return step;
}

test('READY create-job corrections chain without losing other slots', async () => {
  const ready = await readyCreateJobConversation();
  const conv = ready.conversation!;
  const first = await interpretVoiceCommand('no make it 1500', { conversation: conv });
  assert.equal(first.conversation?.collectedSlots.estimatedCost, 1500);
  assert.equal(first.conversation?.collectedSlots.customerName, 'Zeldaq');
  assert.equal(first.conversation?.collectedSlots.service, 'AC Repair');

  const second = await interpretVoiceCommand('not 1500, 1800', { conversation: first.conversation });
  assert.equal(second.conversation?.collectedSlots.estimatedCost, 1800);
  assert.equal(second.conversation?.collectedSlots.customerName, 'Zeldaq');
});

test('READY payment quick action corrects amount before confirm', async () => {
  const c = createCustomer({ name: 'Pay E2e', phone: '9000000777', address: 'z' });
  createJob({
    customer_id: c.id,
    service_type: 'Washer',
    appointment_at: '2026-11-29T10:00:00+05:30',
    estimated_cost: 2000,
    status: 'Completed',
  });
  const started = await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' });
  const picked = await interpretVoiceCommand('selection', {
    conversation: started.conversation,
    conversationSelection: { customerId: c.id },
  });
  const misheard = await interpretVoiceCommand('500 rupees', { conversation: picked.conversation });
  assert.equal(misheard.conversation?.conversationStatus, 'READY');
  assert.equal(misheard.conversation?.collectedSlots.amount, 500);

  const fixed = await interpretVoiceCommand('not 500, 5000', { conversation: misheard.conversation });
  assert.equal(fixed.conversation?.collectedSlots.amount, 5000);
  assert.equal(fixed.conversation?.collectedSlots.customerName, 'Pay E2e');
});

test('quick action accepts name and appointment in one utterance', async () => {
  const started = (await interpretVoiceCommand('', { quickAction: 'CREATE_JOB' })).conversation!;
  const step = await interpretVoiceCommand('The name is Zeldaq, appointment is today at 5 PM', { conversation: started });
  assert.equal(step.conversation?.collectedSlots.customerName, 'Zeldaq');
  assert.ok(step.conversation?.collectedSlots.appointmentPhrase?.includes('5'));
});

test('typed and spoken corrections hit the same interpret path', async () => {
  const ready = await readyCreateJobConversation();
  const a = await interpretVoiceCommand('No, make it 1500', { conversation: ready.conversation });
  const b = await interpretVoiceCommand('no make it 1500', { conversation: ready.conversation });
  assert.equal(a.conversation?.collectedSlots.estimatedCost, b.conversation?.collectedSlots.estimatedCost);
});

test('revise then confirm executes once with fresh draft', async () => {
  const customer = createCustomer({ name: 'Revise Co', phone: '9000000888', address: 'r' });
  const job = createJob({
    customer_id: customer.id,
    service_type: 'AC Repair',
    appointment_at: '2026-12-02T11:00:00+05:30',
    estimated_cost: 800,
    status: 'Scheduled',
  });
  const initial = interpretDeterministically('Change the estimate to 2', { activeJobId: job.id });
  assert.equal(initial.updateDraft?.proposedValue, '2');

  const revised = await interpretVoiceCommand('No, I said 2000', {
    confirmationRevision: {
      intent: initial.intent,
      extracted: initial.extracted,
      updateDraft: initial.updateDraft,
    },
  });
  assert.equal(revised.updateDraft?.proposedValue, '2000');
  assert.notEqual(revised.updateDraft?.signature, initial.updateDraft?.signature);

  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        transcript: 'No, I said 2000',
        idempotency_key: 'revise-est-1',
        extracted: revised.extracted,
        updateDraft: revised.updateDraft,
      }),
    });
    assert.equal(saved.status, 200);
    assert.equal(getJobById(job.id)?.estimated_cost, 2000);

    const dup = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        idempotency_key: 'revise-est-1',
        extracted: revised.extracted,
        updateDraft: revised.updateDraft,
      }),
    });
    assert.equal(dup.status, 200);
    const dupBody = (await dup.json()) as { duplicate?: boolean };
    assert.equal(dupBody.duplicate, true);
    assert.equal(getJobById(job.id)?.estimated_cost, 2000);

    const stale = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        idempotency_key: 'revise-est-stale',
        extracted: initial.extracted,
        updateDraft: initial.updateDraft,
      }),
    });
    assert.equal(stale.status, 409);
    assert.equal(getJobById(job.id)?.estimated_cost, 2000);
  } finally {
    await api.close();
  }
});

test('cancel revised draft does not persist estimate change', () => {
  const customer = createCustomer({ name: 'Cancel Co', phone: '9000000999', address: 'c' });
  const job = createJob({
    customer_id: customer.id,
    service_type: 'Fridge',
    appointment_at: '2026-12-02T11:00:00+05:30',
    estimated_cost: 600,
    status: 'Scheduled',
  });
  const initial = interpretDeterministically('Change the estimate to 2', { activeJobId: job.id });
  const revised = interpretDeterministically('Change the estimate to 9000', { activeJobId: job.id });
  assert.ok(revised.updateDraft);
  cancelUpdateDraft(revised.updateDraft!);
  assert.equal(getJobById(job.id)?.estimated_cost, 600);
  const again = cancelUpdateDraft(revised.updateDraft!);
  assert.match(again.message, /cancelled/i);
  assert.equal(getJobById(job.id)?.estimated_cost, 600);
  assert.ok(initial.updateDraft);
});

test('job draft multi-field and consecutive review corrections preserve fields', async () => {
  const step1 = await interpretVoiceCommand('add AC repair job');
  assert.ok(step1.jobDraft);
  const step2 = await interpretVoiceCommand('name is Nemoq and estimate 1200', { jobDraft: step1.jobDraft });
  assert.equal(step2.extracted.customerName, 'Nemoq');
  assert.equal(step2.extracted.estimatedCost, 1200);

  let draft = step2.jobDraft ?? step1.jobDraft;
  while (draft && (draft.missingFields?.length ?? 0) > 0) {
    const miss = draft.missingFields[0];
    const fill =
      miss === 'appointmentAt'
        ? 'appointment today at 5 PM'
        : miss === 'phone'
          ? 'phone 9876543210'
          : miss === 'customerName'
            ? 'name is Nemoq'
            : 'skip estimate';
    const next = await interpretVoiceCommand(fill, { jobDraft: draft });
    draft = next.jobDraft ?? draft;
    if ((next.jobDraft?.missingFields?.length ?? 1) === 0) break;
  }
  assert.ok(draft);
  assert.equal(draft!.missingFields.length, 0);

  const revEst = await interpretVoiceCommand('change estimate to 1400', { jobDraft: draft });
  assert.equal(revEst.extracted.estimatedCost, 1400);
  assert.equal(revEst.extracted.customerName, 'Nemoq');

  const revBoth = await interpretVoiceCommand('appointment today at 6 PM and estimate 1500', {
    jobDraft: revEst.jobDraft ?? draft,
  });
  assert.equal(revBoth.extracted.estimatedCost, 1500);
  assert.equal(revBoth.extracted.customerName, 'Nemoq');
  assert.ok(revBoth.extracted.appointmentAt);
});

test('ambiguous estimate amount during quick action asks to clarify', async () => {
  const c = createCustomer({ name: 'Ambig Pay', phone: '9000000666', address: 'a' });
  createJob({
    customer_id: c.id,
    service_type: 'Fan',
    appointment_at: '2026-11-29T10:00:00+05:30',
    estimated_cost: 400,
    status: 'Completed',
  });
  const started = (await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' })).conversation!;
  assert.ok(started.allowedCustomerIds?.includes(c.id));
  const picked = await interpretVoiceCommand('selection', {
    conversation: started,
    conversationSelection: { customerId: c.id },
  });
  assert.equal(picked.conversation?.pendingQuestion, 'AMOUNT');
  const paymentsBefore = (getDb().prepare(`SELECT COUNT(*) AS n FROM payments`).get() as { n: number }).n;
  const unclear = await interpretVoiceCommand('payment amount 2', { conversation: picked.conversation });
  assert.equal(unclear.needsClarification, true);
  assert.match(unclear.clarificationQuestion || unclear.assistantReply, /₹2|2|2000/);
  const paymentsAfter = (getDb().prepare(`SELECT COUNT(*) AS n FROM payments`).get() as { n: number }).n;
  assert.equal(paymentsBefore, paymentsAfter);
});