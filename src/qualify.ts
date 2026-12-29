// API-boundary URN qualification (spec 022). Ported verbatim from amalit-server
// src/lib/urn.ts. assertFullyQualifiedUrn / splitNodeUrn throw
// UrnNotQualifiedError (distinct from UrnParseError) — the boundary gate.

import { UrnParseError } from './errors.js';
import { hasSchemePrefix } from './scheme.js';
import { V2_FRAGMENTS, FRAGMENT_PARENT_TYPES } from './v2.js';
import { parseUrn } from './parser.js';
import { isInstance } from './federation.js';

export type ExpectedUrnType =
  | 'org' | 'memory' | 'agent' | 'app' | 'node' | 'edge' | 'user' | 'secret';

const MIN_HIERARCHY_SEGMENTS: Record<ExpectedUrnType, number> = {
  org: 1, memory: 2, agent: 2, app: 2, node: 3, edge: 3, user: 1,
  // Secret: the v1 `::` shape is `<root>::<name>` (2). The #679 3-segment app-/memory-owned spelling is refused
  // by the parser (urn-lib-js#40); the App secret lives in the flat v2 grammar.
  secret: 2,
};

// Hints name the v2 grammar the platform emits (cor:urn:010:01); a node or edge example keeps its typed prefix because a
// bare v2 node URN is ambiguous. org and user have no hierarchy and carry no v1 note. urn-lib-go carries the same text.
const MIN_SEGMENTS_HINT: Record<ExpectedUrnType, string> = {
  org: '1 hierarchy segment (e.g., "acme.com")',
  memory: '2 hierarchy segments (org:memory, e.g., "ama:mem:acme.com:mmdata")',
  agent: '2 hierarchy segments (org:agent-slug, e.g., "ama:agent:acme.com:coding-agent")',
  app: '2 hierarchy segments (org:app-slug, e.g., "ama:app:acme.com:dev-app")',
  node: '3 hierarchy segments (org:memory:loc, e.g., "ama:node:acme.com:mmdata:review:sort-imports")',
  edge: '3 hierarchy segments (org:memory:loc, e.g., "ama:edge:acme.com:mmdata:intro:next")',
  user: '1 hierarchy segment (the handle, e.g., "holger")',
  secret: '2 hierarchy segments (owner root:name, e.g., "ama:secret:acme.com:stripe-key"); an App secret is spelled ama:secret:<root>:app:<app-slug>:<name>',
};

/** Said after every hint that is not for org or user, so the v2 example does not read as a refusal of v1 input. */
const V1_STILL_ACCEPTED = ' The v1 double-colon form is still accepted on input.';

/** Node-role types that alias for `node` at the qualification boundary (D11 cat 2). */
const NODE_ROLE_ALIASES: ReadonlySet<string> = new Set<string>([
  'abstract', 'partial', 'parent', 'plan', 'prompt', 'record', 'task', 'review',
  'chat', 'chat-message', 'config', 'conversation', 'event', 'goal', 'stage',
  'condition', 'data',
]);

/**
 * Thrown when a non-ID-shaped input fails URN qualification. Carries a stable
 * `code` (`URN_NOT_QUALIFIED`) — the cross-language contract handle — plus the
 * offending value, expected type, and any underlying parse cause.
 */
export class UrnNotQualifiedError extends Error {
  public readonly code = 'URN_NOT_QUALIFIED';
  public readonly offendingValue: string;
  public readonly expectedType: ExpectedUrnType | undefined;
  public readonly parseCause: UrnParseError | undefined;

