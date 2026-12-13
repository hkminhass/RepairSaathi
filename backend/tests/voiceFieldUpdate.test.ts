import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-field-'));
process.env.DB_PATH = path.join(tmpDir, 'field.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { createCustomer, createJob, getJobById, getCustomerById, resetDemoData, updateJob } = await import(
  '../src/services/businessService.ts'
);
const { closeDb, getDb } = await import('../src/db/database.ts');
const { issueUpdateDraft } = await import('../src/services/voiceUpdateDraft.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-11-29T10:00:00+05:30');
  resetDemoData();
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function rahulJob(phone = '9000011122') {
  const customer = createCustomer({ name: 'Rahul', phone, address: 'Lane 4' });
  const job = createJob({
    customer_id: customer.id,
    service_type: 'AC Repair',
    appointment_at: '2026-12-02T11:00:00+05:30',
    estimated_cost: 1500,
    status: 'Scheduled',
  });
  return { customer, job };
}

function draftCount(): number {
  const row = getDb().prepare(`SELECT COUNT(*) AS n FROM voice_update_drafts`).get() as { n: number };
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

test('estimate phrases propose a confirmation and do not write', () => {
  const { job, customer } = rahulJob();
  const before = getJobById(job.id)!;
  const phrases = [
    'Rahul ka estimate 2500 kar do',
    'Rahul ka estimate badha kar 3000 kar do',
    'Rahul ke AC job ka amount 2000 kar do',
    'Change the estimate to 2500',
    'Estimate 1500 se 2000 kar do',
  ];
  const expected = ['2500', '3000', '2000', '2500', '2000'];
  phrases.forEach((text, i) => {
    const parsed = interpretDeterministically(text, i >= 3 ? { activeJobId: job.id } : undefined);
    assert.equal(parsed.intent, 'UPDATE_JOB_FIELD', text);
    assert.equal(parsed.requiresConfirmation, true, text);
    assert.equal(parsed.needsClarification, false, text);
    assert.equal(parsed.extracted.jobId, job.id, text);
    assert.equal(parsed.updateDraft?.field, 'estimate', text);
    assert.equal(parsed.updateDraft?.proposedValue, expected[i], text);
    assert.equal(parsed.updateDraft?.existingValue, '1500', text);
    assert.match(parsed.assistantReply, /1500|₹1,500|1,500/);
  });
  const missing = interpretDeterministically("Update Rahul's job estimate");
  assert.equal(missing.needsClarification, true);
  assert.equal(missing.requiresConfirmation, false);
  assert.equal(missing.updateDraft, undefined);
  assert.equal(draftCount(), 0);
  const after = getJobById(job.id)!;
  assert.equal(after.estimated_cost, 1500);
  assert.equal(after.updated_at, before.updated_at);
  assert.equal(getCustomerById(customer.id)?.phone, '9000011122');
});

test('estimate saves only after confirmation, and cancel or a bad amount does not', async () => {
  const { job, customer } = rahulJob();
  const parsed = interpretDeterministically('Rahul ka estimate 2500 kar do');
  assert.equal(getJobById(job.id)?.estimated_cost, 1500);
  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        transcript: parsed.transcript,
        idempotency_key: 'est-1',
        extracted: parsed.extracted,
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(saved.status, 200);
    const body = (await saved.json()) as { job: { estimated_cost: number; service_type: string; appointment_at: string } };
    assert.equal(body.job.estimated_cost, 2500);
    const row = getJobById(job.id)!;
    assert.equal(row.estimated_cost, 2500);
    assert.equal(row.service_type, 'AC Repair');
    assert.equal(row.appointment_at, '2026-12-02T11:00:00+05:30');
    assert.equal(getCustomerById(customer.id)?.phone, '9000011122');
    assert.equal(getCustomerById(customer.id)?.address, 'Lane 4');

    const again = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        idempotency_key: 'est-1',
        extracted: parsed.extracted,
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(again.status, 200);
    const dup = (await again.json()) as { duplicate: boolean };
    assert.equal(dup.duplicate, true);
    assert.equal(getJobById(job.id)?.updated_at, row.updated_at);

    const second = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        idempotency_key: 'est-2',
        extracted: parsed.extracted,
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(second.status, 409);
    assert.equal(getJobById(job.id)?.estimated_cost, 2500);
  } finally {
    await api.close();
  }
});

