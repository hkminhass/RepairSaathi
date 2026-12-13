import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-correction-'));
process.env.DB_PATH = path.join(tmpDir, 'corr.db');

const { setVoiceNlpTestNow } = await import('../src/services/voiceDateTime.ts');
const { interpretVoiceCommand, interpretDeterministically } = await import('../src/services/voiceNlp.ts');
const { tryRevisePendingConfirmation } = await import('../src/services/voicePendingConfirmation.ts');
const { createCustomer, createJob, getJobById, resetDemoData } = await import('../src/services/businessService.ts');
const { closeDb } = await import('../src/db/database.ts');

test.beforeEach(() => {
  setVoiceNlpTestNow('2026-11-29T10:00:00+05:30');
  resetDemoData();
});

test.after(() => {
  setVoiceNlpTestNow(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('READY quick-action conversation accepts estimate correction', async () => {
  let conv = (await interpretVoiceCommand('', { quickAction: 'CREATE_JOB' })).conversation;
  assert.ok(conv);
  let step = await interpretVoiceCommand('Meera Qtz', { conversation: conv });
  conv = step.conversation;
  step = await interpretVoiceCommand('AC repair', { conversation: conv });
  conv = step.conversation;
  step = await interpretVoiceCommand('today at 5 pm', { conversation: conv });
  conv = step.conversation;
  step = await interpretVoiceCommand('150', { conversation: conv });
  const readyConv = step.conversation;
  assert.equal(readyConv?.conversationStatus, 'READY');
  assert.equal(readyConv?.collectedSlots.estimatedCost, 150);

  const fixed = await interpretVoiceCommand('no make it 1500', { conversation: readyConv });
  assert.notEqual(fixed.conversation?.conversationStatus, 'EXPIRED');
  const cost = fixed.conversation?.collectedSlots.estimatedCost ?? fixed.extracted.estimatedCost;
  assert.equal(cost, 1500);
});

test('confirmation revision reissues update draft for estimate', () => {
  const customer = createCustomer({ name: 'Meera Qtz', phone: '9000000311', address: 'Y' });
  const job = createJob({
    customer_id: customer.id,
    service_type: 'AC Repair',
    appointment_at: '2026-12-02T11:00:00+05:30',
    estimated_cost: 500,
    status: 'Scheduled',
  });
  const initial = interpretDeterministically('Change the estimate to 2', { activeJobId: job.id });
  assert.equal(initial.updateDraft?.proposedValue, '2');
  const revised = tryRevisePendingConfirmation('No, I said 2000', {
    intent: initial.intent,
    extracted: initial.extracted,
    updateDraft: initial.updateDraft,
  });
  assert.ok(revised);
  assert.equal(revised?.updateDraft?.proposedValue, '2000');
  assert.notEqual(revised?.updateDraft?.signature, initial.updateDraft?.signature);
  assert.equal(getJobById(job.id)?.estimated_cost, 500);
});