  constructor(offendingValue: string, cause?: UrnParseError, expectedType?: ExpectedUrnType) {
    const fixHint = expectedType
      ? `Expected a ${expectedType} URN with at least ${MIN_SEGMENTS_HINT[expectedType]}.${expectedType === 'org' || expectedType === 'user' ? '' : V1_STILL_ACCEPTED}`
      : `Use the canonical form "ama:<type>:<root>[:<segment>...]", for example "ama:mem:acme.com:mmdata" — the owner root is mandatory at the API boundary.${V1_STILL_ACCEPTED}`;
    // A federated `<urn>@<instance>` (#27) keeps the gate's framing and says what it is (#53).
    super(cause?.reason === 'federation-not-supported'
      ? `URN "${offendingValue}" is not fully qualified: ${cause.message}`
      : `URN "${offendingValue}" is not fully qualified. ${fixHint}`);
    this.name = 'UrnNotQualifiedError';
    this.offendingValue = offendingValue;
    this.expectedType = expectedType;
    this.parseCause = cause;
  }
}

/**
 * The `federation-not-supported` refusal `parseUrn` gives `input`, or null.
 * A bare input (no `ama:`/`urn:` prefix, which this gate accepts) is judged as
 * the expected type: `<root>::<mem>::<loc>@other.example` for a node is
 * `ama:node:<root>::<mem>::<loc>@other.example`.
 * A flat bare memory takes the v2 type word `mem`, the only one parseUrn reads flat (urn-lib-go#37).
 */
function parserFederationRefusal(input: string, expectedType: ExpectedUrnType): UrnParseError | null {
  if (!input.includes('@')) return null;
  const typeWord = expectedType === 'memory' && !input.includes('::') ? 'mem' : expectedType;
  const candidate = hasSchemePrefix(input) ? input : `ama:${typeWord}:${input}`;
  try {
    parseUrn(candidate);
  } catch (err) {
    if (!(err instanceof UrnParseError)) throw err;
    if (err.reason !== 'federation-not-supported') return null;
    return candidate === input ? err : new UrnParseError(input, err.reason, err.offendingSegment);
  }
  return null;
}

/** An `@` straight after the type word is the `@<handle>` owner sigil, not a suffix (nor is a leading one). */
const BEFORE_SIGIL_RE = /^(?:ama|hrn|urn):[a-z][a-z0-9-]*:$/;

/** The index of the `@` of a trailing `@<instance>` suffix, or -1. */
function suffixStart(input: string): number {
  const at = input.lastIndexOf('@');
  if (at <= 0 || !isInstance(input.slice(at + 1))) return -1;
  return BEFORE_SIGIL_RE.test(input.slice(0, at)) ? -1 : at;
}

/**
 * `parseUrn` refuses some spellings this gate accepts (a two-atom `ama:memory:`,
 * a bare `@<handle>` owner), so its verdict alone let `<urn>@<instance>` pass as
 * local (#60). The rule: refuse when the gate would accept the text before the
 * last `@`. The grammar allows one suffix, so a text that itself ends in one is
 * refused outright, with no federation cause.
 */
function suffixFederationRefusal(input: string, expectedType: ExpectedUrnType): UrnParseError | null {
  const at = suffixStart(input);
  if (at === -1) return null;
  const core = input.slice(0, at);
  if (suffixStart(core) !== -1) throw new UrnNotQualifiedError(input, undefined, expectedType);
  return hasQualifiedShape(core, expectedType)
    ? new UrnParseError(input, 'federation-not-supported', input.slice(at))
    : null;
}

function hasQualifiedShape(input: string, expectedType: ExpectedUrnType): boolean {
  try {
    assertQualifiedShape(input, expectedType);
    return true;
  } catch (err) {
    if (!(err instanceof UrnNotQualifiedError)) throw err;
    return false;
  }
}

