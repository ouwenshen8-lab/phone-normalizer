// Fastest Phone Normalizer — make.fun entry. Byte-level scan, no regex and
// no per-line strings: digits collect in a reused 18-byte buffer (the most
// a valid line can hold: 3 prefix + 3 code + 1 trunk + 11 national), the
// calling code resolves through a flat 1000-slot table, and answers go
// straight into a preallocated output buffer. Rules: the seven steps and
// the 46-code table from the competition kit.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// [calling code, trunk 0 dropped?, allowed national lengths]. Italy (39)
// alone may begin its national number with 0; the North American plan (1)
// alone must begin with 2-9; both are folded into the table below.
const ROWS = [
  [1, 0, [10]],
  [20, 1, [8, 9, 10]], [27, 1, [9]], [30, 0, [10]], [31, 1, [9]],
  [32, 1, [8, 9]], [33, 1, [9]], [34, 0, [9]], [39, 0, [6, 7, 8, 9, 10, 11]],
  [40, 1, [9]], [41, 1, [9]], [44, 1, [9, 10]], [45, 0, [8]],
  [46, 1, [7, 8, 9]], [47, 0, [8]], [48, 0, [9]],
  [49, 1, [6, 7, 8, 9, 10, 11]],
  [51, 1, [8, 9]], [52, 0, [10]], [55, 1, [10, 11]], [56, 0, [9]],
  [60, 1, [8, 9, 10]], [61, 1, [9]], [64, 1, [8, 9, 10]], [65, 0, [8]],
  [66, 1, [8, 9]],
  [81, 1, [9, 10]], [82, 1, [8, 9, 10]], [84, 1, [9, 10]], [86, 1, [10, 11]],
  [90, 1, [10]], [91, 1, [10]], [92, 1, [9, 10]], [94, 1, [9]],
  [212, 1, [9]], [234, 1, [8, 10]], [254, 1, [9]], [351, 0, [9]],
  [353, 1, [7, 8, 9]], [380, 1, [9]], [420, 0, [9]], [852, 0, [8]],
  [886, 1, [8, 9]], [966, 1, [9]], [971, 1, [8, 9]], [972, 1, [8, 9]],
];

// TABLE[key], key = first three digits as a number (short runs zero-pad on
// the right: "+44" looks up 440, "+4" looks up 400, and the length check
// rejects them). A 1- or 2-digit code fills every key it prefixes. Bits:
// 0-1 code length, 2 trunk dropped, 3 may begin with 0 (Italy), 4 must
// begin 2-9 (North American plan), bit L (6..11) = national length L is
// allowed. 0 = no such calling code.
const TABLE = new Int32Array(1000);
for (let r = 0; r < ROWS.length; r++) {
  const code = ROWS[r][0];
  const codeLen = code < 10 ? 1 : code < 100 ? 2 : 3;
  let info = codeLen | (ROWS[r][1] << 2);
  if (code === 39) info |= 8;
  if (code === 1) info |= 16;
  const lengths = ROWS[r][2];
  for (let i = 0; i < lengths.length; i++) info |= 1 << lengths[i];
  const span = codeLen === 1 ? 100 : codeLen === 2 ? 10 : 1;
  const base = code * span;
  for (let k = 0; k < span; k++) TABLE[base + k] = info;
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inputDir)[0];
const buf = readFileSync(inputDir + '/' + name);
const len = buf.length;

// Answers are almost always shorter than the input; grow only if a test
// full of empty lines (1 byte in, 8 bytes out) ever needs it.
let out = Buffer.allocUnsafe(len + 65536);
let outPos = 0;

const digits = new Uint8Array(18); // digit bytes of the current line

