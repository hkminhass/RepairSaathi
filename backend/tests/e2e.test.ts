import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-test-'));
const testDbPath = path.join(tmpDir, 'test.db');
process.env.DB_PATH = testDbPath;

const { createApp } = await import('../src/index.ts');
const { closeDb } = await import('../src/db/database.ts');

async function startTestServer() {
  const app = createApp();
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test('RepairSaathi complete voice-first workflow, multilingual NLP, idempotency, and persistence', async () => {
  const { server, baseUrl } = await startTestServer();

  try {
    // 1. Health & Initial Seed Check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean };
    assert.equal(health.ok, true);

    const initialDashRes = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(initialDashRes.status, 200);
    const initialDash = (await initialDashRes.json()) as {
      stats: { totalCustomersCount: number; pendingCustomersCount: number; totalPendingPayments: number };
    };
    assert.equal(initialDash.stats.totalCustomersCount, 5);
    assert.equal(initialDash.stats.pendingCustomersCount, 4);

    // 2. Hackathon Demo Step 1: Create Customer & Job via Hinglish Voice
    const step1Interpret = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'Rahul ka AC repair job add karo. Kal subah 11 baje appointment hai. Estimate 1500 rupaye hai.',
      }),
    });
    assert.equal(step1Interpret.status, 200);
    const parsed1 = (await step1Interpret.json()) as {
      intent: string;
      requiresConfirmation: boolean;
      needsClarification: boolean;
      extracted: { customerName?: string; service?: string; estimatedCost?: number; jobStatus?: string; appointmentAt?: string };
    };
    assert.equal(parsed1.intent, 'CREATE_JOB');
    assert.equal(parsed1.requiresConfirmation, true);
    assert.equal(parsed1.needsClarification, false);
    assert.equal(parsed1.extracted.customerName, 'Rahul');
    assert.match(parsed1.extracted.service || '', /AC Repair/i);
    assert.equal(parsed1.extracted.estimatedCost, 1500);
    assert.equal(parsed1.extracted.jobStatus, 'Scheduled');
    assert.ok(parsed1.extracted.appointmentAt?.includes('T11:00:00+05:30'));

    const step1Confirm = await fetch(`${baseUrl}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'CREATE_JOB',
        transcript: 'Rahul ka AC repair job add karo. Kal subah 11 baje appointment hai. Estimate 1500 rupaye hai.',
        extracted: parsed1.extracted,
      }),
    });
    assert.equal(step1Confirm.status, 201);
    const created1 = (await step1Confirm.json()) as { ok: boolean; job: { id: number; customer_id: number; status: string } };
    assert.equal(created1.ok, true);
    assert.equal(created1.job.status, 'Scheduled');

    // 3. Hackathon Demo Step 2: Complete Rahul's job via Voice
    const step2Interpret = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Rahul ka kaam complete ho gaya.' }),
    });
    const parsed2 = (await step2Interpret.json()) as {
      intent: string;
      requiresConfirmation: boolean;
      extracted: { jobId?: number; jobStatus?: string };
    };
    assert.equal(parsed2.intent, 'UPDATE_JOB_STATUS');
    assert.equal(parsed2.requiresConfirmation, true);
    assert.equal(parsed2.extracted.jobStatus, 'Completed');

    const step2Confirm = await fetch(`${baseUrl}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_JOB_STATUS',
        transcript: 'Rahul ka kaam complete ho gaya.',
        extracted: parsed2.extracted,
      }),
    });
    assert.equal(step2Confirm.status, 200);
    const updated2 = (await step2Confirm.json()) as { job: { status: string } };
    assert.equal(updated2.job.status, 'Completed');

    // 4. Hackathon Demo Step 3: Record ₹500 partial payment + test idempotency
    const step3Interpret = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Rahul ne 500 rupaye diye.' }),
    });
    const parsed3 = (await step3Interpret.json()) as {
      intent: string;
      requiresConfirmation: boolean;
      extracted: { customerId?: number; paymentAmount?: number };
    };
    assert.equal(parsed3.intent, 'RECORD_PAYMENT');
    assert.equal(parsed3.extracted.paymentAmount, 500);

    const idemKey = 'test-rahul-pay-500';
    const step3Confirm = await fetch(`${baseUrl}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'RECORD_PAYMENT',
        transcript: 'Rahul ne 500 rupaye diye.',
        idempotency_key: idemKey,
        extracted: parsed3.extracted,
      }),
    });
    assert.equal(step3Confirm.status, 201);
    const paidRes = (await step3Confirm.json()) as { customer: { outstanding_balance: number; payment_status: string } };
    assert.equal(paidRes.customer.outstanding_balance, 1000);
    assert.equal(paidRes.customer.payment_status, 'Partially Paid');

    // Repeat submission with same idempotency_key must NOT record twice
    const duplicateConfirm = await fetch(`${baseUrl}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'RECORD_PAYMENT',
        transcript: 'Rahul ne 500 rupaye diye.',
        idempotency_key: idemKey,
        extracted: parsed3.extracted,
      }),
    });
    assert.equal(duplicateConfirm.status, 200);
    const dupBody = (await duplicateConfirm.json()) as { duplicate: boolean; customer: { outstanding_balance: number } };
    assert.equal(dupBody.duplicate, true);
    assert.equal(dupBody.customer.outstanding_balance, 1000);

    // 5. Hackathon Demo Step 4: Ask business questions from DB
    const q1Res = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Rahul ka kitna payment baaki hai?' }),
    });
    const q1 = (await q1Res.json()) as { intent: string; queryResult?: { answer: string } };
    assert.equal(q1.intent, 'CHECK_PENDING_PAYMENTS');
    assert.match(q1.queryResult?.answer || '', /1,000/);

    const q2Res = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Kitne customers ka payment abhi baaki hai?' }),
    });
    const q2 = (await q2Res.json()) as { intent: string; queryResult?: { answer: string; data: { pendingCustomersCount: number } } };
    assert.equal(q2.intent, 'CHECK_PENDING_PAYMENTS');
    assert.equal(q2.queryResult?.data.pendingCustomersCount, 5); // Priya, Suresh, Anita, Vikram, Rahul

    const q2bRes = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Kin customers ka payment abhi baaki hai?' }),
    });
    const q2b = (await q2bRes.json()) as { intent: string; queryResult?: { answer: string; data: { pendingCustomersCount: number } } };
    assert.equal(q2b.intent, 'CHECK_PENDING_PAYMENTS');
    assert.equal(q2b.queryResult?.data.pendingCustomersCount, 5);
    assert.doesNotMatch(q2b.queryResult?.answer || '', /Kin Customers/i);

    const q3Res = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Aaj kitne jobs hain?' }),
    });
    const q3 = (await q3Res.json()) as { intent: string; queryResult?: { data: { jobs: unknown[] } } };
    assert.equal(q3.intent, 'LIST_TODAYS_JOBS');
    assert.equal(q3.queryResult?.data.jobs.length, 3);

    const q4Res = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Is mahine kitna payment receive hua?' }),
    });
    const q4 = (await q4Res.json()) as { intent: string; queryResult?: { answer: string } };
    assert.equal(q4.intent, 'GET_DASHBOARD_SUMMARY');
    assert.match(q4.queryResult?.answer || '', /2,950/); // 850 + 1200 + 400 + 500 = 2,950

    // 6. Hindi Devanagari & Marathi Devanagari NLP checks
    const hindiRes = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'राहुल का एसी रिपेयर जॉब ऐड करो। कल सुबह 11 बजे अपॉइंटमेंट है। एस्टिमेट 1500 रुपये है।',
      }),
    });
    const hindiParsed = (await hindiRes.json()) as {
      intent: string;
      extracted: { customerName?: string; service?: string; estimatedCost?: number };
    };
    assert.equal(hindiParsed.intent, 'CREATE_JOB');
    assert.equal(hindiParsed.extracted.customerName, 'Rahul');
    assert.match(hindiParsed.extracted.service || '', /AC Repair/i);
    assert.equal(hindiParsed.extracted.estimatedCost, 1500);

    const marathiRes = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'राहुलचं काम पूर्ण झालं.' }),
    });
    const marathiParsed = (await marathiRes.json()) as {
      intent: string;
      extracted: { customerName?: string; jobStatus?: string };
    };
    assert.equal(marathiParsed.intent, 'UPDATE_JOB_STATUS');
    assert.equal(marathiParsed.extracted.customerName, 'Rahul');
    assert.equal(marathiParsed.extracted.jobStatus, 'Completed');

    // 7. Missing mandatory fields should ask clarification, not invent data
    const missingRes = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Naya job add karo' }),
    });
    const missingParsed = (await missingRes.json()) as { needsClarification: boolean; missingFields: string[] };
    assert.equal(missingParsed.needsClarification, true);
    assert.ok(missingParsed.missingFields.includes('customerName'));
    assert.ok(missingParsed.missingFields.includes('service'));

    // 8. Additional business queries + Customer CRUD + Settings + Demo Reset
    const tomorrowRes = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Kal ke pending jobs dikhao.' }),
    });
    const tomorrowParsed = (await tomorrowRes.json()) as { intent: string; queryResult?: { data: { jobs: unknown[] } } };
    assert.equal(tomorrowParsed.intent, 'LIST_UPCOMING_JOBS');
    assert.ok((tomorrowParsed.queryResult?.data.jobs.length || 0) >= 1);

    const apptRes = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Rahul ka appointment kab hai?' }),
    });
    const apptParsed = (await apptRes.json()) as { intent: string; queryResult?: { answer: string } };
    assert.equal(apptParsed.intent, 'GET_CUSTOMER_HISTORY');
    assert.match(apptParsed.queryResult?.answer || '', /Rahul/i);

    const custCreateRes = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Deepak Mehta', phone: '9820099887', address: 'Bandra West' }),
    });
    assert.equal(custCreateRes.status, 201);
    const deepak = (await custCreateRes.json()) as { id: number; name: string };
    assert.equal(deepak.name, 'Deepak Mehta');

    const custUpdateRes = await fetch(`${baseUrl}/api/customers/${deepak.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: 'VIP commercial client' }),
    });
    assert.equal(custUpdateRes.status, 200);

    const custDelRes = await fetch(`${baseUrl}/api/customers/${deepak.id}`, { method: 'DELETE' });
    assert.equal(custDelRes.status, 200);

    // 8b. Relative date/time extraction + self-correction
    const corrTime = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript:
          'Rahul ka AC repair job add karo. Kal subah 10 baje nahi, 11 baje appointment. Estimate 1500 rupaye hai.',
      }),
    });
    const corrTimeBody = (await corrTime.json()) as { extracted: { appointmentAt?: string } };
    assert.ok(corrTimeBody.extracted.appointmentAt?.includes('T11:00:00+05:30'));

    const corrDay = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'Rahul ka AC repair kal actually parso subah 11 baje. Estimate 1500 rupaye.',
      }),
    });
    const corrDayBody = (await corrDay.json()) as { extracted: { appointmentAt?: string } };
    const { getIstDateStr } = await import('../src/services/businessService.js');
    const parsoDate = getIstDateStr(2);
    assert.ok(corrDayBody.extracted.appointmentAt?.startsWith(`${parsoDate}T11:00`));

    const corrEst = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Naya job Rahul ke liye. Estimate 2000 nahi 1500 rupaye.' }),
    });
    const corrEstBody = (await corrEst.json()) as { extracted: { estimatedCost?: number } };
    assert.equal(corrEstBody.extracted.estimatedCost, 1500);

    const fillerRes = await fetch(`${baseUrl}/api/voice/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript:
          'umm achha Rahul um Rahul ka AC repair job add karo kal subah 11 baje appointment hai estimate 1500 rupaye',
      }),
    });
    const fillerBody = (await fillerRes.json()) as {
      intent: string;
      extracted: { customerName?: string; estimatedCost?: number };
    };
    assert.equal(fillerBody.intent, 'CREATE_JOB');
    assert.equal(fillerBody.extracted.customerName, 'Rahul');
    assert.equal(fillerBody.extracted.estimatedCost, 1500);

    const settingsRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_name: 'Vishwakarma Home Repairs', preferred_language: 'hi-IN' }),
    });
    assert.equal(settingsRes.status, 200);
    const updatedSettings = (await settingsRes.json()) as { business_name: string; preferred_language: string };
    assert.equal(updatedSettings.business_name, 'Vishwakarma Home Repairs');
    assert.equal(updatedSettings.preferred_language, 'hi-IN');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }

  // 8. Persistence across DB close + app restart
  const restarted = await startTestServer();
  try {
    const customersRes = await fetch(`${restarted.baseUrl}/api/customers?search=Rahul`);
    const customers = (await customersRes.json()) as Array<{ name: string; outstanding_balance: number; total_paid: number }>;
    assert.equal(customers.length, 1);
    assert.equal(customers[0].name, 'Rahul');
    assert.equal(customers[0].total_paid, 500);
    assert.equal(customers[0].outstanding_balance, 1000);
  } finally {
    await new Promise<void>((resolve) => restarted.server.close(() => resolve()));
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