const QUAL_PREFIX_RE = /^(?:ama|hrn|urn):([a-z][a-z0-9-]*):(.+)$/;
const QUAL_PREFIX_STRIP_RE = /^(?:ama|hrn|urn):[a-z][a-z0-9-]*:(.+)$/;
const TRIPLE_COLON_RE = /:{3,}/;
/** What a scheme, a root or the legacy `@<handle>` owner may start with (cor:urn:010:01). */
const FIRST_CHARACTER_RE = /^[A-Za-z0-9@]/;
/** A scheme word in any case. Only finds a scheme to refuse; it qualifies nothing. */
const SCHEME_ANY_CASE_RE = /^(?:ama|hrn|urn):/i;
/** An `@<handle>` owner sigil, bare or after a type prefix, not followed by an ASCII letter or digit (cor:urn:010:01). */
const BAD_SIGIL_RE = /^(?:(?:ama|hrn|urn):[a-z][a-z0-9-]*:)?@(?![A-Za-z0-9])/;
/**
 * A bare input that begins `@ama:`, `@hrn:` or `@urn:`: the scheme word, whole, in any case, as the owner (#81 item 2). Bare input
 * only: after a type prefix (`ama:node:@ama:notes:x`) it is unchanged, and `@amanda:` is not this word. The word list is the one
 * of SCHEME_ANY_CASE_RE above, anchored after the `@` instead of at the start; keep the two in step.
 */
const BARE_SCHEME_WORD_OWNER_RE = /^@(?:ama|hrn|urn):/i;
/**
 * A white space character at the very end of the input (#80). The list is written out, not `\s`: JavaScript's `\s` misses
 * U+0085 and Go's is ASCII only, so a shorthand would make the two libraries differ. It names the characters the census
 * counted (tab, newline, U+000B, form feed, carriage return, space, U+0085, U+00A0, U+1680, U+2000 to U+200A, U+2028,
 * U+2029, U+202F, U+205F, U+3000, U+FEFF). It is NOT "must end in a letter or digit": stored locs can end in other
 * characters, and a trailing U+200B stays accepted. Without the `m` flag `$` is the end of the input, never a line end.
 */
const TRAILING_WHITE_SPACE_RE = /[\t\n\u000B\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]$/;

/**
 * Refuse `input` when its last character is white space: no `parseCause`, and before the federation check. It applies to
 * every expected type, not only node, edge and memory (the change manager's ruling on #84). It judges the
 * input AS GIVEN. `foo #data` is not trailing (the decomposers strip the fragment and name the text before it `foo `), and
 * neither is white space before an `@<instance>`.
 */
function refuseTrailingWhiteSpace(input: string, expectedType: ExpectedUrnType): void {
  if (TRAILING_WHITE_SPACE_RE.test(input)) throw new UrnNotQualifiedError(input, undefined, expectedType);
}

/**
 * Reject inputs intended as URNs that lack the fully-qualified shape for
 * `expectedType`. Checks SHAPE (segment count + structural integrity), not full
 * canonical grammar. Throws `UrnNotQualifiedError`. Callers MUST filter ID-shape
 * inputs before invoking this.
 */
export function assertFullyQualifiedUrn(input: string, expectedType: ExpectedUrnType): void {
  refuseTrailingWhiteSpace(input, expectedType);
  assertQualifiedBeforeEnd(input, expectedType);
}

/**
 * Every rule of `assertFullyQualifiedUrn` except the end-of-input one. The decomposers call it on the text before a
 * `#<fragment>`, whose last character is not the end of the input they were given (#80).
 */