test('cancelled estimate update leaves the original amount', async () => {
  const { job } = rahulJob();
  const parsed = interpretDeterministically('Change the estimate to 2500', { activeJobId: job.id });
  const api = await withServer();
  try {
    const cancel = await fetch(`${api.base}/api/voice/update-draft/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updateDraft: parsed.updateDraft }),
    });
    assert.equal(cancel.status, 200);
    const confirm = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        extracted: parsed.extracted,
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(confirm.status, 409);
    assert.equal(getJobById(job.id)?.estimated_cost, 1500);
  } finally {
    await api.close();
  }
});

test('service replacement saves one field and does not create a job', async () => {
  const { job } = rahulJob();
  const jobsBefore = getDb().prepare(`SELECT COUNT(*) AS n FROM jobs`).get() as { n: number };
  const phrases = [
    'Rahul ke AC job mein fridge repair kar do',
    'Rahul ke AC ki jagah fridge repair kar do',
    'Change the service to washing machine repair',
  ];
  for (const text of phrases) {
    resetDemoData();
    const fresh = rahulJob();
    const parsed = interpretDeterministically(
      text,
      text.startsWith('Change') ? { activeJobId: fresh.job.id } : undefined,
    );
    assert.notEqual(parsed.intent, 'CREATE_JOB', text);
    assert.equal(parsed.intent, 'UPDATE_JOB_FIELD', text);
    assert.equal(parsed.extracted.jobId, fresh.job.id, text);
    assert.equal(parsed.updateDraft?.field, 'service', text);
    assert.equal(parsed.updateDraft?.existingValue, 'AC Repair', text);
    const api = await withServer();
    try {
      const saved = await fetch(`${api.base}/api/voice/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'UPDATE_JOB_FIELD',
          extracted: parsed.extracted,
          updateDraft: parsed.updateDraft,
        }),
      });
      assert.equal(saved.status, 200, text);
      const row = getJobById(fresh.job.id)!;
      assert.equal(row.service_type, parsed.updateDraft?.proposedValue);
      assert.notEqual(row.service_type, 'AC Repair');
      assert.equal(row.estimated_cost, 1500);
      assert.equal(row.appointment_at, '2026-12-02T11:00:00+05:30');
      assert.equal(row.customer_id, fresh.customer.id);
    } finally {
      await api.close();
    }
  }
  const vague = interpretDeterministically("Update the service on Rahul's job");
  assert.equal(vague.needsClarification, true);
  assert.notEqual(vague.intent, 'CREATE_JOB');
  assert.equal(vague.updateDraft, undefined);
  const jobsAfter = getDb().prepare(`SELECT COUNT(*) AS n FROM jobs`).get() as { n: number };
  assert.equal(jobsAfter.n, jobsBefore.n);
});

test('cancelled service update keeps the old service', async () => {
  const { job } = rahulJob();
  const parsed = interpretDeterministically('Change the service to washing machine repair', { activeJobId: job.id });
  const api = await withServer();
  try {
    const cancel = await fetch(`${api.base}/api/voice/update-draft/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updateDraft: parsed.updateDraft }),
    });
    assert.equal(cancel.status, 200);
    assert.equal(getJobById(job.id)?.service_type, 'AC Repair');
    const confirm = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: 'UPDATE_JOB_FIELD', extracted: parsed.extracted, updateDraft: parsed.updateDraft }),
    });
    assert.equal(confirm.status, 409);
    assert.equal(getJobById(job.id)?.service_type, 'AC Repair');
  } finally {
    await api.close();
  }
});

test('phone update is confirmed, validated, and tied to the matched customer', async () => {
  const { job, customer } = rahulJob('9000011122');
  const missing = interpretDeterministically('Update his mobile number', { activeJobId: job.id });
  assert.equal(missing.needsClarification, true);
  assert.equal(missing.extracted.jobId, job.id);
  assert.equal(getCustomerById(customer.id)?.phone, '9000011122');

  const invalid = interpretDeterministically('Rahul ka phone number 123 kar do');
  assert.equal(invalid.needsClarification, true);
  assert.equal(invalid.requiresConfirmation, false);

  const parsed = interpretDeterministically('Rahul ka phone number 9876543210 kar do');
  assert.equal(parsed.intent, 'UPDATE_JOB_FIELD');
  assert.equal(parsed.updateDraft?.field, 'phone');
  assert.equal(parsed.updateDraft?.customerId, customer.id);
  assert.equal(parsed.updateDraft?.jobId, job.id);
  assert.match(parsed.assistantReply, /••••/);
  assert.equal(getCustomerById(customer.id)?.phone, '9000011122');

  const english = interpretDeterministically("Change Rahul's phone number to 9876543210");
  assert.equal(english.updateDraft?.proposedValue.replace(/\D/g, ''), '9876543210');

  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        extracted: parsed.extracted,
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(saved.status, 200);
    const person = getCustomerById(customer.id)!;
    assert.equal(person.phone.replace(/\s+/g, ' '), '9876543210');
    assert.equal(person.name, 'Rahul');
    assert.equal(person.address, 'Lane 4');
    assert.equal(getJobById(job.id)?.estimated_cost, 1500);
    assert.equal(getJobById(job.id)?.service_type, 'AC Repair');
  } finally {
    await api.close();
  }
});

test('cancelled phone update leaves the old number', async () => {
  const { customer } = rahulJob();
  const parsed = interpretDeterministically('Change Rahul\'s phone number to 9876543210');
  const api = await withServer();
  try {
    const cancel = await fetch(`${api.base}/api/voice/update-draft/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updateDraft: parsed.updateDraft }),
    });
    assert.equal(cancel.status, 200);
    const confirm = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: 'UPDATE_JOB_FIELD', extracted: parsed.extracted, updateDraft: parsed.updateDraft }),
    });
    assert.equal(confirm.status, 409);
    assert.equal(getCustomerById(customer.id)?.phone, '9000011122');
  } finally {
    await api.close();
  }
});

