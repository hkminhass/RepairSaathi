import test from 'node:test';
import assert from 'node:assert/strict';
import { isVoiceActionCancelUtterance } from '../src/services/voiceActionCancel.ts';

test('action cancel phrases abort the in-flight flow', () => {
  for (const phrase of [
    'cancel',
    'cancel the job',
    'cancel the task',
    'cancel this job',
    'isko cancel karo',
    'job cancel karo',
    'task cancel',
    'chhod do',
    'रद्द करो',
    'no cancel',
  ]) {
    assert.equal(isVoiceActionCancelUtterance(phrase), true, phrase);
  }
});

test('create-job phrasing is not mistaken for abort', () => {
  for (const phrase of [
    'add a job for Rahul',
    'create a new job',
    'Rahul ka AC repair job add karo',
  ]) {
    assert.equal(isVoiceActionCancelUtterance(phrase), false, phrase);
  }
});