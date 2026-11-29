import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-dt-bound-'));
process.env.DB_PATH = path.join(tmpDir, 'bound.db');

const { extractAppointmentFromText, setVoiceNlpTestNow, applyWeekdayNegationCorrection } =
  await import('../src/services/voiceDateTime.ts');
const { normalizeMultilingualText, applyCorrections } = await import('../src/services/voiceNlp.ts');
const { closeDb } = await import('../src/db/database.ts');

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function apptAt(transcript: string, ref: string) {
  setVoiceNlpTestNow(ref);
  const n = applyCorrections(normalizeMultilingualText(transcript));
  return extractAppointmentFromText(n.toLowerCase()).appointmentAt;
}

test('leap day — 29 Feb 2028', () => {
  assert.equal(apptAt('29 february 2028 at 10 am', '2028-02-01T10:00:00+05:30'), '2028-02-29T10:00:00+05:30');
});

test('non-leap — invalid 29 Feb rolls to clarify (no silent invent)', () => {
  setVoiceNlpTestNow('2027-02-01T10:00:00+05:30');
  const r = extractAppointmentFromText('29 february 2027 at 10 am');
  assert.notEqual(r.appointmentAt, '2027-02-29T10:00:00+05:30');
});

test('year boundary — december to january', () => {
  assert.equal(apptAt('1 january at 11 am', '2026-12-29T10:00:00+05:30'), '2027-01-01T11:00:00+05:30');
});

test('weekday negation — Thursday nahi Friday', () => {
  setVoiceNlpTestNow('2026-11-29T10:00:00+05:30');
  const lower = applyWeekdayNegationCorrection(
    applyCorrections(normalizeMultilingualText('Thursday nahi Friday at 3 pm')).toLowerCase(),
  );
  const r = extractAppointmentFromText(lower);
  assert.equal(r.appointmentAt, '2026-12-04T15:00:00+05:30');
});

test('weekday negation — Hindi and Marathi Devanagari', () => {
  const ref = '2026-11-29T10:00:00+05:30';
  assert.equal(apptAt('गुरुवार नहीं शुक्रवार शाम ४ बजे', ref), '2026-12-04T16:00:00+05:30');
  assert.equal(apptAt('गुरुवारी नाही, शुक्रवारी दुपारी ३ वाजता', ref), '2026-12-04T15:00:00+05:30');
});

test('relative anchors — weekend and next month', () => {
  assert.equal(apptAt('this weekend at 4 pm', '2026-11-29T10:00:00+05:30'), '2026-11-29T16:00:00+05:30');
  assert.equal(apptAt('next weekend 10 am', '2026-11-29T10:00:00+05:30'), '2026-12-05T10:00:00+05:30');
  assert.equal(apptAt('next month at 9 am', '2026-11-29T10:00:00+05:30'), '2026-12-01T09:00:00+05:30');
  assert.equal(apptAt('end of this month 5 pm', '2026-11-29T10:00:00+05:30'), '2026-11-30T17:00:00+05:30');
  assert.equal(
    apptAt('first monday of next month 2 pm', '2026-11-29T10:00:00+05:30'),
    '2026-12-07T14:00:00+05:30',
  );
});