import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-name-'));
process.env.DB_PATH = path.join(tmpDir, 'name.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { createCustomer, resetDemoData } = await import('../src/services/businessService.ts');
const { closeDb } = await import('../src/db/database.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-12-09T01:00:00+05:30');
  resetDemoData();
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('for Rahul with ajj keeps the name, service, today, and estimate', () => {
  const r = interpretDeterministically('Add an AC repair job for Rahul ajj 4:00 baje and estimate is 1000 Rs.');
  assert.equal(r.intent, 'CREATE_JOB');
  assert.equal(r.extracted.customerName, 'Rahul');
  assert.equal(r.missingFields.includes('customerName'), false);
  assert.match(r.extracted.service || '', /AC Repair/i);
  assert.equal(r.extracted.estimatedCost, 1000);
  assert.equal(r.extracted.appointmentAt, '2026-12-09T04:00:00+05:30');
  assert.equal(r.needsClarification, false);
  assert.equal(r.requiresConfirmation, true);
});

test('english for-name sentences', () => {
  const raj = interpretDeterministically('Add a job for Raj tomorrow at 5 PM.');
  assert.equal(raj.intent, 'CREATE_JOB');
  assert.equal(raj.extracted.customerName, 'Raj');
  assert.equal(raj.extracted.appointmentAt, '2026-12-10T17:00:00+05:30');
  assert.equal(raj.missingFields.includes('customerName'), false);

  const amit = interpretDeterministically('Create a fridge repair job for Amit.');
  assert.equal(amit.intent, 'CREATE_JOB');
  assert.equal(amit.extracted.customerName, 'Amit');
  assert.match(amit.extracted.service || '', /Fridge Repair/i);

  const plumbing = interpretDeterministically('Add a plumbing job for Rahul and estimate 2500.');
  assert.equal(plumbing.extracted.customerName, 'Rahul');
  assert.match(plumbing.extracted.service || '', /Plumbing/i);
  assert.equal(plumbing.extracted.estimatedCost, 2500);

  const washing = interpretDeterministically("Create a job for Rahul's washing machine repair tomorrow.");
  assert.equal(washing.intent, 'CREATE_JOB');
  assert.equal(washing.extracted.customerName, 'Rahul');
  assert.match(washing.extracted.service || '', /Washing Machine/i);
  assert.equal(washing.extracted.appointmentAt?.slice(0, 10), '2026-12-10');
});

test('hinglish, hindi, and marathi name introductions', () => {
  const ram = interpretDeterministically('Ram k liye AC repair job banao.');
  assert.equal(ram.intent, 'CREATE_JOB');
  assert.equal(ram.extracted.customerName, 'Ram');
  assert.match(ram.extracted.service || '', /AC/i);

  const rahul = interpretDeterministically('Rahul ke liye job add karo.');
  assert.equal(rahul.intent, 'CREATE_JOB');
  assert.equal(rahul.extracted.customerName, 'Rahul');

  const dev = interpretDeterministically('राहुल के लिए AC रिपेयर जॉब बनाओ');
  assert.equal(dev.intent, 'CREATE_JOB');
  assert.equal(dev.extracted.customerName, 'Rahul');
  assert.match(dev.extracted.service || '', /AC/i);

  const naam = interpretDeterministically('customer ka naam Rahul hai aur AC repair job banao');
  assert.equal(naam.extracted.customerName, 'Rahul');

  const mr = interpretDeterministically('Rahul sathi AC repair job tayar kara');
  assert.equal(mr.intent, 'CREATE_JOB');
  assert.equal(mr.extracted.customerName, 'Rahul');
  assert.match(mr.extracted.service || '', /AC/i);

  const mrDev = interpretDeterministically('Rahul यांच्यासाठी job तयार करा');
  assert.equal(mrDev.intent, 'CREATE_JOB');
  assert.equal(mrDev.extracted.customerName, 'Rahul');
});

test('dates, services, and amounts are not customer names', () => {
  const tomorrow = interpretDeterministically('Add a job for tomorrow at 4 PM.');
  assert.equal(tomorrow.intent, 'CREATE_JOB');
  assert.equal(tomorrow.extracted.customerName, undefined);
  assert.ok(tomorrow.missingFields.includes('customerName'));
  assert.equal(tomorrow.extracted.appointmentAt, '2026-12-10T16:00:00+05:30');

  const service = interpretDeterministically('Add a job for AC repair tomorrow.');
  assert.equal(service.extracted.customerName, undefined);
  assert.match(service.extracted.service || '', /AC Repair/i);
  assert.ok(service.missingFields.includes('customerName'));

  const money = interpretDeterministically('Add a job for 1000 Rs.');
  assert.equal(money.extracted.customerName, undefined);
  assert.ok(money.missingFields.includes('customerName'));
});

test('two similar customers are not silently picked', () => {
  createCustomer({ name: 'Rahul Sharma', phone: '9000000001', address: 'A' });
  createCustomer({ name: 'Rahul Patil', phone: '9000000002', address: 'B' });
  const r = interpretDeterministically('Add an AC repair job for Rahul tomorrow at 5 PM.');
  assert.equal(r.intent, 'CREATE_JOB');
  assert.equal(r.needsClarification, true);
  assert.ok(r.missingFields.includes('customerName'));
  assert.equal(r.extracted.customerName, undefined);
  assert.ok((r.ambiguousCustomers || []).length >= 2);
});
