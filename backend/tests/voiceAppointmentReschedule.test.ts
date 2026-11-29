import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-resched-'));
process.env.DB_PATH = path.join(tmpDir, 'resched.db');

const REF = '2026-11-29T10:00:00+05:30';

const { setVoiceNlpTestNow, extractAppointmentFromText } = await import('../src/services/voiceDateTime.ts');
const { interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { patchAppointmentKeepingContext } = await import('../src/services/voiceAppointmentReschedule.ts');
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

function setupRaniJob(appointmentAt: string) {
  const c = createCustomer({ name: 'Rani', phone: '99000 11122', address: 'Test' });
  const job = createJob({
    customer_id: c.id,
    service_type: 'AC Repair',
    appointment_at: appointmentAt,
    estimated_cost: 1500,
    status: 'Scheduled',
  });
  return { c, job };
}

test('STT parson/perso resolve like parso', () => {
  for (const word of ['parson subah 10 baje', 'perso dopahar 2 baje']) {
    const r = extractAppointmentFromText(word);
    assert.match(r.appointmentAt || '', /^2026-12-01T/);
  }
});

test('time change keeps existing date — Rani hinglish', () => {
  const existing = '2026-12-02T16:00:00+05:30';
  setupRaniJob(existing);
  const r = interpretDeterministically('Rani ka time change karke 3:00 p.m. kar do.');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.requiresConfirmation, true);
  assert.equal(r.extracted.customerName, 'Rani');
  assert.equal(r.extracted.appointmentAt, '2026-12-02T15:00:00+05:30');
  assert.equal(r.extracted.estimatedCost, 1500);
});

test('English change appointment preserves date', () => {
  const existing = '2026-12-02T16:00:00+05:30';
  setupRaniJob(existing);
  const r = interpretDeterministically("Change Rani's appointment to 3 PM");
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.extracted.appointmentAt, '2026-12-02T15:00:00+05:30');
});

test('patchAppointmentKeepingContext unit', () => {
  const patched = patchAppointmentKeepingContext('3 pm kar do', '2026-12-02T16:00:00+05:30');
  assert.equal(patched.appointmentAt, '2026-12-02T15:00:00+05:30');
  const shifted = patchAppointmentKeepingContext('ek din aage kar do', '2026-12-02T16:00:00+05:30');
  assert.equal(shifted.appointmentAt, '2026-12-03T16:00:00+05:30');
});

test('no matching customer — clarify not create job', () => {
  const r = interpretDeterministically('Zzz ka time change karke 3 pm kar do');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.needsClarification, true);
});

function setupRaniTwoJobs() {
  const c = createCustomer({ name: 'Rani', phone: '99000 11122', address: 'Test' });
  const ac = createJob({
    customer_id: c.id,
    service_type: 'AC Repair',
    appointment_at: '2026-12-02T16:00:00+05:30',
    estimated_cost: 1500,
    status: 'Scheduled',
  });
  const tv = createJob({
    customer_id: c.id,
    service_type: 'TV Repair',
    appointment_at: '2026-12-05T11:00:00+05:30',
    estimated_cost: 800,
    status: 'Scheduled',
  });
  return { c, ac, tv };
}

test('job selection by service when customer has multiple jobs', () => {
  setupRaniTwoJobs();
  const r = interpretDeterministically('Rani ka AC repair appointment 3 pm kar do');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.requiresConfirmation, true);
  assert.match(r.extracted.service || '', /AC Repair/i);
  assert.equal(r.extracted.appointmentAt, '2026-12-02T15:00:00+05:30');
  assert.equal(r.extracted.estimatedCost, 1500);
});

test('ambiguous jobs without service — clarify, no CREATE_JOB', () => {
  setupRaniTwoJobs();
  const r = interpretDeterministically('Rani ka time change karke 3 pm kar do');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.needsClarification, true);
  assert.ok(r.missingFields.includes('jobId'));
});

test('Hinglish date change on reschedule keeps time and estimate', () => {
  setupRaniJob('2026-12-02T16:00:00+05:30');
  const r = interpretDeterministically('Rani ka appointment parso kar do');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.extracted.appointmentAt, '2026-12-01T16:00:00+05:30');
  assert.equal(r.extracted.estimatedCost, 1500);
});

test('Hindi Devanagari reschedule preserves date', () => {
  setupRaniJob('2026-12-02T16:00:00+05:30');
  const r = interpretDeterministically('रानी का समय बदलकर दोपहर 3 बजे कर दो');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.extracted.appointmentAt, '2026-12-02T15:00:00+05:30');
  assert.equal(r.extracted.estimatedCost, 1500);
});

test('Marathi Devanagari reschedule preserves date', () => {
  setupRaniJob('2026-12-02T16:00:00+05:30');
  const r = interpretDeterministically('राणीची वेळ बदलून दुपारी ३ वाजता करा');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.extracted.appointmentAt, '2026-12-02T15:00:00+05:30');
});

test('weekday negation on reschedule — Thursday nahi Friday', () => {
  setupRaniJob('2026-12-03T16:00:00+05:30');
  const r = interpretDeterministically('Rani ka appointment Thursday nahi Friday 4 pm kar do');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.extracted.appointmentAt, '2026-12-04T16:00:00+05:30');
});

test('weekday negation on reschedule — Hindi Devanagari', () => {
  setupRaniJob('2026-12-03T16:00:00+05:30');
  const r = interpretDeterministically('रानी का अपॉइंटमेंट गुरुवार नहीं शुक्रवार शाम ४ बजे कर दो');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.extracted.appointmentAt, '2026-12-04T16:00:00+05:30');
  assert.equal(r.extracted.estimatedCost, 1500);
});

test('weekday negation on reschedule — Marathi Devanagari', () => {
  setupRaniJob('2026-12-03T16:00:00+05:30');
  const r = interpretDeterministically('राणीची वेळ गुरुवारी नाही, शुक्रवारी दुपारी ३ वाजता करा');
  assert.equal(r.intent, 'UPDATE_JOB_APPOINTMENT');
  assert.equal(r.extracted.appointmentAt, '2026-12-04T15:00:00+05:30');
});

test('reschedule persists via confirm API (reload simulation)', async () => {
  const { job } = setupRaniJob('2026-12-02T16:00:00+05:30');
  const parsed = interpretDeterministically('Rani ka time change karke 3 pm kar do');
  const { createApp } = await import('../src/index.ts');
  const { getJobById } = await import('../src/services/businessService.ts');
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const app = createApp();
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as import('node:net').AddressInfo).port;
  const res = await fetch(`http://127.0.0.1:${port}/api/voice/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      intent: 'UPDATE_JOB_APPOINTMENT',
      transcript: parsed.transcript,
      extracted: parsed.extracted,
    }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { job: { appointment_at: string } };
  assert.equal(body.job.appointment_at, '2026-12-02T15:00:00+05:30');
  const reloaded = getJobById(job.id);
  assert.equal(reloaded?.appointment_at, '2026-12-02T15:00:00+05:30');
  assert.equal(reloaded?.estimated_cost, 1500);
  server.close();
});

test('draft follow-up — customer name is Pinky', async () => {
  const { interpretVoiceCommand } = await import('../src/services/voiceNlp.ts');
  const t1 = await interpretVoiceCommand(
    'Airtel TV repair job for 13 on 2nd December at 3:00 p.m. the estimate is Rs 1000',
  );
  const t2 = await interpretVoiceCommand('the customer name is Pinky', { jobDraft: t1.jobDraft });
  assert.equal(t2.extracted.customerName, 'Pinky');
  assert.ok(t2.requiresConfirmation || !t2.needsClarification);
});