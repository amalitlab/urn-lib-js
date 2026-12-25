// Scheme prefix (issue #239). `ama:` (Amalit Resource Name, AWS-`arn:`-style)
// is the CANONICAL prefix and the only one any emission path composes. The
// pre-rename `hrn:` and the legacy `urn:` are accepted on input forever — no
// deprecation — and normalize to `ama:`.

/** The canonical scheme prefix composed on every emission path. */
export const CANONICAL_SCHEME = 'ama';

/** The scheme emitted before the Hadron-to-Amalit rename, accepted on input forever. */
export const PRE_RENAME_SCHEME = 'hrn';

/** The legacy scheme prefix, accepted on input forever (issue #239). */
export const LEGACY_SCHEME = 'urn';

const SCHEME_PREFIX_RE = /^(?:ama|hrn|urn):/;
const NON_CANONICAL_SCHEME_RE = /^(?:urn|hrn):/;

/** True when the input leads with a scheme prefix (`ama:`, `hrn:` or legacy `urn:`). */
export function hasSchemePrefix(input: string): boolean {
  return SCHEME_PREFIX_RE.test(input);
}

/**
 * Rewrite a leading `hrn:` or legacy `urn:` scheme to canonical `ama:`. Inputs without a
 * scheme prefix (bare URNs) and already-canonical inputs pass through.
 */
export function normalizeScheme(input: string): string {
  // Replace the leading scheme word with a regex, not by slicing off a word's length: the result then does not depend on how long
  // the pre-rename or legacy word is.
  return input.replace(NON_CANONICAL_SCHEME_RE, `${CANONICAL_SCHEME}:`);
}
