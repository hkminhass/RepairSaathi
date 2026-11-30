import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-dt-'));
process.env.DB_PATH = path.join(tmpDir, 'dt.db');

/** Reference: Sunday 29 Nov 2026, 10:00 IST */
const REF = '2026-11-29T10:00:00+05:30';

const {
  extractAppointmentFromText,
  setVoiceNlpTestNow,
  getIstTodayYmd,
} = await import('../src/services/voiceDateTime.ts');
const {
  interpretDeterministically,
  normalizeMultilingualText,
  applyCorrections,
} = await import('../src/services/voiceNlp.ts');
const { closeDb } = await import('../src/db/database.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow(REF);
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function appt(transcript: string) {
  const n = applyCorrections(normalizeMultilingualText(transcript));
  return extractAppointmentFromText(n.toLowerCase());
}

function expectIso(transcript: string, iso: string) {
  const r = appt(transcript);
  assert.equal(r.appointmentAt, iso, transcript);
}

test('relative days — tomorrow, parso, offsets', () => {
  assert.equal(getIstTodayYmd(), '2026-11-29');
  expectIso('tomorrow at 4 pm', '2026-11-30T16:00:00+05:30');
  expectIso('kal dopahar 2 baje', '2026-11-30T14:00:00+05:30');
  expectIso('kaal dopahar 2 baje', '2026-11-30T14:00:00+05:30');
  expectIso('cal dopahar 2 baje', '2026-11-30T14:00:00+05:30');
  expectIso('parso subah 11 baje', '2026-12-01T11:00:00+05:30');
  expectIso('parson subah 11 baje', '2026-12-01T11:00:00+05:30');
  expectIso('day after tomorrow at 3 pm', '2026-12-01T15:00:00+05:30');
  expectIso('do din baad 10 baje', '2026-12-01T10:00:00+05:30');
  expectIso('in three days at 9 am', '2026-12-02T09:00:00+05:30');
});

test('weekdays — this vs next Thursday', () => {
  expectIso('coming thursday 2 pm', '2026-12-03T14:00:00+05:30');
  expectIso('next thursday at 11 am', '2026-12-10T11:00:00+05:30');
});

test('calendar dates', () => {
  expectIso('1 december at 4 pm', '2026-12-01T16:00:00+05:30');
  expectIso('1st december 2026 10 am', '2026-12-01T10:00:00+05:30');
  expectIso('december 1 2026 at noon', '2026-12-01T12:00:00+05:30');
  expectIso('2026-12-01 at 5 pm', '2026-12-01T17:00:00+05:30');
  expectIso('01/12/2026 3 pm', '2026-12-01T15:00:00+05:30');
});

test('date without time retains date', () => {
  const r = interpretDeterministically('Rahul ka job add karo 1 december ko AC repair');
  assert.match(r.extracted.appointmentAt || '', /^2026-12-01T00:00:00\+05:30$/);
  assert.equal(r.extracted.appointmentAt?.includes('T00:00'), true);
  assert.ok(r.needsClarification || r.missingFields?.includes('appointmentAt') || r.requiresConfirmation);
});

test('time without date — missing day cue', () => {
  const r = appt('dopahar 2 baje AC repair');
  assert.equal(r.issue, 'missing_day');
  assert.match(r.appointmentDisplay || '', /2:00 PM/);
});

test('explicit AM vs PM', () => {
  expectIso('tomorrow at 4 am', '2026-11-30T04:00:00+05:30');
  expectIso('tomorrow at 4 pm', '2026-11-30T16:00:00+05:30');
  expectIso('tomorrow at 4 in the afternoon', '2026-11-30T16:00:00+05:30');
});

test('hinglish job sentence — parso dopahar 2 baje', () => {
  const r = interpretDeterministically('Ram ka AC repair karna hai parso dopahar 2 baje. Estimate 2000.');
  assert.equal(r.intent, 'CREATE_JOB');
  assert.equal(r.extracted.customerName, 'Ram');
  assert.match(r.extracted.service || '', /AC Repair/i);
  assert.equal(r.extracted.appointmentAt, '2026-12-01T14:00:00+05:30');
});

test('Hindi devanagari date and time after normalization', () => {
  const r = appt('कल दोपहर 2 बजे');
  assert.equal(r.appointmentAt, '2026-11-30T14:00:00+05:30');
});

test('month boundary — late december from november ref', () => {
  expectIso('31 december 2026 6 pm', '2026-12-31T18:00:00+05:30');
});

test('past calendar date flags clarification', () => {
  const r = appt('1 november 2026 at 2 pm');
  assert.equal(r.issue, 'ambiguous_date');
  assert.equal(r.appointmentAt, null);
});

test('half past and noon', () => {
  expectIso('tomorrow half past 4 in the evening', '2026-11-30T16:30:00+05:30');
  expectIso('tomorrow at noon', '2026-11-30T12:00:00+05:30');
});

test('ordinal calendar dates with time (regression)', () => {
  expectIso('2nd December at 3 PM', '2026-12-02T15:00:00+05:30');
  expectIso('1st December at 4:30 PM', '2026-12-01T16:30:00+05:30');
  expectIso('december 2nd at 4 pm', '2026-12-02T16:00:00+05:30');
  expectIso('2 december 2026 at 11 am', '2026-12-02T11:00:00+05:30');
  expectIso('on the 2nd of december at 3:00 p.m.', '2026-12-02T15:00:00+05:30');

  const exact =
    'Airtel TV repair job for 13 on 2nd December at 3:00 p.m. the estimate is Rs 1000';
  const r = interpretDeterministically(exact);
  assert.equal(r.intent, 'CREATE_JOB');
  assert.match(r.extracted.service || '', /Airtel TV Repair/i);
  assert.equal(r.extracted.appointmentAt, '2026-12-02T15:00:00+05:30');
  assert.equal(r.extracted.estimatedCost, 1000);
  assert.ok(r.needsClarification);
  assert.ok(r.missingFields.includes('customerName'));
  assert.equal(r.extracted.customerName, undefined);
  assert.doesNotMatch(r.clarificationQuestion || '', /today, tomorrow, or day after/i);

  const dateOnly = interpretDeterministically('TV repair december 2nd estimate 500');
  assert.match(dateOnly.extracted.appointmentAt || '', /^2026-12-02T00:00:00\+05:30$/);
});

test('draft time correction keeps day from prior turn', async () => {
  const { interpretVoiceCommand } = await import('../src/services/voiceNlp.ts');
  const step1 = await interpretVoiceCommand('Ram ka TV repair kal dopahar. Estimate 1500.');
  const draft = step1.jobDraft;
  assert.ok(draft);
  const step2 = await interpretVoiceCommand('3 baje', { jobDraft: draft });
  assert.equal(step2.extracted.appointmentAt, '2026-11-30T15:00:00+05:30');
});