import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { JobVoiceDraft } from '../src/services/voiceJobDraft.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repairsaathi-review-confirm-'));
process.env.DB_PATH = path.join(tmpDir, 'review-confirm.db');

const { interpretVoiceCommand } = await import('../src/services/voiceNlp.ts');
const { closeDb } = await import('../src/db/database.ts');

async function jobReadyForReview(): Promise<JobVoiceDraft> {
  const step1 = await interpretVoiceCommand('TV repair karna hai kal 2 baje dopahar. Cost 2000 rupaye.');
  const step2 = await interpretVoiceCommand('Ram', { jobDraft: step1.jobDraft as JobVoiceDraft });
  assert.equal(step2.requiresConfirmation, true);
  return step2.jobDraft as JobVoiceDraft;
}

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('job review — save kr do and noisy STT confirm', async () => {
  const draft = await jobReadyForReview();
  for (const phrase of ['yes', 'save kr do', 'yes save', 'confirm and save', 'sev kar do', 'sav kar do']) {
    const r = await interpretVoiceCommand(phrase, { jobDraft: draft });
    assert.equal(r.jobReviewConfirm, true, `expected confirm for: ${phrase}`);
  }
});