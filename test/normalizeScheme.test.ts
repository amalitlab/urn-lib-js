// urn-lib-js#69 (item 4): normalizeScheme replaces the leading `urn:` or `hrn:` with `ama:`, whatever follows, and does not depend
// on how long the legacy word is. The corpus pins the outputs; this pins the rule they follow: everything after the first colon is
// kept, byte for byte, and only a leading lowercase `urn:`/`hrn:` is rewritten.

import { describe, it, expect } from 'vitest';
import { normalizeScheme } from '../src/index.js';

describe('normalizeScheme', () => {
  const bodies = ['node:acme.com:mem:loc', 'memory:acme.com::specs', ':x', 'a:b:c', ''];
  it.each(['urn', 'hrn'])('keeps everything after the first colon of a leading %s:', (word) => {
    for (const body of bodies) {
      const input = `${word}:${body}`;
      expect(normalizeScheme(input)).toBe(`ama:${input.slice(input.indexOf(':') + 1)}`);
    }
  });
  it('rewrites the words to literal expected strings', () => {
    expect(normalizeScheme('urn:node:acme.com:mem:loc')).toBe('ama:node:acme.com:mem:loc');
    expect(normalizeScheme('hrn:memory:acme.com::specs')).toBe('ama:memory:acme.com::specs');
    expect(normalizeScheme('hrn::')).toBe('ama::');
  });
  it('passes through the canonical scheme, a bare value, and a scheme word that is not leading or not lowercase', () => {
    for (const input of ['ama:node:a.com:m:l', 'node:a.com:m:l', 'x:urn:a', 'HRN:node:a.com:m:l', ' hrn:node:a.com:m:l', 'hrnx:node']) {
      expect(normalizeScheme(input)).toBe(input);
    }
  });
});
