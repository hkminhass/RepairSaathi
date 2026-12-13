import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-nlp-'));
process.env.DB_PATH = path.join(tmpDir, 'nlp-test.db');

const { interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { closeDb } = await import('../src/db/database.ts');
const { getIstDateStr } = await import('../src/services/businessService.ts');

type JobParse = {
  intent: string;
  requiresConfirmation: boolean;
  needsClarification: boolean;
  missingFields: string[];
  extracted: {
    customerName?: string;
    service?: string;
    estimatedCost?: number;
    appointmentAt?: string;
  };
  ambiguousCustomers?: unknown[];
};

function parseJob(transcript: string): JobParse {
  return interpretDeterministically(transcript) as JobParse;
}

function assertJobExtraction(
  transcript: string,
  expected: {
    customerName: string;
    serviceMatch: RegExp;
    cost?: number;
    appointmentHour?: string;
  },
) {
  const result = parseJob(transcript);
  assert.equal(result.intent, 'CREATE_JOB', transcript);
  assert.equal(result.needsClarification, false, transcript);
  assert.equal(result.requiresConfirmation, true, transcript);
  assert.equal(result.extracted.customerName, expected.customerName, transcript);
  assert.match(result.extracted.service || '', expected.serviceMatch);
  if (expected.cost !== undefined) {
    assert.equal(result.extracted.estimatedCost, expected.cost, transcript);
  }
  if (expected.appointmentHour) {
    assert.equal(result.extracted.appointmentAt, expected.appointmentHour, transcript);
  }
}

test('customer name + job fields — flexible word order (CREATE_JOB)', () => {
  const tomorrowAt2Pm = `${getIstDateStr(1)}T14:00:00+05:30`;

  assertJobExtraction(
    'TV repair karna hai Ram ka kal 2:00 dopahar ko and the cost is Rs 2000',
    {
      customerName: 'Ram',
      serviceMatch: /TV Repair/i,
      cost: 2000,
      appointmentHour: tomorrowAt2Pm,
    },
  );

  assertJobExtraction('Ram ka TV repair job add karo', {
    customerName: 'Ram',
    serviceMatch: /TV Repair/i,
  });

  assertJobExtraction('TV repair karna hai Ram ka', {
    customerName: 'Ram',
    serviceMatch: /TV Repair/i,
  });

  const kalRam = parseJob('Kal Ram ke ghar TV repair karna hai');
  assert.equal(kalRam.intent, 'CREATE_JOB');
  assert.equal(kalRam.extracted.customerName, 'Ram');
  assert.match(kalRam.extracted.service || '', /TV Repair/i);
  assert.equal(kalRam.needsClarification, true);
  assert.ok(kalRam.missingFields.includes('appointmentAt'));

  const forTomorrow = parseJob('TV repair job for Ram tomorrow');
  assert.equal(forTomorrow.extracted.customerName, 'Ram');
  assert.match(forTomorrow.extracted.service || '', /TV Repair/i);

  assertJobExtraction('Ram called for TV repair', {
    customerName: 'Ram',
    serviceMatch: /TV Repair/i,
  });

  assertJobExtraction(
    'Airtel TV repair job for 13 on 2nd December at 3:00 p.m. the estimate is Rs 1000 the customer name is Pinky',
    {
      customerName: 'Pinky',
      serviceMatch: /Airtel TV Repair/i,
      cost: 1000,
      appointmentHour: '2027-12-02T15:00:00+05:30',
    },
  );

  assertJobExtraction('TV repair kal 2 baje customer ka naam hai Rahul', {
    customerName: 'Rahul',
    serviceMatch: /TV Repair/i,
    appointmentHour: `${getIstDateStr(1)}T14:00:00+05:30`,
  });

  assertJobExtraction('AC repair parso dopahar 2 baje grahak cha naav Pinky aahe', {
    customerName: 'Pinky',
    serviceMatch: /AC Repair/i,
    appointmentHour: `${getIstDateStr(2)}T14:00:00+05:30`,
  });

  assertJobExtraction('Raj ke liye cal appointment book karo 2:00 ki AC repair', {
    customerName: 'Raj',
    serviceMatch: /AC/i,
    appointmentHour: `${getIstDateStr(1)}T14:00:00+05:30`,
  });

  assertJobExtraction(
    'Rani ke liye TV repair job add karo cal dopahar 2:00 the estimate is Rs 2000',
    {
      customerName: 'Rani',
      serviceMatch: /TV Repair/i,
      cost: 2000,
      appointmentHour: `${getIstDateStr(1)}T14:00:00+05:30`,
    },
  );

  assertJobExtraction(
    'Rahul ke liye AC repair ka job bnao cal Sham 4:00 estimated cost is Rs 2000',
    {
      customerName: 'Rahul',
      serviceMatch: /AC/i,
      cost: 2000,
      appointmentHour: `${getIstDateStr(1)}T16:00:00+05:30`,
    },
  );
});

test('customer name — missing and ambiguous', () => {
  const missing = parseJob('Kal dopahar TV repair karna hai, estimate 2000 rupaye');
  assert.equal(missing.intent, 'CREATE_JOB');
  assert.equal(missing.needsClarification, true);
  assert.ok(missing.missingFields.includes('customerName'));
  assert.match(missing.extracted.service || '', /TV Repair/i);
  assert.equal(missing.extracted.estimatedCost, 2000);

  const ambiguous = parseJob('Rahul aur Priya ke liye TV repair kal dopahar add karo');
  assert.equal(ambiguous.intent, 'CREATE_JOB');
  assert.equal(ambiguous.needsClarification, true);
  assert.ok(ambiguous.missingFields.includes('customerName'));
});

test('UPDATE_JOB_STATUS — working at customer home → In Progress', () => {
  const working = interpretDeterministically("I am working at Vikram's home");
  assert.equal(working.intent, 'UPDATE_JOB_STATUS');
  assert.equal(working.requiresConfirmation, true);
  assert.equal(working.extracted.jobStatus, 'In Progress');
  assert.match(working.extracted.customerName || '', /Vikram/i);
  assert.ok(working.extracted.jobId);

  const hinglish = interpretDeterministically('Anita ke ghar par hu, kaam kar raha hun');
  assert.equal(hinglish.intent, 'UPDATE_JOB_STATUS');
  assert.equal(hinglish.extracted.jobStatus, 'In Progress');
  assert.match(hinglish.extracted.customerName || '', /Anita/i);

  const fullName = interpretDeterministically('I am working at Vikram Patil home');
  assert.equal(fullName.intent, 'UPDATE_JOB_STATUS');
  assert.equal(fullName.requiresConfirmation, true);
  assert.equal(fullName.extracted.jobStatus, 'In Progress');
  assert.equal(fullName.extracted.customerName, 'Vikram Patil');
  assert.ok(fullName.extracted.jobId);
});

test('English task-for-customer + explicit AM/PM (regression)', () => {
  const tomorrow4Pm = `${getIstDateStr(1)}T16:00:00+05:30`;
  const tomorrow4Am = `${getIstDateStr(1)}T04:00:00+05:30`;

  assertJobExtraction(
    'add a task for Rahul to complete AC repair tomorrow at 4:00 p.m. and the estimate is 10000 rupees',
    {
      customerName: 'Rahul',
      serviceMatch: /AC Repair/i,
      cost: 10000,
      appointmentHour: tomorrow4Pm,
    },
  );

  const pmVariants: Array<[string, string]> = [
    ['AC repair for Rahul tomorrow at 4 PM, estimate 500', tomorrow4Pm],
    ['AC repair for Rahul tomorrow at 4:00 p.m., estimate 500', tomorrow4Pm],
    ['AC repair for Rahul tomorrow at 4 in the afternoon, estimate 500', tomorrow4Pm],
  ];
  for (const [transcript, expectedIso] of pmVariants) {
    const r = parseJob(transcript);
    assert.equal(r.extracted.customerName, 'Rahul', transcript);
    assert.equal(r.extracted.appointmentAt, expectedIso, transcript);
  }

  const amVariants: Array<[string, string]> = [
    ['AC repair for Rahul tomorrow at 4 AM, estimate 500', tomorrow4Am],
    ['AC repair for Rahul tomorrow at 4:00 a.m., estimate 500', tomorrow4Am],
    ['AC repair for Rahul tomorrow at 4 in the morning, estimate 500', tomorrow4Am],
  ];
  for (const [transcript, expectedIso] of amVariants) {
    const r = parseJob(transcript);
    assert.equal(r.extracted.customerName, 'Rahul', transcript);
    assert.equal(r.extracted.appointmentAt, expectedIso, transcript);
  }

  const forTo = parseJob('add a task for Suresh to fix TV tomorrow at 2 p.m.');
  assert.equal(forTo.extracted.customerName, 'Suresh Verma');
  assert.equal(forTo.extracted.appointmentAt, `${getIstDateStr(1)}T14:00:00+05:30`);
});

test('amounts — Rs, ₹, hazaar, English thousands', () => {
  const rs = parseJob('Ram ka TV repair add karo. Cost is Rs 2000.');
  assert.equal(rs.extracted.estimatedCost, 2000);

  const hazar = parseJob('Ram ka AC repair, do hazaar rupaye estimate.');
  assert.equal(hazar.extracted.estimatedCost, 2000);

  const english = parseJob('Ram called for TV repair, two thousand rupees estimate.');
  assert.equal(english.extracted.estimatedCost, 2000);
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});