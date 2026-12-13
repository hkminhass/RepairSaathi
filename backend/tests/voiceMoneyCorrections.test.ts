import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractCorrectedMoneyAmount, isMoneyCorrectionPhrase } from '../src/services/voiceMoneyCorrections.ts';

test('correction phrases detect no I said 2000', () => {
  assert.equal(isMoneyCorrectionPhrase('no i said 2000'), true);
  assert.equal(isMoneyCorrectionPhrase('make it 1500'), true);
});

test('not 200, 2000 picks 2000', () => {
  const r = extractCorrectedMoneyAmount('not 200, 2000', { field: 'estimate', priorValue: 200 });
  assert.equal(r.amount, 2000);
});

test('no i said 2000 after misheard 2', () => {
  const r = extractCorrectedMoneyAmount('no i said 2000', { field: 'estimate', priorValue: 2 });
  assert.equal(r.amount, 2000);
});

test('make it 1500 revises estimate', () => {
  const r = extractCorrectedMoneyAmount('no make it 1500', { field: 'estimate', priorValue: 150 });
  assert.equal(r.amount, 1500);
});

test('two thousand spoken', () => {
  const r = extractCorrectedMoneyAmount('actually two thousand', { field: 'estimate' });
  assert.equal(r.amount, 2000);
});

test('labeled amounts keep 200, 2000, and 20000 distinct', () => {
  assert.equal(extractCorrectedMoneyAmount('estimate 200', { field: 'estimate' }).amount, 200);
  assert.equal(extractCorrectedMoneyAmount('estimate 2000', { field: 'estimate' }).amount, 2000);
  assert.equal(extractCorrectedMoneyAmount('payment 20000', { field: 'payment' }).amount, 20000);
  assert.equal(extractCorrectedMoneyAmount('amount 2', { field: 'estimate' }).clarify?.low, 2);
  assert.equal(extractCorrectedMoneyAmount('amount 2', { field: 'estimate' }).clarify?.high, 2000);
});

test('correction phrase on small digit uses stated amount not clarify', () => {
  const r = extractCorrectedMoneyAmount('no i said 2000', { field: 'estimate', priorValue: 2 });
  assert.equal(r.amount, 2000);
  assert.equal(r.clarify, undefined);
});