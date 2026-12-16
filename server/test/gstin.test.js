import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  gstinCheckDigit,
  hasGstinFormat,
  hasValidCheckDigit,
  normaliseGstin,
  repairOcrGstin,
} from '../src/gst/gstin.js';

// A published example GSTIN with a known check digit.
const VALID = '27AAPFU0939F1ZV';

test('calculates the check digit of a known GSTIN', () => {
  assert.equal(gstinCheckDigit(VALID.slice(0, 14)), 'V');
  assert.equal(hasValidCheckDigit(VALID), true);
  assert.equal(hasValidCheckDigit('27AAPFU0939F1ZA'), false);
});

test('recognises the GSTIN format', () => {
  assert.equal(hasGstinFormat(VALID), true);
  assert.equal(hasGstinFormat('27AAPFU0939F1Z'), false, 'too short');
  assert.equal(hasGstinFormat('27AAPFU0939F1XV'), false, '14th character must be Z');
  assert.equal(hasGstinFormat('2AAAPFU0939F1ZV'), false, 'state code must be two digits');
});

test('normalising removes spaces and lower case', () => {
  assert.equal(normaliseGstin(' 27aapfu0939f1 zv'), VALID);
  assert.equal(normaliseGstin(null), null);
});

test('repairs characters that OCR put in an impossible position', () => {
  assert.equal(repairOcrGstin('27AAPFUO939F1ZV'), VALID, 'letter O among the PAN digits');
  assert.equal(repairOcrGstin('27AAPFU0939F12V'), VALID, 'digit 2 instead of the fixed Z');
});

test('leaves a misread GSTIN alone when the repair does not satisfy the check digit', () => {
  // Swapping the 5 for an S gives a well-formed GSTIN, but not one whose check digit is V.
  assert.equal(repairOcrGstin('27AAPFU093951ZV'), '27AAPFU093951ZV');
});

test('never repairs a GSTIN that is well formed but has a wrong check digit', () => {
  assert.equal(repairOcrGstin('27AAPFU0939F1ZA'), '27AAPFU0939F1ZA');
});
