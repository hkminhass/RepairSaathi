import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-lists-'));
process.env.DB_PATH = path.join(tmpDir, 'lists.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretVoiceCommand } = await import('../src/services/voiceNlp.ts');
const { createCustomer, createJob, getJobById, resetDemoData, updateJob } = await import('../src/services/businessService.ts');
const { closeDb, getDb } = await import('../src/db/database.ts');
const {
  listTodayCompletableJobs,
  listOutstandingCustomerChoices,
} = await import('../src/services/voiceQuickActionLists.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-12-09T01:00:00+05:30');
  resetDemoData();
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function todayAt(hour: number) {
  return `2026-12-09T${String(hour).padStart(2, '0')}:00:00+05:30`;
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

test('today list excludes completed jobs and non-today appointments', () => {
  const c = createCustomer({ name: 'Tara Singh', phone: '9000000101', address: 'Ln 1' });
  const open = createJob({ customer_id: c.id, service_type: 'AC Repair', appointment_at: todayAt(10), estimated_cost: 1200, status: 'Scheduled' });
  createJob({ customer_id: c.id, service_type: 'Done Job', appointment_at: todayAt(14), estimated_cost: 900, status: 'Completed' });
  createJob({ customer_id: c.id, service_type: 'Tomorrow Job', appointment_at: '2026-12-10T10:00:00+05:30', estimated_cost: 800, status: 'Scheduled' });
  const ids = listTodayCompletableJobs().map((j) => j.jobId);
  assert.ok(ids.includes(open.id));
  assert.equal(ids.length, 1);
});

test('mark complete returns dynamic list and tap selection confirms one job', async () => {
  const c = createCustomer({ name: 'Nina Rao', phone: '9000000102', address: 'Ln 2' });
  const job = createJob({ customer_id: c.id, service_type: 'Fridge Repair', appointment_at: todayAt(12), estimated_cost: 1500, status: 'In Progress' });
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  assert.equal(started.conversation?.pendingQuestion, 'PICK_LIST');
  assert.ok((started.conversationChoices?.jobs?.length ?? 0) >= 1);
  assert.ok(started.conversationChoices?.jobs?.some((row) => row.jobId === job.id));
  const selected = await interpretVoiceCommand('selection', {
    conversation: started.conversation,
    conversationSelection: { jobId: job.id },
  });
  assert.equal(selected.requiresConfirmation, true);
  assert.equal(selected.extracted.jobId, job.id);
  assert.equal(selected.updateDraft?.field, 'status');
  assert.equal(getJobById(job.id)?.status, 'In Progress');
});

test('mark complete voice name picks job and duplicate first names clarify', async () => {
  const a = createCustomer({ name: 'Ravi Sharma', phone: '9000000103', address: 'A' });
  const b = createCustomer({ name: 'Ravi Patil', phone: '9000000104', address: 'B' });
  const ja = createJob({ customer_id: a.id, service_type: 'TV Repair', appointment_at: todayAt(9), estimated_cost: 1000, status: 'Scheduled' });
  createJob({ customer_id: b.id, service_type: 'Mixer Repair', appointment_at: todayAt(15), estimated_cost: 700, status: 'Scheduled' });
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const ravi = await interpretVoiceCommand('Ravi', { conversation: started.conversation });
  assert.equal(ravi.needsClarification, true);
  assert.ok(ravi.conversation?.pendingQuestion === 'JOB' || ravi.conversation?.pendingQuestion === 'PICK_LIST');
  assert.match(ravi.clarificationQuestion || '', /TV|Mixer|Ravi|job|list/i);
  const full = await interpretVoiceCommand('Ravi Sharma', { conversation: started.conversation });
  assert.equal(full.extracted.jobId, ja.id);
  assert.equal(full.requiresConfirmation, true);
});

test('mark complete unknown name stays on list', async () => {
  const c = createCustomer({ name: 'Kiran Mehta', phone: '9000000105', address: 'Ln' });
  createJob({ customer_id: c.id, service_type: 'AC Repair', appointment_at: todayAt(11), estimated_cost: 1100, status: 'Scheduled' });
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const miss = await interpretVoiceCommand('Zzqunknown', { conversation: started.conversation });
  assert.ok(miss.needsClarification || miss.conversation?.pendingQuestion === 'PICK_LIST');
  assert.equal(miss.conversation?.pendingQuestion, 'PICK_LIST');
  assert.match(miss.clarificationQuestion || '', /list|not on|aaj ki list/i);
});

test('record payment lists outstanding balances sorted high to low', async () => {
  const high = createCustomer({ name: 'High Bal', phone: '9000000201', address: 'x' });
  const low = createCustomer({ name: 'Low Bal', phone: '9000000202', address: 'y' });
  createJob({ customer_id: high.id, service_type: 'AC', appointment_at: todayAt(10), estimated_cost: 5000, status: 'Completed' });
  createJob({ customer_id: low.id, service_type: 'TV', appointment_at: todayAt(10), estimated_cost: 500, status: 'Completed' });
  const rows = listOutstandingCustomerChoices();
  const highRow = rows.find((r) => r.customerId === high.id);
  const lowRow = rows.find((r) => r.customerId === low.id);
  assert.ok(highRow && lowRow);
  assert.ok(highRow.outstandingBalance > lowRow.outstandingBalance);
  const idxHigh = rows.findIndex((r) => r.customerId === high.id);
  const idxLow = rows.findIndex((r) => r.customerId === low.id);
  assert.ok(idxHigh < idxLow);
});

test('record payment tap then amount confirms with refreshed balance', async () => {
  const c = createCustomer({ name: 'Pay Test', phone: '9000000203', address: 'z' });
  createJob({ customer_id: c.id, service_type: 'Washer', appointment_at: todayAt(10), estimated_cost: 2000, status: 'Completed' });
  const started = await interpretVoiceCommand('Record payment', { quickAction: 'RECORD_PAYMENT' });
  assert.equal(started.conversation?.pendingQuestion, 'PICK_LIST');
  const picked = await interpretVoiceCommand('selection', {
    conversation: started.conversation,
    conversationSelection: { customerId: c.id },
  });
  assert.equal(picked.conversation?.pendingQuestion, 'AMOUNT');
  const ready = await interpretVoiceCommand('500 rupees', { conversation: picked.conversation });
  assert.equal(ready.requiresConfirmation, true);
  assert.equal(ready.extracted.paymentAmount, 500);
  assert.equal(ready.extracted.customerId, c.id);
  const before = getDb().prepare(`SELECT COUNT(*) AS n FROM payments`).get() as { n: number };
  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'RECORD_PAYMENT',
        idempotency_key: 'pay-list-1',
        extracted: ready.extracted,
      }),
    });
    assert.equal(saved.status, 201);
    const again = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'RECORD_PAYMENT',
        idempotency_key: 'pay-list-1',
        extracted: ready.extracted,
      }),
    });
    assert.ok(again.status === 200 || again.status === 201);
    const afterFirst = Number((getDb().prepare(`SELECT COUNT(*) AS n FROM payments`).get() as { n: number }).n);
    assert.equal(afterFirst, Number(before.n) + 1);
    const afterDup = Number((getDb().prepare(`SELECT COUNT(*) AS n FROM payments`).get() as { n: number }).n);
    assert.equal(afterDup, afterFirst);
  } finally {
    await api.close();
  }
});