function assertQualifiedBeforeEnd(input: string, expectedType: ExpectedUrnType): void {
  // Anything else in front (white space, an invisible character, punctuation) is refused, never read as part of the memory
  // (#76). A test of the first character, not a white-space list: a list misses characters and differs between languages.
  // Like the scheme rule below it comes before the federation check, so there is no `parseCause`.
  if (!FIRST_CHARACTER_RE.test(input)) throw new UrnNotQualifiedError(input, undefined, expectedType);

  // A scheme not written in lower case (`AMA:`, `Hrn:`) is refused, never read as a bare path (#74): the shape rules below
  // would take `AMA:node` for the memory. `ama`, `hrn` and `urn` are reserved roots in any case, so no bare path is lost,
  // and `parseUrn` refuses these too. It comes before the federation check, so `AMA:…@other.example` is refused for the
  // scheme, with no `parseCause`. Do not fold this into QUAL_PREFIX_RE with an `i` flag: that would accept them.
  if (SCHEME_ANY_CASE_RE.test(input) && !hasSchemePrefix(input)) {
    throw new UrnNotQualifiedError(input, undefined, expectedType);
  }

  // After the `@<handle>` sigil comes an ASCII letter or digit (#81): anything else (an invisible character, white space,
  // `-`, a second `@`, a non-ASCII letter, or nothing) was read into the memory. Like the rules above it comes before the
  // federation check, so there is no `parseCause`. The upper case stays accepted: handles are looked up lower-cased.
  if (BAD_SIGIL_RE.test(input)) throw new UrnNotQualifiedError(input, undefined, expectedType);

  // A bare `@ama:`, `@hrn:` or `@urn:` (#81 item 2): the scheme word is not a handle.
  // No `parseCause`, and before the federation check, like the rules above.
  if (BARE_SCHEME_WORD_OWNER_RE.test(input)) throw new UrnNotQualifiedError(input, undefined, expectedType);

  // `<urn>@<instance>` (#27): the shape check below never looks at the atom
  // charset, so on its own it would pass a federated URN as local (and the
  // decomposers would report `loc@other.example` as the loc). Refuse it here,
  // with the federation refusal as `parseCause`, before any shape rule.
  const federation = parserFederationRefusal(input, expectedType)
    ?? suffixFederationRefusal(input, expectedType);
  if (federation) throw new UrnNotQualifiedError(input, federation, expectedType);

  assertQualifiedShape(input, expectedType);
}

/** The shape rules alone, with no federation check. */
function assertQualifiedShape(input: string, expectedType: ExpectedUrnType): void {
  let path = input;
  let prefixType: string | null = null;
  const prefixMatch = input.match(QUAL_PREFIX_RE);
  if (prefixMatch) {
    prefixType = prefixMatch[1]!;
    path = prefixMatch[2]!;
  } else if (hasSchemePrefix(input)) {
    throw new UrnNotQualifiedError(input, undefined, expectedType);
  }

  if (prefixType === 'loc') {
    throw new UrnNotQualifiedError(input, undefined, expectedType);
  }

  if (prefixType !== null && prefixType !== expectedType) {
    const isNodeRoleAlias = expectedType === 'node' && NODE_ROLE_ALIASES.has(prefixType);
    // The grammar-v2 `mem` type word aliases `memory` at the boundary (#697
    // emission flip), so a v2-emitted `ama:mem:root:slug` qualifies as a memory.
    const isMemoryAlias = expectedType === 'memory' && prefixType === 'mem';
    if (!isNodeRoleAlias && !isMemoryAlias) {
      throw new UrnNotQualifiedError(input, undefined, expectedType);
    }
  }

  if (TRIPLE_COLON_RE.test(path)) {
    throw new UrnNotQualifiedError(input, undefined, expectedType);
  }

  const segments = path.includes('::') ? path.split('::') : path.split(':');
  if (segments.some((s) => s.length === 0)) {
    throw new UrnNotQualifiedError(input, undefined, expectedType);
  }
  if (segments.length < MIN_HIERARCHY_SEGMENTS[expectedType]) {
    throw new UrnNotQualifiedError(input, undefined, expectedType);
  }
}

/**
 * The decomposition of a node or edge URN. `loc` is GRAMMAR-NORMALIZED: both
 * `ama:node:acme.com::specs::cor:urn` and `ama:node:acme.com:specs:cor:urn`
 * yield `cor:urn`, so a caller never has to know which grammar it was handed.
 *
 * This is the reason to prefer these decomposers over `ParsedUrn.pathSegments`,
 * which is a RAW split whose shape follows the input grammar (#12).
 */
export interface NodeLikeUrnParts {
  /** The bare memory URN — `<org>:<memorySlug>`, or the full path for a
   * multi-segment memory (`<org>:<app>:<agent>:<role>`). */
  memoryUrn: string;
  /** The opaque loc within that memory, colon-joined. Never carries a fragment. */
  loc: string;
  /** Present only when the input carried a `#<fragment>` suffix (v2 `#data`). */
  fragment?: string;
}

