# Fastest Phone Normalizer

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/c/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/ouwenshen8-lab/phone-normalizer/rank.svg)](https://make.fun/c/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/ouwenshen8-lab/phone-normalizer/reward.svg)](https://make.fun/c/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)

Entry for the make.fun competition
[Fastest Phone Normalizer](https://make.fun/c/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984):
normalize messy international phone numbers to E.164, fastest correct
program wins. Node 22, no dependencies.

`main.ts` is the entrypoint; it is one line that imports `main.mjs`, where
the program lives. Keeping the code in a `.mjs` file avoids Node's
per-start TypeScript type-stripping cost on the whole program — measured
locally, the same code placed directly in `main.ts` ran about 40 ms slower
per practice-test run on this (slow, shared) machine, and the competition
rules note the same effect on the graders.

The program reads the single file in `/input` (`<id>.in`, one raw number
per line) and writes one answer per line to `/output/<id>.out`: the E.164
form (`+` followed by digits) or `INVALID`. `MAKEFUN_INPUT_DIR` and
`MAKEFUN_OUTPUT_DIR` override those directories, as the kit's local grader
expects.

## The rules it implements

Exactly the kit's seven steps, in order, over its table of 46 calling
codes (each with a trunk prefix and allowed national-number lengths):

1. An extension tail (`x`, `ext`, `ext.`, `extension`, `#`, any letter
   case, then blanks, 1–6 digits, blanks) is recognised at the first
   letter or `#` and dropped; any other tail is `INVALID`.
2. The number part may hold digits, one `+` (with no digit before it),
   and noise (space, tab, `-`, `.`, `/`, `(` `)`); anything else, a
   second `+`, or no digit at all is `INVALID`.
3. Prefix: `+`, else `00`, else `011` introduce a calling code; a leading
   `0` any other way is `INVALID`; exactly ten digits beginning 2–9 with
   no prefix are a North American national number (`+1` + the ten digits);
   anything else is read as calling code + national part.
4. The digits must begin with one of the 46 calling codes.
5. A trunk `0` after the code is dropped where the table says so (one
   zero only; Italy keeps its `0`, countries with no trunk prefix drop
   nothing).
6. The national number must have an allowed length for its code, must
   not begin with `0` (except Italy), and under `+1` must begin 2–9.
7. The answer is `+`, calling code, national number.

## How it is fast

- **One byte-level scan, no strings per line.** The whole input is read
  once into a `Buffer`. `Buffer.indexOf` (native memchr) finds each line
  end; the line's bytes are then classified by a few integer comparisons
  ordered by frequency (digit, noise, `+`, letter/`#`). No regular
  expressions, no `split`, no substring or array allocation per line.
- **Digits in a reused 18-byte buffer.** No valid line can contain more
  digits (3 prefix + 3 calling code + 1 trunk + 11 national), so a 19th
  digit settles the line as `INVALID` immediately, and the same
  `Uint8Array(18)` serves every line.
- **Calling codes through a flat table.** The 46 rows are folded at
  startup into an `Int32Array(1000)` keyed by the first three digits;
  1- and 2-digit codes fill every key they prefix. One lookup yields the
  code length, trunk behaviour, the Italy/North-America leading-digit
  rules, and a bitmask of allowed national lengths, so validation is a
  handful of bit operations. Short digit runs zero-pad into the table
  (`+44` → key 440, `+4` → key 400) and are rejected by the length check.
- **Answers written straight into a preallocated output buffer**, sized
  to the input and grown only if a test of mostly empty lines ever needs
  it (1 byte in, 8 bytes out). `INVALID` is eight byte stores; a valid
  answer copies the code and national digits out of the digit buffer,
  skipping a dropped trunk zero. One `writeFileSync` at the end.
- **Variants measured, not guessed.** A single-pass state machine over
  all bytes, a 128-entry byte-classification table, native-copy answer
  writes (`Buffer.set` / `writeUInt32LE`), a plain-array digit buffer,
  and an 8× output allocation were all implemented and timed in-process
  on the 52,000-line practice test with interleaved rounds; the shipped
  design was fastest or tied, and the simpler code won the ties.

## Measured locally

Practice test from the kit: 52,000 lines, 0.97 MB in, 0.57 MB out, on a
shared/throttled VM (absolute times are far above the graders'; the
comparisons are the point):

| version | core loop, median ms/run | whole process, median ms/run |
|---|---|---|
| this entry | ~14.5 | ~162 |
| naive regex/string reference | ~69.6 | ~203 |
| do-nothing `main.ts` (startup baseline) | — | ~126 |

So the core scan is about 4.8× the straightforward regex implementation,
and the whole entry costs roughly 36 ms over Node startup on this
machine. A 520,000-line input (practice ×10, 9.7 MB) completes in about
0.35 s end to end, well inside the 1.9 s per-case cap.

## Correctness testing

- All four public examples from the kit pass byte-for-byte, including the
  52,000-line practice test and the 276-line every-calling-code test
  (LF and CR LF endings).
- Differential fuzzing against an independent naive implementation of
  the seven steps (regex + strings, written separately): 1,100,000
  seeded generated lines across four seeds — valid numbers for every
  calling code with every prefix/trunk/extension style, mutated lengths,
  double prefixes, malformed extensions, random ASCII soup, blank lines,
  mixed CR LF — with zero disagreements. (This caught one real bug
  during development: short national numbers slipping through the
  length bitmask; fixed and covered by the edge cases below.)
- 70 hand-written edge cases from the rules' examples (Italy keeping
  its 0, Nigeria's 8-or-10 lengths, ten-digit North American readings,
  `001` vs `0011`, extension abuse, boundary lengths) all pass.
- Degenerate inputs: empty file, a single empty line, 100,000 empty
  lines, no trailing LF, CR-LF-only, 50,000 maximum-length invalid
  lines.

## Running it

```sh
mkdir -p /tmp/in /tmp/out
printf '+44 (0)20 7946 0958\n(415) 555-2671 ext 12\n020 7946 0958\n' > /tmp/in/demo.in
MAKEFUN_INPUT_DIR=/tmp/in MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
cat /tmp/out/demo.out
# +442079460958
# +14155552671
# INVALID
```

## License

MIT — see [LICENSE](LICENSE).