test('tampered job id in list selection is rejected', async () => {
  const c = createCustomer({ name: 'Safe User', phone: '9000000301', address: 's' });
  const job = createJob({ customer_id: c.id, service_type: 'AC', appointment_at: todayAt(10), estimated_cost: 900, status: 'Scheduled' });
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const bad = await interpretVoiceCommand('selection', {
    conversation: started.conversation,
    conversationSelection: { jobId: job.id + 999 },
  });
  assert.equal(bad.conversation ?? null, null);
  assert.match(bad.assistantReply, /expire/i);
});

test('job completed after list still blocked at confirmation draft', async () => {
  const c = createCustomer({ name: 'Stale Job', phone: '9000000302', address: 's' });
  const job = createJob({ customer_id: c.id, service_type: 'AC', appointment_at: todayAt(10), estimated_cost: 900, status: 'Scheduled' });
  const started = await interpretVoiceCommand('Mark complete', { quickAction: 'MARK_JOB_COMPLETE' });
  const picked = await interpretVoiceCommand('selection', {
    conversation: started.conversation,
    conversationSelection: { jobId: job.id },
  });
  updateJob(job.id, { status: 'Completed' });
  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_STATUS',
        idempotency_key: 'stale-status-1',
        extracted: picked.extracted,
        updateDraft: picked.updateDraft,
      }),
    });
    assert.ok(saved.status >= 400);
  } finally {
    await api.close();
  }
});