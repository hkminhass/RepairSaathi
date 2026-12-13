import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-regress-'));
process.env.DB_PATH = path.join(tmpDir, 'regress.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretVoiceCommand, interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { createCustomer, createJob, getJobById, listCustomers, resetDemoData } = await import('../src/services/businessService.ts');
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

function addCustomer(name: string, phone: string) {
  return createCustomer({ name, phone, address: 'Lane 1' });
}

function addJob(customerId: number, service: string, status: 'Scheduled' | 'Completed' | 'In Progress', estimate = 1500) {
  return createJob({
    customer_id: customerId,
    service_type: service,
    appointment_at: '2026-12-09T10:00:00.000+05:30',
    estimated_cost: estimate,
    status,
  });
}

function counts() {
  const jobs = getDb().prepare(`SELECT COUNT(*) AS n FROM jobs`).get() as { n: number };
  const customers = getDb().prepare(`SELECT COUNT(*) AS n FROM customers`).get() as { n: number };
  const payments = getDb().prepare(`SELECT COUNT(*) AS n FROM payments`).get() as { n: number };
  return { jobs: Number(jobs.n), customers: Number(customers.n), payments: Number(payments.n) };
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
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test('customer matching uses one confident name and asks when several match', async () => {
  const priya = addCustomer('Farida Sheikh', '9000000001');
  addJob(priya.id, 'Washing Machine Repair', 'In Progress', 1200);
  const exact = await interpretVoiceCommand('Farida Sheikh', {
    conversation: (await interpretVoiceCommand('Check balance', { quickAction: 'CHECK_BALANCE' })).conversation,
  });
  assert.match(exact.queryResult?.answer || '', /Farida Sheikh/);
  assert.match(exact.queryResult?.answer || '', /1,200|1200/);
  assert.equal(exact.extracted.customerId ?? (exact.queryResult?.data as { customer?: { id: number } })?.customer?.id, priya.id);

  const started = await interpretVoiceCommand('Check balance', { quickAction: 'CHECK_BALANCE' });
  const firstName = await interpretVoiceCommand('Farida', { conversation: started.conversation });
  assert.match(firstName.queryResult?.answer || '', /Farida Sheikh/);
  assert.equal(firstName.needsClarification, false);

  const rahulA = addCustomer('Rahul Sharma', '9000000002');
  const rahulB = addCustomer('Rahul Patil', '9000000003');
  addJob(rahulA.id, 'AC Repair', 'Scheduled', 1000);
  addJob(rahulB.id, 'TV Repair', 'Scheduled', 900);
  const mark = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const ambiguous = await interpretVoiceCommand('Rahul', { conversation: mark.conversation });
  assert.equal(ambiguous.requiresConfirmation, false);
  assert.equal(ambiguous.needsClarification, true);
  assert.equal(ambiguous.updateDraft, undefined);
  assert.ok(
    ambiguous.needsClarification &&
      (ambiguous.conversation?.pendingQuestion === 'JOB' ||
        (ambiguous.ambiguousCustomers?.length ?? 0) >= 2 ||
        /kai customers|more than one|कई|job/i.test(ambiguous.clarificationQuestion || '')),
  );

  const anitha = interpretDeterministically('Anitha ka kaam complete kar do');
  assert.notEqual(anitha.extracted.customerId, priya.id);
  assert.equal(anitha.requiresConfirmation, false);

  const unknown = await interpretVoiceCommand('Zzqunknown', { conversation: mark.conversation });
  assert.equal(unknown.requiresConfirmation, false);
  assert.match(unknown.clarificationQuestion || unknown.assistantReply, /list|not on|aaj ki list/i);
  assert.equal(listCustomers().some((c) => c.name === 'Zubin'), false);
});

test('job matching prefers the one open job and asks when several are open', async () => {
  const customer = addCustomer('Meera Shah', '9000000010');
  const open = addJob(customer.id, 'AC Repair', 'Scheduled');
  addJob(customer.id, 'TV Repair', 'Completed');
  const one = await interpretVoiceCommand('Meera', {
    conversation: (await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' })).conversation,
  });
  assert.equal(one.requiresConfirmation, true);
  assert.equal(one.extracted.jobId, open.id);
  assert.equal(getJobById(open.id)?.status, 'Scheduled');

  const second = addJob(customer.id, 'Fridge Repair', 'In Progress');
  const many = await interpretVoiceCommand('Meera', {
    conversation: (await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' })).conversation,
  });
  assert.equal(many.requiresConfirmation, false);
  assert.equal(many.conversation?.pendingQuestion, 'JOB');
  assert.match(many.clarificationQuestion || '', /AC Repair/);
  assert.match(many.clarificationQuestion || '', /Fridge Repair/);
  assert.doesNotMatch(many.clarificationQuestion || '', /TV Repair/);

  const chosen = await interpretVoiceCommand('Fridge repair', { conversation: many.conversation });
  assert.equal(chosen.extracted.jobId, second.id);
  assert.equal(getJobById(open.id)?.status, 'Scheduled');
  assert.equal(getJobById(second.id)?.status, 'In Progress');

  const noneCustomer = addCustomer('Kabir Das', '9000000011');
  const none = await interpretVoiceCommand('Kabir', {
    conversation: (await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' })).conversation,
  });
  assert.equal(none.requiresConfirmation, false);
  assert.match(none.clarificationQuestion || none.assistantReply, /Kabir|job|kaam/i);
  assert.equal(listCustomers().find((c) => c.id === noneCustomer.id)?.name, 'Kabir Das');
});

test('check balance returns a displayable answer and does not write', async () => {
  const customer = addCustomer('Farhan Qureshi', '9000000020');
  addJob(customer.id, 'Refrigerator Cooling Check', 'Scheduled', 950);
  const before = counts();
  const started = await interpretVoiceCommand('Check balance', { quickAction: 'CHECK_BALANCE' });
  assert.equal(started.conversation?.pendingQuestion, 'CUSTOMER_NAME');
  assert.match(started.clarificationQuestion || '', /customer|balance|kis/i);
  const answered = await interpretVoiceCommand('Farhan', { conversation: started.conversation });
  assert.equal(answered.intent, 'CHECK_PENDING_PAYMENTS');
  assert.equal(answered.requiresConfirmation, false);
  assert.equal(answered.conversation?.conversationStatus, 'ANSWERED');
  assert.ok(answered.queryResult?.answer);
  assert.equal(answered.assistantReply, answered.queryResult?.answer);
  assert.match(answered.queryResult?.answer || '', /Farhan Qureshi/);
  assert.match(answered.queryResult?.answer || '', /950/);
  assert.equal((answered.queryResult?.data as { customer?: { name: string } })?.customer?.name, 'Farhan Qureshi');
  assert.deepEqual(counts(), before);
});

test('who owes money answers immediately and stays read-only', async () => {
  const before = counts();
  const result = await interpretVoiceCommand('Who owes money?', { quickAction: 'LIST_PENDING_PAYMENTS' });
  assert.equal(result.intent, 'CHECK_PENDING_PAYMENTS');
  assert.equal(result.needsClarification, false);
  assert.equal(result.conversation?.pendingQuestion, null);
  assert.equal(result.conversation?.conversationStatus, 'ANSWERED');
  assert.ok(result.queryResult?.answer);
  assert.equal(result.assistantReply, result.queryResult?.answer);
  const data = result.queryResult?.data as { pendingCustomersCount: number; totalPendingPayments: number; pendingCustomers: unknown[] };
  assert.equal(typeof data.pendingCustomersCount, 'number');
  assert.equal(typeof data.totalPendingPayments, 'number');
  assert.ok(Array.isArray(data.pendingCustomers));
  assert.match(result.queryResult?.answer || '', new RegExp(String(data.pendingCustomersCount)));
  assert.deepEqual(counts(), before);
});

test('explicit estimate updates ignore a millisecond timestamp and wait for confirmation', async () => {
  const anita = addCustomer('Nalini Deshmukh', '9000000030');
  const job = addJob(anita.id, 'Inverter Battery & MCB Wiring', 'Scheduled', 1800);
  const phrases = [
    'Nalini ka estimate 2500 kar do',
    'Nalini Deshmukh ka amount 2600 kar do',
    'Estimate badha kar 3000 kar do',
    'Is job ka estimate 2500 karna hai',
    'Nalini ke job ka paisa 2000 kar do',
    'Estimate 2500 kara',
    'Update Nalini estimate to 1100',
    'Change the estimate to 2500',
    'Set the job estimate to 3000',
    'Make Nalini estimate 1800',
  ];
  for (const phrase of phrases) {
    const active = /change the estimate|set the job estimate|estimate badha|estimate 2500 kara|is job ka estimate/i.test(phrase);
    const parsed = interpretDeterministically(phrase, active ? { activeJobId: job.id } : undefined);
    assert.equal(parsed.intent, 'UPDATE_JOB_FIELD', phrase);
    assert.equal(parsed.updateDraft?.field, 'estimate', phrase);
    assert.equal(parsed.requiresConfirmation, true, phrase);
    assert.equal(parsed.needsClarification, false, phrase);
    assert.equal(parsed.extracted.jobId, job.id, phrase);
    assert.notEqual(parsed.intent, 'UPDATE_JOB_APPOINTMENT', phrase);
    assert.doesNotMatch(parsed.clarificationQuestion || '', /time badalna|appointment time/i);
  }
  assert.equal(getJobById(job.id)?.estimated_cost, 1800);
  assert.equal(getJobById(job.id)?.appointment_at, '2026-12-09T10:00:00.000+05:30');

  const ready = interpretDeterministically('Nalini ka estimate 2500 kar do');
  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        transcript: 'Nalini ka estimate 2500 kar do',
        idempotency_key: 'est-regress-1',
        extracted: ready.extracted,
        updateDraft: ready.updateDraft,
      }),
    });
    assert.equal(saved.status, 200);
    assert.equal(getJobById(job.id)?.estimated_cost, 2500);
    const again = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        idempotency_key: 'est-regress-2',
        extracted: ready.extracted,
        updateDraft: ready.updateDraft,
      }),
    });
    assert.equal(again.status, 409);
    assert.equal(getJobById(job.id)?.estimated_cost, 2500);

    const wrong = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        idempotency_key: 'est-regress-3',
        extracted: { ...ready.extracted, jobId: job.id + 99 },
        updateDraft: ready.updateDraft,
      }),
    });
    assert.equal(wrong.status, 400);
  } finally {
    await api.close();
  }
});

