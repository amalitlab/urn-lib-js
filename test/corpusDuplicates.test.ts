// urn-lib-js#69 (item 1, with urn-lib-go#49): no two corpus cases call the same function with the same arguments. A repeat runs
// twice and proves nothing the first did not; the rename once left three (validateOrgSlug "HRN", hasSchemePrefix
// "hrn:node:...", normalizeScheme "hrn:memory:..."). fixtures/corpus.json is shared byte for byte with urn-lib-go, which runs
// the same check, so a duplicate cannot enter through either language.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const corpusPath = fileURLToPath(new URL('../fixtures/corpus.json', import.meta.url));
const { cases } = JSON.parse(readFileSync(corpusPath, 'utf8')) as { cases: { fn: string; in: unknown[] }[] };

describe('the shared corpus', () => {
  it('has no two cases with the same function and arguments', () => {
    const seen = new Map<string, number>();
    const repeats: string[] = [];
    cases.forEach((c, i) => {
      const key = `${c.fn} ${JSON.stringify(c.in)}`;
      const first = seen.get(key);
      if (first !== undefined) repeats.push(`case ${i} repeats case ${first}: ${key}`);
      else seen.set(key, i);
    });
    expect(repeats).toEqual([]);
  });
});
