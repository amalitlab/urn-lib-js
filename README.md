# @amalit/urn-lib-js

Amalit URN compose / parse / normalize for JavaScript & TypeScript.

Paired with [`urn-lib-go`](https://github.com/amalitlab/urn-lib-go). Both
implementations run the **same conformance corpus** (`fixtures/corpus.json`) —
the corpus is the contract, so the two languages cannot drift. This exists to
replace the copy-pasted URN parsers that had already drifted across
amalit-server / portal / docs / cli (amalit-server#239, #693).

## URN scheme

New URNs are always emitted with the `ama:` scheme. For input, `ama:`, the
pre-rename `hrn:` (Hadron Resource Name) and the legacy `urn:` are all accepted
forever and normalize to `ama:`. `ama`, `hrn` and `urn` are reserved root words (`hrn` and `urn`
were reserved before the rename; `ama` was added by it). An existing org or handle named `ama` stays readable but cannot be
created or renamed: parsing is lenient, creating is strict. Check before adopting. Refusal messages
name the canonical `ama:` spelling (for example `ama:mem:`); `hrn:` and `urn:` are accepted but are
not what a message tells a caller to write.

`isFlatV2` and `isParserCanonical` answer true only for the canonical `ama:` spelling, so
an `hrn:` or `urn:` input is false by design (it parses, but it does not round-trip).
`parseFor` keeps a stored row's URN as written (scheme differences are tolerated, #239), so a
store may hold both `hrn:` and `ama:` rows until its owner migrates them; this library does
not rewrite stored rows.

This is a breaking release of the package under its new name: `@amalit/urn-lib-js` starts at
0.1.0, and the `scheme` literal type of the parsed shapes is now `'ama'`. The old
`@hadron-memory/urn-lib-js` is deprecated in favour of it.

## Status

**Increment 1 — v1-parity core.** This release ports the pure, self-contained
slice of `amalit-server/src/lib/urn.ts` verbatim, behind the shared corpus:

- **scheme** — `CANONICAL_SCHEME`, `LEGACY_SCHEME`, `hasSchemePrefix`, `normalizeScheme`
- **registry** — the locked type registry (`URN_TYPES`, `ROLE_MARKERS`, `RESERVED_SLUGS`, …)
- **normalize** — `normalizeUrnForLookup`, `legacyMemoryUrnToCanonical`, `agentSlugFromUrn`
- **slug** — `validateAtomShape`, `validateUserSlug`, `validateOrgSlug` (requires a dotted root, #692), `validateUserHandle` (dot-free, #692), `deriveSlugFromName`
- **legacy** — `parseUrnInput`, `formatUrn`, `validateUrnType` (the pre-021 surface)
- **parser** — `parseUrn` (the canonical-form parser, D11 cats 1 + 4), `isParserCanonical`, `toParserCanonical`
- **compose** — `formatCanonicalUrn`, `composeNodeUrn`, `composeEdgeUrn`
- **display** — `parseDisplayUrn`, `DISPLAY_URN_TYPES` (the tolerant spec-010 chip parser/registry — separate from the strict canonical parser; falls back to `unknown` for unregistered display kinds)
- **errors** — `UrnParseError` + the machine-stable `UrnParseErrorReason` union

**Grammar-v2 flat forms** (amalit-server#694) are ported: `parseUrnV2` /
`composeUrnV2` / `isFlatV2` over `ama:<type>:<root>[:<segment>...]` (single
colon, no sigil), additive to the v1 surface.

**Per-entity v2 shapes** (amalit-server#696, decision D-2026-07-15-006) are
ported too:

- **secret** — two shapes, and the arity decides which: `ama:secret:<root>:<name>`
  (org/user root + exactly one name atom) and the App secret
  `ama:secret:<root>:app:<app-slug>:<name>` (the literal lowercase `app` marker,
  then the App's slug and the secret's name; urn-lib-js#40). `ama:secret:<root>:app`
  is still the flat secret named `app`. Two parts, four or more parts, and any other
  marker (`APP`, `memory`, `org`, `agent`, `user`) are refused, and the App shape
  never sits under a reserved root (`server`, `platform`, matched in any case). The #679 `::` spelling
  `<root>::<app|memory>:<slug>::<name>` is refused by `parseUrn`, never normalized.
  Build with `composeAppSecretUrnV2`; `parseSecretUrnV2` says whose it is
  (`{ownerKind: 'root', root, name}` or `{ownerKind: 'app', root, appSlug, name}`),
  so consumers never re-derive the arity rule. A well-formed URN of another type
  is refused as `wrong-type`.
- **apprun** — `ama:apprun:<root>:<app>:<run-id>` (fixed arity).
- **noderev** — `ama:noderev:<root>:<mem>:<loc...>:<rev>`, **end-anchored** (last
  atom is the revision id); decompose with `parseNodeRevUrnV2`.
- **node / edge** — `ama:<type>:<root>:<mem>:<loc...>` (a memory + at least one
  loc atom); the loc is an **opaque terminal** (an edge loc is never re-split
  into `source:target`).
- **`#data` fragment** — `<node-or-apprun-urn>#data` (node-data is a fragment of
  its parent, not a standalone type). `composeDataFragmentV2` always emits a
  canonical `ama:` URN, even from a legacy `urn:`-scheme parent.

`#696` demoted the v1 node-**part** type words (`data`, `condition`) to
fragments. That changed the spelling, not the meaning — so `parseUrn` maps a
fragmented flat-v2 URN onto the fragment's v1 type word:
`ama:node:<root>:<mem>:<loc>#data` parses as `type: 'data'` over the parent's
path, which is exactly the v1 `ama:data:<root>::<mem>::<loc>` reading of the
same resource. `parserCanonical` keeps the v2 form (fragment included), so it
round-trips. A fragment on a v2-**only** parent (`apprun`, `worker`) has no v1
type equivalent and keeps its `unknown-type` error; reach for `parseUrnV2` when
you need the parent type and fragment as separate fields.

Typed helpers: `composeSecretUrnV2`, `composeAppSecretUrnV2`, `parseSecretUrnV2`, `composeAppRunUrnV2`,
`composeWorkerUrnV2`, `composeTickerUrnV2`, `composeAgentTaskUrnV2`, `composeAppEventUrnV2`, `composeGrantUrnV2`,
`composeAppKeyUrnV2`, `composeEventCodeUrnV2`, `composeNodeRevUrnV2`, `composeDataFragmentV2`, and
`parseNodeRevUrnV2`.

Not yet ported (later increments, gated by the same corpus): legacy chain→flat
**normalization** + the stored alias map (amalit-server#697) and the unified
principal-**pool** enforcement (amalit-server#692).

## Getting a loc: use the decomposers, not `pathSegments`

`ParsedUrn.pathSegments` is a **raw split whose shape follows the input's
grammar** (#12). v1 input is split on `::`, so a segment may carry an internal
`:`; flat-v2 input is split on the single `:`, so every atom is its own element.
The two spellings of one resource therefore differ:

```ts
parseUrn('ama:node:acme.com::specs::cor:urn').pathSegments  // ['acme.com', 'specs', 'cor:urn']
parseUrn('ama:node:acme.com:specs:cor:urn').pathSegments    // ['acme.com', 'specs', 'cor', 'urn']
```

This affects every type whose v1 form permits an internal `:` inside a segment —
`memory` (valued role markers like `app-user:<id>`), `node`, and `edge`. `org`,
`user`, `agent`, `app`, `secret` and `asset` are identical under both grammars.

`splitNodeUrn` / `splitEdgeUrn` normalize across grammars and report a `#data`
fragment separately, so a caller never has to know which grammar it was handed:

```ts
splitNodeUrn('ama:node:acme.com::specs::cor:urn');       // { memoryUrn: 'acme.com:specs', loc: 'cor:urn' }
splitNodeUrn('ama:node:acme.com:specs:cor:urn');         // { memoryUrn: 'acme.com:specs', loc: 'cor:urn' }
splitNodeUrn('ama:node:acme.com:specs:cor:urn#data');    // { …, loc: 'cor:urn', fragment: 'data' }
```

An edge loc is an **opaque terminal** — `splitEdgeUrn` never re-splits it into
`source:target`. Use `parseUrnV2` when you want the v2 root / segments /
fragment as separate fields.

When a fragment is the **only** thing wrong with a URN, `parseUrn` says so with
the `fragment-unsupported` reason rather than leaking the v1 parser's complaint
about the `#` character:

```ts
parseUrn('ama:node:acme.com:mem:loc#bogus');  // UrnParseError, reason 'fragment-unsupported'
parseUrn('ama:worker:acme.com:eng:iris#data'); // 'unknown-type' — worker has no v1 form either way
```

The test is whether removing the fragment would make the input parse. If it
wouldn't, the original reason stands, so fixing what the error names always
moves you forward.

Both return `NodeLikeUrnParts` (node and edge share one shape). Under v1 the
memory may be **multi-segment**, and the terminal `::` segment is the loc:

```ts
splitNodeUrn('ama:node:mm.org::coding-app::coding-agent::app-mem::a:b');
// { memoryUrn: 'mm.org:coding-app:coding-agent:app-mem', loc: 'a:b' }
```

Both are **self-validating**: they reject an unregistered fragment word and a
fragment on an edge (only `node`/`apprun` may parent one), so they are never
more permissive than `parseUrn` for the same input.

The boundary gate (`assertFullyQualifiedUrn` and every `split…Urn` decomposer, `splitMemoryUrn` too) refuses a scheme
that is not written in lower case: any case of `ama:`, `hrn:` or `urn:` other than the lower-case spelling (`AMA:`,
`Hrn:`, `uRn:`), with `UrnNotQualifiedError` and no `parseCause`. As `parseUrn` does, it never reads one as a bare path.
It also refuses, the same way, any input whose first character is not an ASCII letter, an ASCII digit or `@` (the legacy
`@<handle>` owner): leading white space, an invisible character or punctuation is never read as part of the memory.
After that `@` sigil, bare or after a type prefix (`ama:node:@holger::notes::x`), comes an ASCII letter or digit, in any
case; anything else after it, or nothing, is refused the same way.
A **bare** input that begins `@ama:`, `@hrn:` or `@urn:` (the whole word, in any case) is refused the same way, before the federation
check, so it carries no `parseCause`; the doubled-colon form (`@ama::notes::x`) too, since it begins `@ama:`, and for every expected type. The prefixed form (`ama:node:@ama:notes:x`) and a
longer word (`@amanda:`) are unchanged; so the memory part `@ama:notes` that `splitNodeUrn` returns for the prefixed form is itself a bare input, and is
refused when fed back to `splitMemoryUrn` or `assertFullyQualifiedUrn`.
It also refuses, the same way, an input whose **last character** is white space (`ama:node:acme.com:specs:foo `, and the
bare form), **for every expected type**: node, edge and memory, and org, user, agent, app and secret too: a space, a tab, a newline, U+0085, U+00A0, U+FEFF and the other characters of `TRAILING_WHITE_SPACE_RE`,
which is written out in `src/qualify.ts`, not `\s` (JavaScript's `\s` misses U+0085 and Go's is ASCII only). Only the
last character of the input is judged: white space before a `#data` fragment or before an `@<instance>` is not trailing,
white space inside the URN is unchanged, and a trailing U+200B (or `-`, or `.`) stays accepted.

The gate is **read-tolerant of white space that is not the last character**, by ruling QAGD = b (Holger, 2026-12-26,
[urn-lib-js#80](https://github.com/amalitlab/urn-lib-js/issues/80#issuecomment-8102955829)): a stored loc with white space
inside it stays readable. A space, a tab, U+00A0 or U+0085 inside a node or edge loc is accepted, and `splitNodeUrn` and
`splitEdgeUrn` return the loc as written; so is a line feed or U+2028 in the flat spelling (`acme.com:specs:foo<LF>bar`). The `ama:`-prefixed spelling does **not** tolerate an inner line feed: it refuses it (the prefixed shape test is a `.+` without the
`s` flag), pinned as a refusal in the corpus as measured. It refuses an inner U+2028 too in this library, but a Go `.` accepts it, so
that one is not a shared row; whether to tolerate either is open until it is known whether a stored loc holds one. White space before a `#data` fragment (it stays in the
loc: `acme.com:specs:foo #data` splits into the loc `foo ` and the fragment `data`). As in the trailing rule, only the last
character of the input is judged. Refusing white space inside a loc that is being **written** is the write side's rule (the
server's), never the gate's. The shared corpus pins these as stays-accepted rows and that refusal (v41).

### Memory role markers: `splitMemoryUrn`

`splitMemoryUrn` is the memory counterpart. v2 leaves `mem` arity unconstrained
(amalit-server#698), so it does not guess container atoms from a leaf: it reads
the **five registry role markers** by their prefix atom. The marker is the first
atom after the root that is `priv`, `app-user`, `group-mem`, `system` or
`app-mem`. `priv` and `app-user` take an id, `group-mem` takes a slug, `system`
and `app-mem` take no value. The v1 `::` spelling and the flat v2 spelling return
the same parts:

```ts
splitMemoryUrn('ama:mem:mm.org::app1::ag1::app-user:sb');
splitMemoryUrn('ama:mem:mm.org:app1:ag1:app-user:sb');
// { memoryUrn: 'mm.org:app1:ag1:app-user:sb', container: ['mm.org', 'app1', 'ag1'],
//   marker: 'app-user', value: 'sb', trailing: [] }

splitMemoryUrn('ama:mem:mm.org:app1:ag1:system');
// { memoryUrn: 'mm.org:app1:ag1:system', container: ['mm.org', 'app1', 'ag1'], marker: 'system', trailing: [] }
```

`marker` and `value` are omitted when absent; `trailing` is the atoms after the
marker and its value (`[]` when none). An atom that is not one of the five is
**ordinary path, never an error**, because memory URNs are variable-length
(cor:urn:010:04): `...:priv:u1:extra` keeps marker `priv` and carries `extra` in
`trailing`, and `...:newclass:x` has no marker. A misspelt marker therefore reads
as path, and so does `anon`, which is a reserved prefix but not one of the five.
A valued marker with nothing after it (`...:ag1:priv`) is still a marker, with no
`value`; it is not refused. Like the node and edge decomposers it is
self-validating and throws `UrnNotQualifiedError`, and it refuses any `#`: a
memory has no fragment, and `parseUrn` refuses one too.

## Usage

```ts
import { normalizeUrnForLookup, validateOrgSlug, UrnParseError } from '@amalit/urn-lib-js';

normalizeUrnForLookup('acme.com::specs::cor:urn'); // 'acme.com:specs:cor:urn'

try {
  validateOrgSlug('Acme.com');
} catch (e) {
  if (e instanceof UrnParseError) console.log(e.reason); // 'slug-not-lowercase'
}
```

## The conformance corpus

`fixtures/corpus.json` is the source of truth for behavior. Each case is
`{ fn, in: [args], out?, throws? }` — `out` is the expected return, `throws` is
the expected `UrnParseError.reason`, and neither means a `void` call that must
not throw (the other fields are defined in the corpus's `_meta.note`).
`test/corpus.test.ts` runs every case against this implementation;
`urn-lib-go` runs the identical file. **Add behavior by adding a corpus case,
not by editing a test in one language.**

**npm is the package manager of record.** `package-lock.json` is the only
lockfile in the tree — don't add a second one.

```bash
npm install
npm test          # runs the corpus
npm run build
```

## Tickers and agent tasks (grammar v2)

`ama:ticker:<root>:<app-slug>:<ticker-slug>` and
`ama:agenttask:<root>:<app-slug>:<handle>` each have exactly two segments after
the root. Use `composeTickerUrnV2` with the ticker's permanent derived slug and
`composeAgentTaskUrnV2` with the task's handle, emitted lower case (ruling
0278): the URN is computed at read time from org, App and handle, entirely in
lower case, so `AT3.405` composes as `...:at3.405`. Both parse through
`parseUrnV2`, render their own display badge, and normalize a legacy `urn:`
prefix to `ama:`. They have no v1 equivalent; `parseUrn` rejects them with
`unknown-type`.

Task handles follow the shared URN atom rule (letters/digits, dots, underscores
and hyphens, at most 64 characters) and are task-scoped and permanent (ruling
0065). A 32-hex or cuid id is valid in the handle leaf; root-name registration
restrictions do not apply to that leaf. Parse stays case-insensitive about what
it is given and keeps the leaf verbatim; the lower-case form is the composer's
emission, not a parse normalization. That emission fold is ASCII-only (A-Z): a
handle containing a non-ASCII character (U+212A KELVIN SIGN or U+0130, say) is
left as typed and refused by the atom charset, exactly as before the ruling and
identically in urn-lib-go; the shared corpus (v25) pins both inputs as
`invalid-charset`. A Unicode-aware lower-case would fold both to plain ASCII.

## App events (grammar v2)

`ama:appevent:<root>:<app-slug>:<event-id>` addresses one event in an App's event
stream (cor:urn:010:01). It has exactly two segments after the root, like
`ama:agenttask`. Use `composeAppEventUrnV2` with the event's id. It parses
through `parseUrnV2`, renders its own display badge, normalizes a legacy `urn:`
prefix to `ama:`, and refuses a `#data` fragment. It is v2-only: `parseUrn`
rejects it with `unknown-type`. The event id is one URN atom (letters/digits,
dots, underscores and hyphens, at most 64 characters).

## Grants (grammar v2)

`ama:grant:<root>:<app-slug>:<grant-id>` addresses one grant in an App
(cor:urn:010:01, Grant row; ruling 0255 item 9). It has exactly two segments
after the root, like `ama:appevent`, with the App slug as the container and the
grant's id as the leaf. Use `composeGrantUrnV2` with the grant's id. It parses
through `parseUrnV2`, renders its own display badge, normalizes a legacy `urn:`
prefix to `ama:`, and refuses a `#data` fragment. The grant id is one ordinary
URN atom (letters/digits, dots, underscores and hyphens, at most 64
characters); there is no UUID-only rule. No other arity is defined, so an
org-wide grant has no URN here. Today `parseUrn` (v1) rejects `ama:grant` with
`unknown-type`; that is current behaviour, not a ruled rejection (grant being
greenfield v2-only is still Proposed in cor:urn:010:01).

## App keys (grammar v2)

`ama:appkey:<root>:<app-slug>:<key-id>` addresses one credential of an App
(cor:urn:010:01, App key row; Decided, Holger 2026-11-26, answer A on
amalit-server#4528). It has exactly two segments after the root, like
`ama:grant`, with the App slug as the container and the key's id as the leaf.
Use `composeAppKeyUrnV2` with the key's id. It parses through `parseUrnV2`,
renders its own display badge, normalizes a legacy `urn:` prefix to `ama:`,
and refuses a `#data` fragment. The key id is one ordinary URN atom under the
shared atom rule (see `validateAtomShape`); the server's Prisma default is a
cuid and its client extension mints its own ids, so more than one shape exists
and the library matches no id format. The leaf is never the key's label (free
text, renameable) and never its preview or hash (derived from the secret). The
URN is computed, not stored: renaming the App re-addresses every key (old
spellings keep resolving through the App's rename alias, `cor:urn:030:01`), so
persist the **key id**, not the URN string. It is v2-only: `parseUrn` rejects
it with `unknown-type`. The word `appkey` was already in the v2 type list before
this library release (reserved), so what this change adds is the arity rule,
the typed composer and the display badge.

## Root registration policy

`validateOrgSlug` admits dotted and undotted organization names. Both it and
`validateUserHandle` reject 32-hex/cuid-shaped roots (`root-id-shaped`) and the
reserved root words `ama`, `hrn` and `urn` (`reserved-word-slug`; the rename added only `ama`). New handles remain
dot-free. Bare-name, lowercase, charset and length checks remain in place.

Both also refuse a root whose lower-cased form **starts with `tmp-`** (`reserved-word-slug`; QAHQ = a, Holger 2026-12-27,
cor:urn:010:01): no person or org takes such a root, on any server, because a server's temporary handles use that prefix. It is
tested beside the reserved words and before the shape check, so a bare `tmp-` and `TMP-x` answer `reserved-word-slug`, and
`tmp-x.com` is refused as an org root too. It is a root rule only: `validateUserSlug` still accepts `tmp-x`, and parsing,
qualifying and formatting a URN whose root is `tmp-ab-cd` are unchanged (`ama:node:tmp-ab-cd:mem:loc` parses). **Release note:**
a caller must not run these validators on a name it already holds (a stored root or handle that starts with `tmp-`); they are
for claiming a new name. The shared corpus pins this from v42, byte for byte with urn-lib-go.

This is create/rename policy. Generic slug validation, URN parsing and
composition remain lenient so existing stored URNs and ID-shaped task leaves
still round-trip. The obsolete `org-root-not-dotted` reason is retired.

<a id="actions"></a>

## Event codes (grammar v2)

`ama:eventcode:<root>:<agent-slug>:<code>` has exactly two segments after the root:
the Team Agent's slug and the event code (cor:urn:010:01). Use
`composeEventCodeUrnV2`. It parses through `parseUrnV2`, renders its own display
badge, and normalizes a legacy `urn:` prefix to `ama:`. It has no v1
equivalent; `parseUrn` rejects it with `unknown-type`. Both segments follow the
shared URN atom rule (letters/digits, dots, underscores and hyphens, at most 64
characters).

The type was called `action` before v26. `ama:action:…` is never accepted or
normalized as a legacy spelling of `eventcode`: `action` is no longer a
registered type (the word stays reserved for grants), so the string is refused
like any unregistered type word (`unknown-type`; the unknown chip in
`parseDisplayUrn`).

## AI service configs (grammar v2)

`ama:aiconf:<owner-root>:<owner-kind>[:<owner-slug>]:<name>`: the owner kind
(an exact, lowercase first segment) decides the shape (cor:urn:010:01). `org`
takes `org:<name>` (`ama:aiconf:acme.com:org:default`); `app` and `agent` take
`<kind>:<owner-slug>:<name>` (`ama:aiconf:acme.com:app:mealplan:default`). Any
other kind is refused as `invalid-segment-shape`, `server` included: a
AmalitServer owner has no URN form, so the lib builds nothing for it. Under the
reserved roots `server` and `platform` the config takes exactly one part, the
name (`ama:aiconf:server:default`); no owner kind follows. A name is one atom
under the ordinary rule, so one ending in `-` or `_` is refused. Build with
`composeUrnV2('aiconf', root, ...parts)`. The lib checks shape only: whether the
kind matches the config's real owner is resolution (amalit-server#3857).

## Federation: `<urn>@<instance>` is refused (reserved, not built)

`@` is reserved as the cross-server delimiter (`cor:urn:010:02`): `<urn>@<instance>`
names an entity on an off-federation server. Resolving it is later work, so a
complete URN followed by `@<instance>` is refused with the typed reason
`federation-not-supported` (offending segment `@<instance>`). It is never parsed
and the suffix is never stripped back to a local URN:

```ts
parseUrn('ama:node:acme.com:mem:loc@other.example');   // reason 'federation-not-supported'
parseUrnV2('ama:user:holger@other.example');           // reason 'federation-not-supported'
parseUrn('ama:mem:a@b:slug');                          // 'unknown-type', as before
parseUrnV2('ama:secret:acme.com:app:ops:ke@y');        // 'invalid-charset', as before
```

The URN is the text before the **last** `@` (a v1 URN may carry an `@<handle>`
owner), judged by the same function: `parseUrn` takes either grammar,
`parseUrnV2` and its typed parsers take flat v2 only. The instance must be a
dotted hostname (two or more labels of letters, digits and inner hyphens).
Anything else keeps the reason it had before, and no accepted input changes.

The boundary gate refuses the same inputs. `assertFullyQualifiedUrn`, and
`splitNodeUrn` / `splitEdgeUrn` (which call it), throw `UrnNotQualifiedError`
whose `parseCause` is the `federation-not-supported` refusal, so a gate never
passes a federated URN as local and a decomposer never reports
`loc@other.example` as a loc. A bare input (no `ama:` prefix) is judged as the
expected type. The gate also refuses, with the same cause, when it would itself
accept the text before the last `@` for the expected type and the suffix is a
dotted hostname, even where `parseUrn` refuses that text (for example
`@holger:notes@other.example`). The grammar allows one suffix: an input
with stacked suffixes is refused with no `parseCause`. A suffix that is not a hostname keeps the answer
it had before:

```ts
assertFullyQualifiedUrn('ama:node:acme.com:mem:loc@other.example', 'node');
// UrnNotQualifiedError, parseCause.reason 'federation-not-supported'
```

`parseDisplayUrn` renders a chip and validates nothing: it shows a federated
input as given, suffix intact (never stripped).

## Releasing

A release is a pushed tag; nothing is published by hand and no npm token exists.

1. Set `version` in `package.json` (for example `0.0.27`) and merge it to `main`.
2. Tag the version-bump commit as `v` + the version, naming its SHA explicitly (a bare `git tag`
   tags whatever your local `HEAD` is), and push the tag:
   `git fetch origin main && git tag v0.0.27 <sha of the merged bump on origin/main> && git push origin v0.0.27`.
3. `.github/workflows/publish.yml` runs. Its `verify` job (no OIDC permission) refuses unless the
   tag is exactly `v` + the `package.json` version and the tagged commit is on `main`
   (`scripts/release-guard.sh`), then runs `npm ci`, `npm run typecheck` and `npm test` and packs
   the tarball. Its `publish` job, the only one with `id-token: write`, runs no repository code:
   it publishes that tarball with `npm publish --ignore-scripts`, authenticating to npm with
   GitHub's OIDC identity (trusted publishing). If two tags run out of order and npm refuses the older
   version, it is published under the dist-tag `older-than-latest` so `latest` stays on the newest.
4. Check the result with `npm view @amalit/urn-lib-js version`.

The workflow file must stay named `publish.yml`: npm's Trusted Publisher configuration
(organization `amalitlab`, repository `urn-lib-js`, workflow `publish.yml`) matches on it.

**Owner decision, not part of the build:** once the trusted publisher is configured, anyone who
can push a `v*` tag to this repository triggers a publish. Whether to restrict `v*` tag creation
with a repository ruleset is the package owner's call, to make before configuring npm. The
workflow that runs is the one in the tagged commit, so the guard stops a mistaken tag but not a
person who may push a tag to a commit that edits the workflow; a ruleset on `v*` tags, and
optionally protection rules on the `npm-publish` GitHub environment the publish job already uses
(named in npm's Trusted Publisher configuration if wanted), are what close that, and both are the
owner's to set.

## License

MIT © Baragaun, Inc.