test('appointment updates stay separate from estimate updates', () => {
  const anita = addCustomer('Nalini Deshmukh', '9000000040');
  const job = addJob(anita.id, 'Inverter Battery & MCB Wiring', 'Scheduled', 1800);
  const appointment = interpretDeterministically("Change Nalini's appointment to 5 PM");
  assert.equal(appointment.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(appointment.requiresConfirmation, true);
  assert.equal(appointment.updateDraft?.field, 'appointment');
  assert.match(appointment.extracted.appointmentAt || '', /T17:00/);
  assert.equal(getJobById(job.id)?.appointment_at, '2026-12-09T10:00:00.000+05:30');

  const ambiguous = interpretDeterministically('Nalini ka appointment kal 5 baje kar do');
  assert.equal(ambiguous.needsClarification, true);
  assert.match(ambiguous.clarificationQuestion || '', /subah|shaam|morning|evening/i);
  assert.equal(ambiguous.requiresConfirmation, false);

  const estimate = interpretDeterministically('Change Nalini estimate to 2500');
  assert.equal(estimate.intent, 'UPDATE_JOB_FIELD');
  assert.equal(estimate.updateDraft?.field, 'estimate');
  assert.equal(estimate.updateDraft?.proposedValue, '2500');

  const bare = interpretDeterministically('Make it 2500', { activeJobId: job.id });
  assert.notEqual(bare.updateDraft?.field, 'estimate');
  assert.equal(getJobById(job.id)?.estimated_cost, 1800);
});

test('cancelling one quick action does not leak into the next', async () => {
  const rajesh = addCustomer('Rajesh', '9000000050');
  addJob(rajesh.id, 'AC Repair', 'Completed', 800);
  const payment = await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' });
  const named = await interpretVoiceCommand('Rajesh', { conversation: payment.conversation });
  assert.equal(named.conversation?.collectedSlots.customerName, 'Rajesh');
  const cancelled = await interpretVoiceCommand('cancel', { conversation: named.conversation });
  assert.equal(cancelled.conversation ?? null, null);
  const balance = await interpretVoiceCommand('Check balance', { quickAction: 'CHECK_BALANCE' });
  assert.equal(balance.conversation?.activeAction, 'CHECK_BALANCE');
  assert.equal(balance.conversation?.collectedSlots.customerName, undefined);
  assert.equal(balance.conversation?.collectedSlots.amount, undefined);
  assert.equal(balance.conversation?.collectedSlots.jobId, undefined);
  assert.equal(balance.conversation?.pendingQuestion, 'CUSTOMER_NAME');
});

test('expired and tampered conversations cannot execute', async () => {
  const customer = addCustomer('Rajesh', '9000000060');
  const job = addJob(customer.id, 'AC Repair', 'Scheduled');
  const before = counts();
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const expired = await interpretVoiceCommand('Rajesh', { conversation: expireVoiceConversation(started.conversation!) });
  assert.equal(expired.requiresConfirmation, false);
  assert.equal(expired.updateDraft, undefined);
  assert.match(expired.assistantReply, /expire/i);

  const tampered = structuredClone(started.conversation!);
  tampered.collectedSlots = { customerName: 'Rajesh', customerId: customer.id, jobId: job.id };
  tampered.activeAction = 'RECORD_PAYMENT';
  const rejected = await interpretVoiceCommand('500 rupees', { conversation: tampered });
  assert.equal(rejected.requiresConfirmation, false);
  assert.equal(rejected.conversation ?? null, null);
  assert.equal(getJobById(job.id)?.status, 'Scheduled');
  assert.deepEqual(counts(), before);
});
