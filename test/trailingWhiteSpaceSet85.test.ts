// urn-lib-js#85: tie the boundary gate's end-of-input rule to the written-out list of urn-lib-js#80 over EVERY UTF-16
// code unit, for every expected type. The corpus pins a chosen few characters per type; this pins the whole set, so
// the regex in src/qualify.ts, the corpus rows, the README and the list below cannot drift apart unseen.
//
// The list is written out here on purpose and NOT derived from TRAILING_WHITE_SPACE_RE: a test that reads the regex
// back cannot tell when the regex is wrong. It is the census's 26 characters (urn-lib-js#80, gate comment 8092862312).
//
// Measured, not guessed (the loop was run once over all 65,536 code units for each type before this file was written):
//  - the gate refuses, with a plain UrnNotQualifiedError (no parseCause), exactly the 26 listed code units, plus ':'
//    for seven of the types (a trailing ':' is an empty segment, refused by the shape rules; the `secret` base form
//    ends in a segment that takes it). ':' is therefore left out of the loop;
//  - no other code unit is refused, lone surrogates included, and no other error class is thrown;
//  - '@' and '#' are accepted at the end of the input (the federation and data-fragment rules judge them elsewhere),
//    so they stay in the loop as accepted code units.

import { describe, it, expect } from 'vitest';
import { assertFullyQualifiedUrn, UrnNotQualifiedError } from '../src/index.js';

const LISTED: readonly number[] = [
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, // tab, line feed, vertical tab, form feed, carriage return
  0x0020, 0x0085, 0x00a0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
];

// Neighbours nobody listed: they must stay accepted. Named so a failure says which one moved.
const NEIGHBOURS: ReadonlyArray<[string, number]> = [
  ['U+180E MONGOLIAN VOWEL SEPARATOR', 0x180e],
  ['U+001C', 0x001c], ['U+001D', 0x001d], ['U+001E', 0x001e], ['U+001F', 0x001f],
  ['U+2060 WORD JOINER', 0x2060],
  ['U+00AD SOFT HYPHEN', 0x00ad],
  ['U+200B ZERO WIDTH SPACE', 0x200b],
  ['- (hyphen)', 0x002d],
  ['. (dot)', 0x002e],
];

// A valid base form per expected type: the gate accepts it as written.
const BASES = {
  node: 'acme.com:specs:foo',
  edge: 'acme.com:specs:foo',
  memory: 'acme.com:specs',
  org: 'acme.com',
  user: 'holger',
  agent: 'acme.com:coding-agent',
  app: 'acme.com:myapp',
  secret: 'acme.com::mykey',
} as const;
type Type = keyof typeof BASES;
const TYPES = Object.keys(BASES) as Type[];

const hex = (c: number): string => `U+${c.toString(16).toUpperCase().padStart(4, '0')}`;

type Outcome = 'accepted' | 'refused-plain' | 'refused-with-cause' | 'other-error';
function outcomeOf(input: string, type: Type): Outcome {
  try {
    assertFullyQualifiedUrn(input, type);
    return 'accepted';
  } catch (e) {
    if (!(e instanceof UrnNotQualifiedError)) return 'other-error';
    return e.parseCause ? 'refused-with-cause' : 'refused-plain';
  }
}

describe('#85 the end-of-input rule over every UTF-16 code unit, per expected type', () => {
  it('the list is the 26 characters of #80, each once', () => {
    expect(LISTED.length).toBe(26);
    expect(new Set(LISTED).size).toBe(26);
  });

  it.each(TYPES)('%s: the base form is accepted as written', (type) => {
    expect(outcomeOf(BASES[type], type)).toBe('accepted');
  });

  it.each(TYPES)('%s: refused with a plain UrnNotQualifiedError exactly for the 26 listed code units', (type) => {
    const listed = new Set(LISTED);
    const wronglyAccepted: string[] = [];
    const wronglyRefused: string[] = [];
    const wrongShape: string[] = [];
    for (let c = 0; c <= 0xffff; c++) {
      if (c === 0x003a) continue; // ':' is refused by the shape rules, not by this rule (see the header)
      const outcome = outcomeOf(BASES[type] + String.fromCharCode(c), type);
      if (listed.has(c)) {
        if (outcome === 'accepted') wronglyAccepted.push(hex(c));
        else if (outcome !== 'refused-plain') wrongShape.push(`${hex(c)} ${outcome}`);
      } else if (outcome === 'accepted') {
        // fine
      } else {
        wronglyRefused.push(`${hex(c)} ${outcome}`);
      }
    }
    expect({ wronglyAccepted, wronglyRefused, wrongShape }).toEqual({
      wronglyAccepted: [],
      wronglyRefused: [],
      wrongShape: [],
    });
  });

  it.each(TYPES)('%s: the neighbours nobody listed stay accepted as the last character', (type) => {
    const moved = NEIGHBOURS.filter(([, c]) => outcomeOf(BASES[type] + String.fromCharCode(c), type) !== 'accepted').map(
      ([name]) => name,
    );
    expect(moved).toEqual([]);
  });

  it.each(TYPES)('%s: white space BEFORE an @<instance> is not judged by this rule (federation refusal, with its cause)', (type) => {
    // Only the last character of the input is judged: `<urn> @<instance>` ends in a letter, so it is refused by the
    // federation rule with its parseCause, exactly as `<urn>@<instance>` is, and not by the end-of-input rule.
    const bare = outcomeOf(`${BASES[type]}@other.example`, type);
    expect(bare).toBe('refused-with-cause');
    for (const c of [0x0020, 0x0009, 0x00a0, 0x3000, 0xfeff]) {
      expect(outcomeOf(`${BASES[type]}${String.fromCharCode(c)}@other.example`, type)).toBe(bare);
    }
  });
});
