import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { JobVoiceDraft } from '../src/services/voiceJobDraft.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-field-extract-'));
process.env.DB_PATH = path.join(tmpDir, 'field-extract.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretVoiceCommand, extractCustomerName, sliceBeforeNextFieldCue } = await import(
  '../src/services/voiceNlp.ts'
);
const { closeDb } = await import('../src/db/database.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-12-09T10:00:00+05:30');
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('sliceBeforeNextFieldCue stops before appointment clause', () => {
  assert.equal(sliceBeforeNextFieldCue('Raj appointment is today at 5 PM'), 'Raj');
  assert.equal(sliceBeforeNextFieldCue('Raj, appointment is today'), 'Raj');
  assert.equal(sliceBeforeNextFieldCue('Raj and service is AC repair'), 'Raj');
});

test('extractCustomerName from labeled multi-field english sentence', () => {
  const ext = extractCustomerName('The name is Raj, appointment is today at 5 PM.');
  assert.equal(ext.name, 'Raj');
  assert.equal(ext.ambiguous, false);
});

test('draft continuation — name and appointment in one reply', async () => {
  const step1 = await interpretVoiceCommand('add AC repair job');
  assert.ok(step1.jobDraft);
  assert.ok(step1.missingFields.includes('customerName'));

  const step2 = await interpretVoiceCommand('The name is Raj, appointment is today at 5 PM', {
    jobDraft: step1.jobDraft as JobVoiceDraft,
  });
  assert.equal(step2.extracted.customerName, 'Raj');
  assert.ok(step2.extracted.appointmentAt);
  assert.match(step2.extracted.appointmentAt || '', /2026-12-09T17:00:00/);
});

test('draft continuation — hinglish name and appointment', async () => {
  const step1 = await interpretVoiceCommand('TV repair job add karo');
  const step2 = await interpretVoiceCommand('Naam Raj hai aur appointment aaj shaam 5 baje hai', {
    jobDraft: step1.jobDraft as JobVoiceDraft,
  });
  assert.equal(step2.extracted.customerName, 'Raj');
  assert.ok(step2.extracted.appointmentAt);
});

test('draft continuation — customer name and phone in one reply', async () => {
  const step1 = await interpretVoiceCommand('add fridge repair job');
  const step2 = await interpretVoiceCommand('Customer Rahul hai, phone number 9876543210 hai', {
    jobDraft: step1.jobDraft as JobVoiceDraft,
  });
  assert.equal(step2.extracted.customerName, 'Rahul');
  assert.equal(step2.extracted.phone, '9876543210');
});

test('draft continuation — name and service in one reply', async () => {
  const step1 = await interpretVoiceCommand('add a job for tomorrow at 3 PM');
  const step2 = await interpretVoiceCommand('Customer name is Raj and service is AC repair', {
    jobDraft: step1.jobDraft as JobVoiceDraft,
  });
  assert.equal(step2.extracted.customerName, 'Raj');
  assert.match(step2.extracted.service || '', /AC Repair/i);
});