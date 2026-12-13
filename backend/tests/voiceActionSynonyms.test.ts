import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-syn-'));
process.env.DB_PATH = path.join(tmpDir, 'syn.db');

const REF = '2026-11-29T10:00:00+05:30';
const EXISTING = '2026-12-02T11:00:00+05:30';

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretDeterministically } = await import('../src/services/voiceNlp.ts');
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

function rahulAc() {
  const c = createCustomer({ name: 'Rahul', phone: '90000 00021', address: 'Test' });
  const job = createJob({
    customer_id: c.id,
    service_type: 'AC Repair',
    appointment_at: EXISTING,
    estimated_cost: 1500,
    status: 'Scheduled',
  });
  return job;
}

test('english update verbs bind the existing job', () => {
  const job = rahulAc();
  const cases: Array<[string, string | undefined, boolean]> = [
    ["change Rahul's appointment to 5 PM", '2026-12-02T17:00:00+05:30', false],
    ["update Rahul's appointment to 5 PM", '2026-12-02T17:00:00+05:30', false],
    ["modify Rahul's AC appointment", undefined, true],
    ["edit Rahul's appointment", undefined, true],
    ["reschedule Rahul's appointment to 5 PM", '2026-12-02T17:00:00+05:30', false],
    ["shift Rahul's appointment to 5 PM", '2026-12-02T17:00:00+05:30', false],
    ["move Rahul's appointment to 5 PM", '2026-12-02T17:00:00+05:30', false],
    ["adjust Rahul's appointment", undefined, true],
    ["make Rahul's appointment later", '2026-12-02T12:00:00+05:30', false],
    ["make Rahul's appointment earlier", '2026-12-02T10:00:00+05:30', false],
  ];
  for (const [text, appointmentAt, clarify] of cases) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT', text);
    assert.equal(r.extracted.jobId, job.id, text);
    assert.equal(r.extracted.updateField, 'appointment', text);
    assert.equal(r.needsClarification, clarify, text);
    if (appointmentAt) assert.equal(r.extracted.appointmentAt, appointmentAt, text);
  }
});

test('hindi, hinglish, and romanized change verbs', () => {
  const job = rahulAc();
  const clarify = [
    'Rahul ka time badal do',
    'Rahul ka time badlo',
    'Rahul ka time badalna hai',
    'Rahul ka time badal dena',
    'Rahul ka time badal ke do',
    'Rahul ka time badal kar do',
    'Rahul ka time badl do',
    'Rahul ka time badlna hai',
    'Rahul ka time change karo',
    'Rahul ka time change kar do',
    'Rahul ka time update kar do',
    'राहुल का समय बदल दो',
    'badal do Rahul ka time',
    'Rahul ka time badldo',
    'Rahul ka time badldena',
  ];
  for (const text of clarify) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.extracted.jobId, job.id, text);
    assert.equal(r.needsClarification, true, text);
    assert.equal(r.requiresConfirmation, false, text);
  }

  const moved = interpretDeterministically('Rahul ka time badal kar 5 baje kar do');
  assert.equal(moved.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(moved.extracted.jobId, job.id);
  assert.equal(moved.needsClarification, true);
  assert.match(moved.clarificationQuestion || '', /subah 5 baje ya shaam 5 baje/i);
  assert.notEqual(moved.extracted.appointmentAt, '2026-12-02T05:00:00+05:30');
});

test('direction phrases move the existing appointment by one hour', () => {
  const job = rahulAc();
  const later = [
    'Rahul ka appointment thoda peeche karo',
    'Rahul ka appointment late kar do',
    'Rahul ka appointment ek ghanta late kar do',
    'Rahul chi vel pudhe kara',
    'राहुलची वेळ पुढे करा',
  ];
  for (const text of later) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.extracted.jobId, job.id, text);
    assert.equal(r.extracted.updateField, 'appointment', text);
    assert.equal(r.extracted.appointmentAt, '2026-12-02T12:00:00+05:30', text);
    assert.equal(r.requiresConfirmation, true, text);
  }

  const earlier = [
    'Rahul ka appointment thoda aage karo',
    'Rahul ka appointment pehle kar do',
    'Rahul chi vel mage kara',
    'राहुलची वेळ मागे करा',
  ];
  for (const text of earlier) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.extracted.jobId, job.id, text);
    assert.equal(r.extracted.appointmentAt, '2026-12-02T10:00:00+05:30', text);
  }
});

