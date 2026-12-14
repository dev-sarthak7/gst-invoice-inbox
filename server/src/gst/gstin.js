const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// The 15th character of a GSTIN is a check digit calculated from the first 14.
export function gstinCheckDigit(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}
