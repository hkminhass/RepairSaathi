import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { JobVoiceDraft } from '../src/services/voiceJobDraft.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-field-reg-'));
process.env.DB_PATH = path.join(tmpDir, 'field-reg.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretVoiceCommand, extractCustomerName } = await import('../src/services/voiceNlp.ts');
const { closeDb } = await import('../src/db/database.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-12-09T10:00:00+05:30');
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('labeled customer name Kal is not rejected as a date token', () => {
  const ext = extractCustomerName('customer name is Kal');
  assert.equal(ext.name, 'Kal');
});

test('name-only clarification does not invent appointment', async () => {
  const step1 = await interpretVoiceCommand('add AC repair job');
  const step2 = await interpretVoiceCommand('Raj', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.equal(step2.extracted.customerName, 'Raj');
  assert.ok(!step2.extracted.appointmentAt, 'name-only reply must not set appointment');
});

test('reversed field order in one reply', async () => {
  const step1 = await interpretVoiceCommand('add AC repair job');
  const step2 = await interpretVoiceCommand('appointment is today at 5 PM and the name is Raj', {
    jobDraft: step1.jobDraft as JobVoiceDraft,
  });
  assert.equal(step2.extracted.customerName, 'Raj');
  assert.match(step2.extracted.appointmentAt || '', /2026-12-09T17:00:00\+05:30/);
});

test('semicolon-separated multi-field reply', async () => {
  const step1 = await interpretVoiceCommand('add AC repair job');
  const step2 = await interpretVoiceCommand('name is Raj; appointment today at 5 PM', {
    jobDraft: step1.jobDraft as JobVoiceDraft,
  });
  assert.equal(step2.extracted.customerName, 'Raj');
  assert.match(step2.extracted.appointmentAt || '', /2026-12-09T17:00:00\+05:30/);
});

test('review service correction preserves customer, estimate, and appointment', async () => {
  const step1 = await interpretVoiceCommand('TV repair karna hai kal 2 baje dopahar. Cost 2000 rupaye.');
  const step2 = await interpretVoiceCommand('Ram', { jobDraft: step1.jobDraft as JobVoiceDraft });
  const apptBefore = step2.extracted.appointmentAt;
  const estBefore = step2.extracted.estimatedCost;
  const step3 = await interpretVoiceCommand('service AC repair hai', { jobDraft: step2.jobDraft as JobVoiceDraft });
  assert.equal(step3.extracted.customerName, 'Ram');
  assert.equal(step3.extracted.estimatedCost, estBefore);
  assert.equal(step3.extracted.appointmentAt, apptBefore);
  assert.match(step3.extracted.service || '', /AC Repair/i);
});