/**
 * Split a fully-qualified node or edge URN. Shared by `splitNodeUrn` and
 * `splitEdgeUrn` — node and edge have the same `<root>::<mem>::<loc...>` shape,
 * and an edge loc is an opaque terminal (never re-split into `source:target`).
 */
function splitNodeLikeUrn(input: string, expectedType: 'node' | 'edge'): NodeLikeUrnParts {
  // Strip an optional trailing `#<fragment>` FIRST (#13). v2 spells node-data as
  // a `#data` fragment of its parent, and the decomposition below is purely
  // positional — left in place the fragment would ride along into the terminal
  // atom and produce `loc: 'cor:urn#data'`, which is not a loc: no memory
  // contains it, `#` is outside the atom charset, and a caller using it as a
  // lookup key gets a silent miss. The v1 spelling of the same resource
  // (`ama:data:<root>::<mem>::<loc>`) yields a clean loc, so folding the
  // fragment in would make one resource decompose two different ways.
  let fragment: string | undefined;
  let urn = input;
  const hashIdx = input.indexOf('#');
  if (hashIdx !== -1) {
    fragment = input.slice(hashIdx + 1);
    urn = input.slice(0, hashIdx);
    // Validate the fragment against the SAME rules `parseUrnV2` enforces, before
    // stripping it. Otherwise these decomposers — which are self-validating by
    // contract — would be more permissive than `parseUrn` for the same input,
    // silently accepting `#bogus` (not a registered fragment word) or a fragment
    // on an edge (only node/apprun may parent one) and handing back a clean loc.
    if (!V2_FRAGMENTS.has(fragment) || !FRAGMENT_PARENT_TYPES.has(expectedType)) {
      throw new UrnNotQualifiedError(input, undefined, expectedType);
    }
  }

  // The end of the input as given, not of the text before a `#<fragment>` (#80): `foo #data` is not trailing white space.
  refuseTrailingWhiteSpace(input, expectedType);
  assertQualifiedBeforeEnd(urn, expectedType);

  const prefixMatch = urn.match(QUAL_PREFIX_STRIP_RE);
  const path = prefixMatch ? prefixMatch[1]! : urn;

  // v1 hierarchy (`::`) vs flat v2 (single `:`) — and the two grammars put the
  // memory/loc boundary in DIFFERENT places, so they can't share one rule:
  //
  //   v1: the TERMINAL `::` segment is the opaque loc and everything before it
  //       is the memory path, which may be multi-segment
  //       (`<org>::<app>::<agent>::<role>::<loc>` — see the parser, where only
  //       the final segment is unbounded). Slicing a fixed two segments here
  //       silently moved most of a multi-segment memory into the loc.
  //   v2: `ama:<type>:<root>:<mem>:<loc...>` — the memory is exactly ONE atom
  //       after the root, and everything past it is the loc.
  //
  // Both still normalize to the same `loc` for the common 3-part case, which is
  // the whole point of preferring these over `pathSegments`.
  const isV1 = path.includes('::');
  const parts = isV1 ? path.split('::') : path.split(':');
  const out: NodeLikeUrnParts = isV1
    ? {
        memoryUrn: parts.slice(0, -1).join(':'),
        loc: parts[parts.length - 1]!,
      }
    : {
        memoryUrn: `${parts[0]!}:${parts[1]!}`,
        loc: parts.slice(2).join(':'),
      };
  if (fragment !== undefined) out.fragment = fragment;
  return out;
}

/**
 * Split a fully-qualified node URN into its memory URN and the loc within that
 * memory. Self-validating (calls `assertFullyQualifiedUrn(input, 'node')`).
 * The returned `memoryUrn` is the bare `<org>:<memorySlug>` form; a `#data`
 * fragment is reported separately rather than folded into `loc` (#13).
 */
export function splitNodeUrn(input: string): NodeLikeUrnParts {
  return splitNodeLikeUrn(input, 'node');
}