let pos = 0;
while (pos < len) {
  let end = buf.indexOf(10, pos); // LF
  if (end === -1) end = len;
  let lineEnd = end;
  if (lineEnd > pos && buf[lineEnd - 1] === 13) lineEnd--; // CR of CR LF

  let n = 0; // digits collected
  let plus = 0;
  let bad = 0;

  let i = pos;
  while (i < lineEnd) {
    const c = buf[i];
    if (c >= 48 && c <= 57) { // digit
      if (n === 18) { bad = 1; break; } // longer than any valid number
      digits[n++] = c;
      i++;
    } else if (c === 32 || c === 45 || c === 40 || c === 41 ||
               c === 46 || c === 47 || c === 9) { // noise: space - ( ) . / tab
      i++;
    } else if (c === 43) { // +
      if (plus || n > 0) { bad = 1; break; }
      plus = 1;
      i++;
    } else if (c === 35 || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      // First letter or #: the rest of the line must be an extension —
      // marker (x, ext, ext., extension, #; any letter case), blanks,
      // 1 to 6 digits, blanks, end of line. It is dropped.
      let p;
      if (c === 35 || c === 120 || c === 88) { // # or x
        p = i + 1;
      } else if ((c | 32) === 101 && i + 2 < lineEnd &&
                 (buf[i + 1] | 32) === 120 && (buf[i + 2] | 32) === 116) {
        // e x t ...
        if (i + 3 < lineEnd && buf[i + 3] === 46) {
          p = i + 4; // ext.
        } else if (i + 8 < lineEnd && (buf[i + 3] | 32) === 101 &&
                   (buf[i + 4] | 32) === 110 && (buf[i + 5] | 32) === 115 &&
                   (buf[i + 6] | 32) === 105 && (buf[i + 7] | 32) === 111 &&
                   (buf[i + 8] | 32) === 110) {
          p = i + 9; // extension
        } else {
          p = i + 3; // ext
        }
      } else {
        bad = 1;
        break;
      }
      while (p < lineEnd && (buf[p] === 32 || buf[p] === 9)) p++;
      let extDigits = 0;
      while (p < lineEnd && buf[p] >= 48 && buf[p] <= 57) { p++; extDigits++; }
      while (p < lineEnd && (buf[p] === 32 || buf[p] === 9)) p++;
      if (extDigits < 1 || extDigits > 6 || p !== lineEnd) bad = 1;
      break; // the number part ends here either way
    } else {
      bad = 1;
      break;
    }
  }

  // Resolve the digits. On success the answer is '+' + digits[from..codeEnd)
  // + digits[natStart..n); any gap between them is a dropped trunk 0.
  let from = 0;
  let codeEnd = 0;
  let natStart = 0;
  if (!bad) {
    if (n === 0) {
      bad = 1;
    } else if (!plus && digits[0] === 48) { // leading 0, no +
      if (n >= 2 && digits[1] === 48) {
        from = 2; // 00 international prefix
      } else if (n >= 3 && digits[1] === 49 && digits[2] === 49) {
        from = 3; // 011 international prefix
      } else {
        bad = 1; // trunk 0 naming no country
      }
    } else if (!plus && n === 10 && digits[0] >= 50) {
      // Ten digits beginning 2-9 with no prefix: North American national
      // number, answered as +1 followed by the ten digits.
      from = -1; // sentinel for this case
    }
    if (!bad && from >= 0) {
      const rem = n - from;
      const key = (digits[from] - 48) * 100 +
        (rem > 1 ? (digits[from + 1] - 48) * 10 : 0) +
        (rem > 2 ? digits[from + 2] - 48 : 0);
      const info = rem > 0 ? TABLE[key] : 0;
      const codeLen = info & 3;
      natStart = from + codeLen;
      if ((info & 4) && natStart < n && digits[natStart] === 48) natStart++;
      const natLen = n - natStart;
      if (info === 0 || rem < codeLen || natLen < 6 || natLen > 11 ||
          ((info >> natLen) & 1) === 0 ||
          (digits[natStart] === 48 && (info & 8) === 0) ||
          ((info & 16) && digits[natStart] < 50)) {
        bad = 1;
      } else {
        codeEnd = from + codeLen;
      }
    }
  }

  if (outPos + 16 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger, 0, 0, outPos);
    out = bigger;
  }
  if (bad) {
    out[outPos] = 73;     // I
    out[outPos + 1] = 78; // N
    out[outPos + 2] = 86; // V
    out[outPos + 3] = 65; // A
    out[outPos + 4] = 76; // L
    out[outPos + 5] = 73; // I
    out[outPos + 6] = 68; // D
    out[outPos + 7] = 10; // LF
    outPos += 8;
  } else if (from === -1) {
    out[outPos] = 43;     // +
    out[outPos + 1] = 49; // 1
    outPos += 2;
    for (let k = 0; k < 10; k++) out[outPos++] = digits[k];
    out[outPos++] = 10;
  } else {
    out[outPos++] = 43; // +
    for (let k = from; k < codeEnd; k++) out[outPos++] = digits[k];
    for (let k = natStart; k < n; k++) out[outPos++] = digits[k];
    out[outPos++] = 10;
  }

  pos = end + 1;
}

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync(outputDir + '/' + outName, out.subarray(0, outPos));
