const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// State code, 5 letters and 4 digits and 1 letter of the PAN, entity number, the letter Z, check digit.
const FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// The 15th character of a GSTIN is a check digit calculated from the first 14.
export function gstinCheckDigit(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

export const hasGstinFormat = (gstin) => FORMAT.test(gstin);

/** Only meaningful for a GSTIN that already has the right format. */
export const hasValidCheckDigit = (gstin) => gstinCheckDigit(gstin.slice(0, 14)) === gstin[14];

/** Removes spaces and lower case, which printing and OCR add but which are never part of a GSTIN. */
export const normaliseGstin = (value) => (value ? value.replace(/\s/g, '').toUpperCase() : value);

// Characters that OCR commonly confuses, keyed by what was read.
const TO_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' };
const TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B' };
const DIGIT_POSITIONS = [0, 1, 7, 8, 9, 10];
const LETTER_POSITIONS = [2, 3, 4, 5, 6, 11, 13];

/**
 * Repairs a GSTIN that OCR misread, for example the letter O read as a zero.
 * It only swaps a character that is impossible in its position (a digit where a letter
 * must be, or the reverse), and keeps the result only if the check digit then matches.
 * A GSTIN that is printed wrongly on the invoice is therefore never "corrected".
 */
export function repairOcrGstin(value) {
  const gstin = normaliseGstin(value);
  if (!gstin || gstin.length !== 15 || hasGstinFormat(gstin)) return gstin;

  const chars = [...gstin];
  for (const i of DIGIT_POSITIONS) chars[i] = TO_DIGIT[chars[i]] ?? chars[i];
  for (const i of LETTER_POSITIONS) chars[i] = TO_LETTER[chars[i]] ?? chars[i];
  const repaired = chars.join('');

  return hasGstinFormat(repaired) && hasValidCheckDigit(repaired) ? repaired : gstin;
}