test('marathi and mixed language appointment changes', () => {
  const job = rahulAc();
  for (const text of ['राहुलची वेळ बदला', 'राहुलची वेळ बदलून द्या', 'Rahul chi vel badla', 'Rahul chi vel badlun dya']) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.extracted.jobId, job.id, text);
    assert.equal(r.needsClarification, true, text);
  }

  const mixed = interpretDeterministically('Rahul ka appointment please shift to 5 PM');
  assert.equal(mixed.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(mixed.extracted.jobId, job.id);
  assert.equal(mixed.extracted.appointmentAt, '2026-12-02T17:00:00+05:30');
});

test('estimate, service, status, and customer are separate update fields', () => {
  const job = rahulAc();

  const estimate = interpretDeterministically('Rahul ka estimate 2500 kar do');
  assert.notEqual(estimate.intent, 'CREATE_JOB');
  assert.equal(estimate.extracted.jobId, job.id);
  assert.equal(estimate.extracted.updateField, 'estimate');
  assert.equal(estimate.extracted.estimatedCost, 2500);
  assert.equal(estimate.requiresConfirmation, true);
  assert.equal(estimate.needsClarification, false);
  assert.equal(estimate.updateDraft?.field, 'estimate');
  assert.equal(estimate.updateDraft?.existingValue, '1500');
  assert.equal(estimate.updateDraft?.proposedValue, '2500');

  const service = interpretDeterministically('Rahul ke AC ki jagah fridge repair kar do');
  assert.notEqual(service.intent, 'CREATE_JOB');
  assert.equal(service.extracted.jobId, job.id);
  assert.equal(service.extracted.updateField, 'service');
  assert.match(service.extracted.service || '', /Fridge/i);
  assert.equal(service.requiresConfirmation, true);
  assert.equal(service.needsClarification, false);
  assert.equal(service.updateDraft?.field, 'service');
  assert.equal(service.updateDraft?.existingValue, 'AC Repair');

  const status = interpretDeterministically('Rahul ka kaam complete kar do');
  assert.equal(status.intent, 'UPDATE_JOB_STATUS');
  assert.equal(status.extracted.jobId, job.id);
  assert.equal(status.extracted.updateField, 'status');
  assert.equal(status.extracted.jobStatus, 'Completed');
  assert.equal(status.requiresConfirmation, true);

  const customer = interpretDeterministically('Rahul ka phone number change karo');
  assert.notEqual(customer.intent, 'CREATE_JOB');
  assert.equal(customer.extracted.jobId, job.id);
  assert.equal(customer.extracted.updateField, 'customer');
  assert.equal(customer.needsClarification, true);
});

test('kar do without a change object does not silently update or duplicate', () => {
  const job = rahulAc();
  const ambiguous = interpretDeterministically('Rahul ka AC repair kar do');
  assert.notEqual(ambiguous.intent, 'CREATE_JOB');
  assert.equal(ambiguous.needsClarification, true);
  assert.equal(ambiguous.requiresConfirmation, false);
  assert.equal(ambiguous.extracted.jobId, job.id);

  const fresh = interpretDeterministically('Suresh ka AC repair kar do');
  assert.equal(fresh.intent, 'CREATE_JOB');
});

test('explicit new job still creates beside an open job', () => {
  rahulAc();
  const created = interpretDeterministically('Rahul ke liye naya AC job banao');
  assert.equal(created.intent, 'CREATE_JOB');
  assert.equal(created.extracted.customerName, 'Rahul');
});