test('appointment confirmation and cancellation still persist only after confirm', async () => {
  const { job } = rahulJob();
  const ambiguous = interpretDeterministically('Rahul ka time 5 baje kar do');
  assert.equal(ambiguous.requiresConfirmation, false);
  assert.match(ambiguous.clarificationQuestion || '', /subah 5 baje ya shaam 5 baje/i);
  assert.equal(getJobById(job.id)?.appointment_at, '2026-12-02T11:00:00+05:30');

  const parsed = interpretDeterministically('Rahul ka time change karke 5 pm kar do');
  assert.equal(parsed.requiresConfirmation, true);
  assert.equal(parsed.updateDraft?.field, 'appointment');
  assert.equal(parsed.updateDraft?.existingValue, '2026-12-02T11:00:00+05:30');
  const api = await withServer();
  try {
    const saved = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_APPOINTMENT',
        extracted: parsed.extracted,
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(saved.status, 200);
    assert.equal(getJobById(job.id)?.appointment_at, parsed.extracted.appointmentAt);
    assert.equal(getJobById(job.id)?.estimated_cost, 1500);
  } finally {
    await api.close();
  }

  resetDemoData();
  const fresh = rahulJob();
  const pending = interpretDeterministically('Rahul ka time change karke 5 pm kar do');
  const api2 = await withServer();
  try {
    const cancel = await fetch(`${api2.base}/api/voice/update-draft/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updateDraft: pending.updateDraft }),
    });
    assert.equal(cancel.status, 200);
    const confirm = await fetch(`${api2.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_APPOINTMENT',
        extracted: pending.extracted,
        updateDraft: pending.updateDraft,
      }),
    });
    assert.equal(confirm.status, 409);
    assert.equal(getJobById(fresh.job.id)?.appointment_at, '2026-12-02T11:00:00+05:30');
  } finally {
    await api2.close();
  }
});

test('draft safeguards reject the wrong job, a stale record, a bad signature, and an unknown job', async () => {
  const { job } = rahulJob();
  const other = createCustomer({ name: 'Meera', phone: '9111122233', address: 'Other' });
  const otherJob = createJob({
    customer_id: other.id,
    service_type: 'TV Repair',
    appointment_at: '2026-12-03T11:00:00+05:30',
    estimated_cost: 800,
    status: 'Scheduled',
  });
  const parsed = interpretDeterministically('Rahul ka estimate 2500 kar do');
  const api = await withServer();
  try {
    const swapped = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        extracted: { ...parsed.extracted, jobId: otherJob.id },
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(swapped.status, 400);
    assert.equal(getJobById(job.id)?.estimated_cost, 1500);
    assert.equal(getJobById(otherJob.id)?.estimated_cost, 800);

    updateJob(job.id, { estimated_cost: 1800 });
    const stale = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        extracted: parsed.extracted,
        updateDraft: parsed.updateDraft,
      }),
    });
    assert.equal(stale.status, 409);
    assert.equal(getJobById(job.id)?.estimated_cost, 1800);

    const forged = {
      ...parsed.updateDraft!,
      proposedValue: '9999',
    };
    const badSig = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        extracted: { ...parsed.extracted, jobId: job.id, estimatedCost: 9999 },
        updateDraft: forged,
      }),
    });
    assert.equal(badSig.status, 400);
    assert.equal(getJobById(job.id)?.estimated_cost, 1800);

    const expired = issueUpdateDraft({
      action: 'UPDATE_JOB_FIELD',
      jobId: job.id,
      customerId: job.customer_id,
      field: 'estimate',
      existingValue: '1800',
      proposedValue: '2500',
      recordUpdatedAt: getJobById(job.id)!.updated_at,
      displayExisting: '1800',
      displayProposed: '2500',
      ttlMs: -1000,
    });
    const expiredRes = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        extracted: { jobId: job.id, estimatedCost: 2500 },
        updateDraft: expired,
      }),
    });
    assert.equal(expiredRes.status, 400);
    assert.equal(getJobById(job.id)?.estimated_cost, 1800);

    const missingJob = issueUpdateDraft({
      action: 'UPDATE_JOB_FIELD',
      jobId: 999999,
      customerId: job.customer_id,
      field: 'estimate',
      existingValue: '0',
      proposedValue: '10',
      recordUpdatedAt: 'missing',
      displayExisting: '0',
      displayProposed: '10',
    });
    const missingRes = await fetch(`${api.base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_FIELD',
        extracted: { jobId: 999999, estimatedCost: 10 },
        updateDraft: missingJob,
      }),
    });
    assert.equal(missingRes.status, 404);
  } finally {
    await api.close();
  }
});
