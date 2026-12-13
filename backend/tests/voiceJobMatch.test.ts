import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-jobmatch-'));
process.env.DB_PATH = path.join(tmpDir, 'jobmatch.db');

const REF = '2026-11-29T10:00:00+05:30';

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretDeterministically, interpretVoiceCommand } = await import('../src/services/voiceNlp.ts');
const { createCustomer, createJob, resetDemoData } = await import('../src/services/businessService.ts');
const { closeDb } = await import('../src/db/database.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow(REF);
  resetDemoData();
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function rahulAc(appointmentAt = '2026-12-02T16:00:00+05:30') {
  const c = createCustomer({ name: 'Rahul', phone: '90000 00001', address: 'Test' });
  const job = createJob({
    customer_id: c.id,
    service_type: 'AC Repair',
    appointment_at: appointmentAt,
    estimated_cost: 1500,
    status: 'Scheduled',
  });
  return { c, job };
}

test('existing Rahul AC + kal 5 baje kar do is an update, not a new job', () => {
  const { job } = rahulAc();
  const r = interpretDeterministically('Rahul ka AC repair kal 5 baje kar do');
  assert.notEqual(r.intent, 'CREATE_JOB');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.requiresConfirmation, false);
  assert.equal(r.needsClarification, true);
  assert.equal(r.extracted.jobId, job.id);
  assert.match(r.clarificationQuestion || '', /subah 5 baje ya shaam 5 baje/i);
  assert.notEqual(r.extracted.appointmentAt, '2026-11-30T05:00:00+05:30');
});

test('existing Rahul AC + estimate 2500 kar do is not a new job', () => {
  const { job } = rahulAc();
  const r = interpretDeterministically('Rahul ke AC job ka estimate 2500 kar do');
  assert.notEqual(r.intent, 'CREATE_JOB');
  assert.equal(r.extracted.jobId, job.id);
  assert.equal(r.extracted.estimatedCost, 2500);
  assert.equal(r.requiresConfirmation, true);
  assert.equal(r.needsClarification, false);
  assert.equal(r.updateDraft?.proposedValue, '2500');
});

test("existing Rahul AC + update Rahul's AC job is not a new job", () => {
  const { job } = rahulAc();
  const r = interpretDeterministically("update Rahul's AC job");
  assert.notEqual(r.intent, 'CREATE_JOB');
  assert.equal(r.needsClarification, true);
  assert.equal(r.extracted.jobId, job.id);
});

test('explicit naya job banao still creates when an open job exists', () => {
  rahulAc();
  const r = interpretDeterministically('Rahul ke liye naya AC job banao');
  assert.equal(r.intent, 'CREATE_JOB');
  assert.equal(r.extracted.customerName, 'Rahul');
  assert.match(r.extracted.service || '', /AC/i);
});

test('two matching jobs ask which job', () => {
  const { c } = rahulAc('2026-12-02T16:00:00+05:30');
  createJob({
    customer_id: c.id,
    service_type: 'AC Service',
    appointment_at: '2026-12-04T11:00:00+05:30',
    estimated_cost: 800,
    status: 'Scheduled',
  });
  const r = interpretDeterministically('Rahul ka AC 5 baje kar do');
  assert.notEqual(r.intent, 'CREATE_JOB');
  assert.equal(r.needsClarification, true);
  assert.ok(r.missingFields.includes('jobId'));
  assert.equal(r.extracted.jobId, undefined);
});

test('update with no matching job asks and does not create', () => {
  rahulAc();
  const r = interpretDeterministically('Rahul ka TV repair 5 baje kar do');
  assert.notEqual(r.intent, 'CREATE_JOB');
  assert.equal(r.needsClarification, true);
  assert.equal(r.requiresConfirmation, false);

  const missing = interpretDeterministically('Zara ka time 5 baje kar do');
  assert.notEqual(missing.intent, 'CREATE_JOB');
  assert.equal(missing.needsClarification, true);
});

test('active job id is used when the follow-up omits the customer', () => {
  const { job } = rahulAc();
  const r = interpretDeterministically('kal 5 baje kar do', { activeJobId: job.id });
  assert.notEqual(r.intent, 'CREATE_JOB');
  assert.equal(r.extracted.jobId, job.id);
  assert.equal(r.needsClarification, true);
  assert.match(r.clarificationQuestion || '', /subah 5 baje ya shaam 5 baje/i);
});

test('queries still answer instead of creating a job', () => {
  const today = interpretDeterministically('aaj ke jobs');
  assert.equal(today.intent, 'LIST_TODAYS_JOBS');
  assert.equal(today.needsClarification, false);

  const pending = interpretDeterministically('kitna baaki hai');
  assert.equal(pending.intent, 'CHECK_PENDING_PAYMENTS');
  assert.notEqual(pending.intent, 'CREATE_JOB');
});

test('create-draft follow-up still collects a missing name', async () => {
  const first = await interpretVoiceCommand('TV repair kal 2 baje estimate 500 rupaye');
  assert.equal(first.intent, 'CREATE_JOB');
  assert.ok(first.jobDraft);
  const second = await interpretVoiceCommand('Rahul', { jobDraft: first.jobDraft });
  assert.equal(second.intent, 'CREATE_JOB');
  assert.equal(second.extracted.customerName, 'Rahul');
  assert.notEqual(second.draftCleared, true);
});