/**
 * Split a fully-qualified edge URN into its memory URN and the loc within that
 * memory (#12). Same shape as `splitNodeUrn` — the edge loc is an OPAQUE
 * terminal and is never re-split into `source:target`.
 */
export function splitEdgeUrn(input: string): NodeLikeUrnParts {
  return splitNodeLikeUrn(input, 'edge');
}

/** The five registry role markers the memory accessor reads, and whether each takes a value (#12). */
const MEMORY_MARKER_TAKES_VALUE: Readonly<Record<MemoryRoleMarker, boolean>> = {
  priv: true, 'app-user': true, 'group-mem': true, system: false, 'app-mem': false,
};

/**
 * The decomposition of a memory URN. Grammar-normalized: the v1 `::` spelling
 * and its flat v2 spelling return the same parts (cor:urn:010:04).
 */
export type MemoryRoleMarker = 'priv' | 'app-user' | 'group-mem' | 'system' | 'app-mem';

export interface MemoryUrnParts {
  /** The bare memory URN, flat and colon-joined: `<root>:<atom>...`. */
  memoryUrn: string;
  /** The atoms before the role marker; every atom of the path when there is no marker. */
  container: string[];
  /** One of `priv`, `app-user`, `group-mem`, `system`, `app-mem`. Omitted when the path has none. */
  marker?: MemoryRoleMarker;
  /** The marker's value: the id of `priv` and `app-user`, the slug of `group-mem`. Omitted for `system`, `app-mem` and when there is no marker. */
  value?: string;
  /** The atoms after the marker and its value. `[]` when there are none. */
  trailing: string[];
}

/**
 * Split a fully-qualified memory URN into its container path, role marker and
 * the marker's value (#12). Self-validating (`assertFullyQualifiedUrn(input, 'memory')`), and a `#` fragment is refused.
 *
 * v1 spells a valued marker as ONE `::` segment with an internal `:`
 * (`mm.org::app1::ag1::app-user:sb`) and v2 spells every atom separately, so
 * `ParsedUrn.pathSegments` differs between the two. Here both are flattened to
 * atoms first. The marker is the first atom after the root that is one of the
 * five registry markers (a slug cannot be a marker word, so no container atom
 * is mistaken for one). `priv`, `app-user` and `group-mem` take the next atom
 * as their value; `system` and `app-mem` take none. A valued marker with nothing after
 * it is still a marker, with no `value` (never refused; pinned in the corpus). An atom that is not one of
 * the five is ordinary path, never an error (memory URNs are variable-length,
 * cor:urn:010:04), so a misspelt marker reads as path and `anon` does too.
 */
export function splitMemoryUrn(input: string): MemoryUrnParts {
  // A memory has no fragment (only node and apprun parent one) and `#` is outside the atom charset, so `priv:u1#data`
  // would otherwise ride into the value. `parseUrn` refuses it too (`fragment-unsupported`). The refusal here is the
  // qualification error with NO `parseCause`, the same as the node and edge decomposers give a fragment they do not accept (#13).
  if (input.includes('#')) throw new UrnNotQualifiedError(input, undefined, 'memory');
  assertFullyQualifiedUrn(input, 'memory');
  const prefixMatch = input.match(QUAL_PREFIX_STRIP_RE);
  const path = prefixMatch ? prefixMatch[1]! : input;
  const atoms = path.replace(/::/g, ':').split(':');

  const at = atoms.findIndex((a, i) => i > 0 && Object.hasOwn(MEMORY_MARKER_TAKES_VALUE, a));
  const out: MemoryUrnParts = { memoryUrn: atoms.join(':'), container: atoms, trailing: [] };
  if (at === -1) return out;

  const marker = atoms[at]! as MemoryRoleMarker;
  out.container = atoms.slice(0, at);
  out.marker = marker;
  let next = at + 1;
  if (MEMORY_MARKER_TAKES_VALUE[marker] && next < atoms.length) out.value = atoms[next++]!;
  out.trailing = atoms.slice(next);
  return out;
}
