import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-accuracy-'));
process.env.DB_PATH = path.join(tmpDir, 'accuracy.db');

const REF = '2026-11-29T10:00:00+05:30';

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { prepareActionText } = await import('../src/services/voiceActionLexicon.ts');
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
  const c = createCustomer({ name: 'Rahul', phone: '90000 00031', address: 'Test' });
  return createJob({
    customer_id: c.id,
    service_type: 'AC Repair',
    appointment_at: '2026-12-02T11:00:00+05:30',
    estimated_cost: 1500,
    status: 'Scheduled',
  });
}

test('weak update words need an object, otherwise ask', () => {
  rahulAc();
  for (const text of ['Change', 'Badal', 'Move', 'shift', 'edit', 'adjust']) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.needsClarification, true, text);
    assert.equal(r.requiresConfirmation, false, text);
    assert.equal(r.extracted.jobId, undefined, text);
  }

  const appointment = interpretDeterministically("Change Rahul's appointment");
  assert.equal(appointment.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(appointment.extracted.jobId !== undefined, true);
  assert.equal(appointment.needsClarification, true);

  const moved = interpretDeterministically('Move the appointment to 5 PM');
  assert.notEqual(moved.intent, 'CREATE_JOB');
  assert.equal(moved.needsClarification, true);

  const time = interpretDeterministically('Rahul ka time badal do');
  assert.equal(time.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(time.needsClarification, true);
  assert.ok(time.extracted.jobId);

  const shiftNoun = interpretDeterministically('Morning shift mein kaam karta hoon');
  assert.notEqual(shiftNoun.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.notEqual(shiftNoun.intent, 'CREATE_JOB');

  const moveAc = interpretDeterministically('Move the AC');
  assert.notEqual(moveAc.intent, 'CREATE_JOB');
  assert.notEqual(moveAc.intent, 'UPDATE_JOB_STATUS');
  assert.equal(moveAc.needsClarification, true);
  assert.equal(moveAc.extracted.jobId, undefined);
});

test('bare 5 baje, 5 ko, kal 5 baje, and aaj 6 baje ask morning or evening', () => {
  const job = rahulAc();
  const phrases = [
    'Rahul ka time 5 baje kar do',
    'Rahul ka time 5 ko kar do',
    'Rahul ka appointment kal 5 baje kar do',
    'Rahul ka appointment aaj 6 baje kar do',
    'राहुल का समय 5 बजे बदल दो',
  ];
  for (const text of phrases) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.needsClarification, true, text);
    assert.equal(r.requiresConfirmation, false, text);
    assert.equal(r.extracted.jobId, job.id, text);
    assert.match(r.clarificationQuestion || '', /subah \d baje ya shaam \d baje/i, text);
    assert.equal(r.extracted.appointmentAt, '2026-12-02T11:00:00+05:30', text);
  }

  const clear = interpretDeterministically('Rahul ka time shaam 5 baje kar do');
  assert.equal(clear.requiresConfirmation, true);
  assert.equal(clear.extracted.appointmentAt, '2026-12-02T17:00:00+05:30');
});

test('glued update words and untouched unrelated words', () => {
  const job = rahulAc();
  assert.equal(prepareActionText('changekardo'), 'change kar do');
  assert.equal(prepareActionText('updatekardo'), 'update kar do');
  assert.equal(prepareActionText('badalkardo'), 'badal kar do');
  assert.equal(prepareActionText('change   kar    do'), 'change kar do');
  assert.equal(prepareActionText('unchanged badminton changelog'), 'unchanged badminton changelog');

  for (const text of [
    'Rahul ka time changekardo',
    'Rahul ka appointment updatekardo',
    'Rahul ka time badalkardo',
    'Rahul ka time change kar do',
    'Rahul ka time change  kar   do',
  ]) {
    const r = interpretDeterministically(text);
    assert.notEqual(r.intent, 'CREATE_JOB', text);
    assert.equal(r.extracted.jobId, job.id, text);
    assert.equal(r.needsClarification, true, text);
  }

  const negative = interpretDeterministically('unchanged badminton changelog');
  assert.notEqual(negative.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.notEqual(negative.intent, 'CREATE_JOB');
});

test('pronouns use only an explicit active job', () => {
  const job = rahulAc();
  const loose = interpretDeterministically('uska time badal do');
  assert.notEqual(loose.intent, 'CREATE_JOB');
  assert.equal(loose.needsClarification, true);
  assert.equal(loose.extracted.jobId, undefined);
  assert.notEqual(loose.extracted.customerName, 'Ramesh Sharma');

  const bound = interpretDeterministically('uska time badal do', { activeJobId: job.id });
  assert.equal(bound.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(bound.extracted.jobId, job.id);
  assert.equal(bound.extracted.customerName, 'Rahul');

  const thatJob = interpretDeterministically('change that job to 5 PM', { activeJobId: job.id });
  assert.equal(thatJob.extracted.jobId, job.id);
  assert.equal(thatJob.extracted.appointmentAt, '2026-12-02T17:00:00+05:30');

  const noId = interpretDeterministically('iska kaam complete kar do');
  assert.equal(noId.needsClarification, true);
  assert.equal(noId.extracted.jobId, undefined);

  const status = interpretDeterministically('uska kaam complete kar do', { activeJobId: job.id });
  assert.equal(status.intent, 'UPDATE_JOB_STATUS');
  assert.equal(status.extracted.jobId, job.id);
  assert.equal(status.extracted.jobStatus, 'Completed');
});

test('create versus update safety stays in place', () => {
  const job = rahulAc();
  const ask = interpretDeterministically('Rahul ka AC repair kar do');
  assert.notEqual(ask.intent, 'CREATE_JOB');
  assert.equal(ask.needsClarification, true);
  assert.equal(ask.extracted.jobId, job.id);

  const created = interpretDeterministically('Meera ka AC repair kar do');
  assert.equal(created.intent, 'CREATE_JOB');

  const explicit = interpretDeterministically('Rahul ke liye naya AC job banao');
  assert.equal(explicit.intent, 'CREATE_JOB');

  const vague = interpretDeterministically("update Rahul's AC job");
  assert.notEqual(vague.intent, 'CREATE_JOB');
  assert.equal(vague.needsClarification, true);
  assert.equal(vague.extracted.jobId, job.id);

  createJob({
    customer_id: job.customer_id,
    service_type: 'AC Service',
    appointment_at: '2026-12-04T11:00:00+05:30',
    estimated_cost: 800,
    status: 'Scheduled',
  });
  const many = interpretDeterministically('Rahul ka AC time badal do');
  assert.equal(many.needsClarification, true);
  assert.equal(many.extracted.jobId, undefined);
  assert.match(many.clarificationQuestion || '', /kai jobs/i);
});
