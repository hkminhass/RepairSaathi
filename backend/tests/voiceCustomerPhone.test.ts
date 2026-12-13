import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-cust-phone-'));
process.env.DB_PATH = path.join(tmpDir, 'cust.db');

const { resetDemoData } = await import('../src/services/businessService.ts');
const { interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { createCustomer, getCustomerById } = await import('../src/services/businessService.ts');
const { closeDb } = await import('../src/db/database.ts');
const { extractCustomerPhoneFromText } = await import('../src/services/voiceUpdateDraft.ts');
const { tryRevisePendingConfirmation } = await import('../src/services/voicePendingConfirmation.ts');

test.beforeEach(() => resetDemoData());

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('preserves leading zero in phone extraction', () => {
  const n = extractCustomerPhoneFromText('Raj ka phone number add karo, that is 0105467893');
  assert.equal(n, '0105467893');
});

test('add karo updates existing customer without open job', () => {
  const c = createCustomer({ name: 'Raj Voicetest', phone: '9820000001', address: 'x' });
  const parsed = interpretDeterministically('Raj Voicetest ka phone number add karo, that is 0105467893');
  assert.equal(parsed.intent, 'UPDATE_CUSTOMER');
  assert.equal(parsed.requiresConfirmation, true);
  assert.equal(parsed.extracted.customerId, c.id);
  assert.equal(parsed.extracted.phone, '0105467893');
  assert.equal(parsed.updateDraft?.action, 'UPDATE_CUSTOMER_FIELD');
  assert.equal(getCustomerById(c.id)?.phone, '9820000001');
});

test('ambiguous raj customers are not auto-updated', () => {
  createCustomer({ name: 'Raj Amb A', phone: '9111111111', address: 'a' });
  createCustomer({ name: 'Raj Amb B', phone: '9222222222', address: 'b' });
  const parsed = interpretDeterministically('Raj ka mobile number 0105467893 kar do');
  assert.equal(parsed.needsClarification, true);
  assert.equal((parsed.ambiguousCustomers?.length ?? 0), 2);
  assert.equal(parsed.requiresConfirmation, false);
  assert.equal(parsed.updateDraft, undefined);
});

test('missing customer offers create when phone is present', () => {
  const parsed = interpretDeterministically('Rahul New ka phone number 9876543210 add karo');
  assert.equal(parsed.needsClarification, true);
  assert.match(parsed.clarificationQuestion || '', /create|bana|banau/i);
  assert.equal(parsed.extracted.phone, '9876543210');
});

test('confirm updates customer phone via API', async () => {
  const c = createCustomer({ name: 'Confirm Raj', phone: '', address: 'z' });
  const ready = interpretDeterministically('Confirm Raj ka phone 0105467893 add karo');
  assert.equal(ready.intent, 'UPDATE_CUSTOMER');
  const { createApp } = await import('../src/index.ts');
  const server = await new Promise<Server>((resolve) => {
    const app = createApp();
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const saved = await fetch(`${base}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'UPDATE_CUSTOMER',
        idempotency_key: 'cust-phone-1',
        extracted: ready.extracted,
        updateDraft: ready.updateDraft,
      }),
    });
    assert.equal(saved.status, 200);
    const body = (await saved.json()) as { message: string };
    assert.match(body.message, /updated successfully/i);
    assert.equal(getCustomerById(c.id)?.phone, '0105467893');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('confirmation revision uses corrected phone', () => {
  const c = createCustomer({ name: 'Revise Raj', phone: '9000000001', address: 'z' });
  const initial = interpretDeterministically('Revise Raj ka number 0105467893 hai');
  assert.ok(initial.updateDraft);
  const revised = tryRevisePendingConfirmation('No, 0105467894', {
    intent: initial.intent,
    extracted: initial.extracted,
    updateDraft: initial.updateDraft,
  });
  assert.equal(revised?.extracted.phone, '0105467894');
  assert.notEqual(revised?.updateDraft?.signature, initial.updateDraft?.signature);
});