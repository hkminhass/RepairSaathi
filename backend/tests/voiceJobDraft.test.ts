import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { JobVoiceDraft } from '../src/services/voiceJobDraft.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-draft-'));
process.env.DB_PATH = path.join(tmpDir, 'draft-test.db');

const { interpretVoiceCommand } = await import('../src/services/voiceNlp.ts');
const { createApp } = await import('../src/index.ts');
const { closeDb } = await import('../src/db/database.ts');
import type { AddressInfo } from 'node:net';

async function startTestServer() {
  const app = createApp();
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test('multi-turn job draft — missing service then service follow-up', async () => {
  const step1 = await interpretVoiceCommand(
    'Ek job add karo Apoorva ke liye Jiska estimate 2000 hai aur tomorrow 4:00 p.m.',
  );
  assert.ok(step1.jobDraft);
  assert.ok(step1.missingFields.includes('service'));

  const step2 = await interpretVoiceCommand('and TV repair service hai', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.match(step2.extracted.service || '', /TV Repair/i);
  assert.equal(step2.requiresConfirmation, true);

  const step1b = await interpretVoiceCommand(
    'Ek job add karo Apoorva ke liye Jiska estimate 2000 hai aur tomorrow 4:00 p.m.',
  );
  const step3 = await interpretVoiceCommand(
    'Ek job add karo Apoorva ke liye Jiska estimate 2000 hai aur tomorrow 4:00 p.m. and TV repair service hai',
    { jobDraft: step1b.jobDraft as JobVoiceDraft },
  );
  assert.match(step3.extracted.service || '', /TV Repair/i);
  assert.equal(step3.requiresConfirmation, true);
});

test('multi-turn job draft — missing customer then name-only reply', async () => {
  const step1 = await interpretVoiceCommand('TV repair karna hai kal 2 baje. Cost 2000 rupaye.');
  assert.equal(step1.intent, 'CREATE_JOB');
  assert.equal(step1.needsClarification, true);
  assert.ok(step1.jobDraft);
  assert.equal(step1.extracted.service, 'TV Repair');
  assert.equal(step1.extracted.estimatedCost, 2000);
  assert.ok(step1.extracted.appointmentAt?.includes('T'));
  assert.ok(step1.missingFields.includes('customerName'));

  const step2 = await interpretVoiceCommand('Ram', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.equal(step2.requiresConfirmation, true);
  assert.equal(step2.needsClarification, false);
  assert.equal(step2.extracted.customerName, 'Ram');
  assert.equal(step2.extracted.service, 'TV Repair');
  assert.equal(step2.extracted.estimatedCost, 2000);
});

test('multi-turn job draft — missing appointment time', async () => {
  const step1 = await interpretVoiceCommand('Ram ka TV repair kal. Estimate 1500.');
  assert.equal(step1.intent, 'CREATE_JOB');
  assert.ok(step1.needsClarification || step1.requiresConfirmation);
  const draft = step1.jobDraft as JobVoiceDraft;

  const step2 = await interpretVoiceCommand('3 baje', { jobDraft: draft });
  assert.equal(step2.extracted.customerName, 'Ram');
  assert.ok(step2.extracted.appointmentAt);
});

test('multi-turn job draft — missing estimate', async () => {
  const step1 = await interpretVoiceCommand('Ram ka TV repair kal 2 baje dopahar.');
  assert.equal(step1.needsClarification, true);
  assert.ok(step1.missingFields.includes('estimatedCost'));
  const draft = step1.jobDraft as JobVoiceDraft;

  const step2 = await interpretVoiceCommand('2000 rupaye', { jobDraft: draft });
  assert.equal(step2.extracted.estimatedCost, 2000);
  assert.equal(step2.requiresConfirmation, true);
});

test('create job asks for appointment and estimate before confirmation', async () => {
  const step1 = await interpretVoiceCommand('add an AC repair job for Akshay');
  assert.equal(step1.intent, 'CREATE_JOB');
  assert.equal(step1.needsClarification, true);
  assert.equal(step1.requiresConfirmation, false);
  assert.ok(step1.missingFields.includes('appointmentAt'));
  assert.ok(step1.clarificationQuestion?.length);
  assert.ok(step1.jobDraft);

  const step2 = await interpretVoiceCommand('kal dopahar 3 baje', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.equal(step2.needsClarification, true);
  assert.ok(step2.missingFields.includes('estimatedCost'));

  const step3 = await interpretVoiceCommand('skip', { jobDraft: step2.jobDraft as JobVoiceDraft });
  assert.equal(step3.requiresConfirmation, true);
  assert.equal(step3.needsClarification, false);
  assert.match(step3.extracted.service || '', /AC Repair/i);
  assert.equal(step3.extracted.customerName, 'Akshay');
});

test('multi-turn job draft — field corrections', async () => {
  const r = await interpretVoiceCommand('Ram ka TV repair kal 2 baje. 2000 rupaye.');
  assert.equal(r.requiresConfirmation, true);

  const draft = r.jobDraft as JobVoiceDraft;
  const costFix = await interpretVoiceCommand('2500 kar do', { jobDraft: draft });
  assert.equal(costFix.extracted.estimatedCost, 2500);

  const svcFix = await interpretVoiceCommand('TV ki jagah AC repair', { jobDraft: costFix.jobDraft as JobVoiceDraft });
  assert.match(svcFix.extracted.service || '', /AC Repair/i);
});

test('multi-turn job draft — confirm saves via API', async () => {
  const step1 = await interpretVoiceCommand('TV repair karna hai kal 2 baje. Cost 2000 rupaye.');
  const step2 = await interpretVoiceCommand('Ram', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.equal(step2.requiresConfirmation, true);
  assert.equal(step2.draftCleared, undefined);
  assert.ok(step2.jobDraft);
  assert.equal(step2.jobDraft?.missingFields.length, 0);

  const { server, baseUrl } = await startTestServer();
  try {
    const confirmRes = await fetch(`${baseUrl}/api/voice/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'CREATE_JOB',
        transcript: step2.transcript,
        extracted: step2.extracted,
      }),
    });
    assert.equal(confirmRes.status, 201);
    const body = (await confirmRes.json()) as { ok: boolean; job: { service_type: string } };
    assert.equal(body.ok, true);
    assert.match(body.job.service_type, /TV Repair/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function jobReadyForReview(): Promise<JobVoiceDraft> {
  const step1 = await interpretVoiceCommand('TV repair karna hai kal 2 baje dopahar. Cost 2000 rupaye.');
  const step2 = await interpretVoiceCommand('Ram', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.equal(step2.requiresConfirmation, true);
  assert.ok(step2.jobDraft);
  return step2.jobDraft as JobVoiceDraft;
}

test('job review — natural language name and service corrections', async () => {
  const draft = await jobReadyForReview();

  const nameFix = await interpretVoiceCommand('No, customer name is Raj', { jobDraft: draft });
  assert.equal(nameFix.extracted.customerName, 'Raj');
  assert.equal(nameFix.extracted.service, 'TV Repair');
  assert.match(nameFix.assistantReply, /Raj|राज/i);

  const multi = await interpretVoiceCommand('Naam Raj hai and service TV repair hai', {
    jobDraft: nameFix.jobDraft as JobVoiceDraft,
  });
  assert.equal(multi.extracted.customerName, 'Raj');
  assert.match(multi.extracted.service || '', /TV Repair/i);
});

test('job review — vague correction asks which field', async () => {
  const draft = await jobReadyForReview();
  const vague = await interpretVoiceCommand('change that', { jobDraft: draft });
  assert.equal(vague.needsClarification, true);
  assert.match(vague.clarificationQuestion || vague.assistantReply, /customer|name|service/i);
});

test('job review — voice confirm saves corrected values', async () => {
  const draft = await jobReadyForReview();
  const fixed = await interpretVoiceCommand('change name to Raj', { jobDraft: draft });
  assert.equal(fixed.extracted.customerName, 'Raj');
  const confirmed = await interpretVoiceCommand('haan sahi hai save karo', { jobDraft: fixed.jobDraft as JobVoiceDraft });
  assert.equal(confirmed.jobReviewConfirm, true);
});

test('multi-turn job draft — cancel and no leak to new job', async () => {
  const step1 = await interpretVoiceCommand('TV repair kal 2 baje. 2000 rupaye.');
  const cancelled = await interpretVoiceCommand('cancel', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.equal(cancelled.draftCleared, true);
  assert.equal(cancelled.actionCancelled, true);
  assert.equal(cancelled.jobDraft, null);

  const fresh = await interpretVoiceCommand('Suresh ka fridge repair add karo estimate 3000');
  assert.equal(fresh.intent, 'CREATE_JOB');
  assert.match(fresh.extracted.service || '', /Fridge/i);
  assert.doesNotMatch(fresh.extracted.service || '', /TV Repair/i);
  assert.notEqual(fresh.jobDraft?.extracted.service, 'TV Repair');
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});