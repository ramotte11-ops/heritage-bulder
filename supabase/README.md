# HERITAGE data foundation (Mission 002)

This document explains the schema in `migrations/`, why it's shaped the
way it is, what it protects and how, and how to work with it. It is the
source of truth for the database — **not** the Supabase dashboard. If a
real Supabase project's schema ever drifts from what's in Git, Git wins:
reset the project from these migrations rather than editing the dashboard
by hand.

No Supabase project exists yet at the end of Mission 002. Everything in
this document has been validated locally, without any external account —
see [Local testing](#local-testing).

## Schema overview

```
owners ──────┬─< entitlements
             │
             └──< memorials >── entitlement_id (unique) ──> entitlements
                      │      ├─< media
                      │      ├─< messages
                      │      ├─(1:1)─ memorial_drafts
                      │      └─(1:1, optional)─ memorial_published_snapshots
```

`memorials.entitlement_id` is the *only* link between an entitlement and
its memorial — see "Entitlement ⟷ memorial" below.

| Table | Purpose | Rows |
|---|---|---|
| `owners` | The person who manages one or more memorials. | One per person (by email). |
| `entitlements` | The right to create exactly one memorial, from one purchase — records `offer_id`, never a skin (Mission 006). | One per purchase. |
| `memorials` | The core entity: identity, configuration, status, slug. | One per memorial. |
| `memorial_drafts` | The content currently being edited. Never public. | Exactly one per memorial (auto-created). |
| `memorial_published_snapshots` | The current live content. What visitors read. | At most one per memorial (present only once published). |
| `media` | Photo metadata and upload lifecycle, over the private `memorial-media` bucket (Mission 030). | Many per memorial. |
| `messages` | Visitor condolences / testimonials / memory messages (no form yet). | Many per memorial. |

Every table, column, and constraint carries an inline comment in its
migration file explaining *why*, not just what — read the migrations
themselves for the full rationale; this file summarizes the decisions
that span multiple tables.

## Key design decisions

**Owner identity is HERITAGE's own, not Supabase Auth's.** `owners.id` is
what every other table links to. `owners.auth_user_id` is a nullable,
unconstrained (no foreign key) reference to Supabase Auth's user id — a
pointer *out*, not the identity itself. If HERITAGE ever moves off
Supabase Auth, only this one column, and how it gets populated, changes.
Nothing else does. `current_owner_id()` (defined in
`20260829152000_owners.sql`) resolves "who is making this request" once,
so every RLS policy calls that function instead of repeating the
`auth_user_id = auth.uid()` lookup.

**Draft and published content are separate tables, not two columns.**
This makes it structurally impossible for a public policy to leak draft
content — the public read policy exists only on
`memorial_published_snapshots`, a table that never holds draft data. Two
plain row-level policies achieve the same guarantee that would otherwise
need column-level security (a view).

**Content is JSONB, not one table per section.** Section content shapes
(Hero copy, gallery items, ...) aren't designed yet — that's Builder
work. A JSONB payload keyed by section id lets that shape evolve without
a migration per change, while the section IDs themselves stay governed by
`config/sections.ts` / `lib/sections.ts`, not by this schema. A fully
relational model would lock in six-plus tables' worth of content shape
today, for a problem V1 doesn't have yet.

**`memorial_published_snapshots` holds one row per memorial, not a
version history.** Republishing overwrites `content`/`published_at`. If
full version history is ever needed, it's a new table added later — this
schema doesn't foreclose that, it just doesn't build it now.

**Entitlement ⟷ memorial has exactly one source of truth:
`memorials.entitlement_id`.** It is `NOT NULL UNIQUE` — every memorial
has exactly one entitlement, and no two memorials can share one, which
together are exactly "1 Entitlement → 0 or 1 Memorial." `entitlements`
carries no `memorial_id` column at all (Mission 002 correction — an
earlier version of this schema had one, a second pointer back to the
same relationship, removed because two pointers for one relationship is
two sources of truth that can silently disagree, for no benefit V1
needs). An entitlement's memorial, if it has one, is found with
`select * from memorials where entitlement_id = ...` — already indexed
by that column's own `UNIQUE` constraint, so this is not a slower query,
just a lookup in the other direction.

One consequence worth naming: `entitlements.status`/`redeemed_at` are
bookkeeping the future redemption flow is responsible for keeping
truthful (e.g. setting `status = 'redeemed'` when it creates a
memorial) — the database does not itself derive `status` from whether a
matching memorial exists. That was already true before this correction
(the two tables were never trigger-synced); removing the second pointer
doesn't reduce any guarantee the schema previously actually enforced, it
only removes a redundant field that wasn't kept consistent by anything
either.

**Offer ⟷ MemorialType ⟷ AllowedSkins ⟷ SelectedSkin (Mission 006).**
`Offer` is pure application configuration (`config/offers.ts`), never a
database table — the same reasoning already applied to
Skin/MemorialType/Language above: it is a HERITAGE product rule, not
transactional data. `entitlements.offer_id` records which offer was
purchased; `OFFERS[offer_id]` (config, not SQL) determines both the
memorial type and the *set* of skins that offer grants access to
(`allowedSkins` — an array from V1 on, since a culture is expected to
grow beyond one skin without ever needing a schema change for that
alone). `entitlements` deliberately carries **no skin column of its
own** — an earlier version of this schema had `entitlements.skin_id`,
removed in `20260831160000_entitlement_offer_model.sql` because it
assumed a skin was always resolved by the time the entitlement exists,
which HERITAGE does not want to lock in (a future offer may let the
skin be chosen after purchase, e.g. at activation). The skin actually
used lives exclusively on `memorials.skin_id`; the rule
`memorial.skin_id ∈ OFFERS[entitlement.offer_id].allowedSkins` is
enforced in application code (`lib/entitlement/offer-skin.ts`,
`lib/entitlement/activate-entitlement.ts`), never as a cross-column SQL
CHECK — consistent with "Business logic lives in HERITAGE's own code,
not in Supabase" (see Portability below). `memorial_type` is likewise
never duplicated onto `entitlements` — it is always derived from
`offer_id` via config, exactly the same reasoning that removed
`entitlements.memorial_id` in the correction above: one relationship,
one source of truth.

**Draft read + write rely entirely on the existing
`memorial_drafts_select_own`/`memorial_drafts_update_own` policies — no
new policy, no migration (Mission 007/008).**
`lib/adapters/supabase/draft-repository.ts` reads and overwrites
`memorial_drafts.content` wholesale (last-write-wins) using these
tables' existing RLS; it performs no ownership check of its own, and
none is needed — a wrong-owner write already affects zero rows, and a
wrong-owner *read* returns zero rows too (surfaced as `null`, not an
error — Mission 008 deliberately keeps "doesn't exist" and "not yours"
indistinguishable to the caller). Known, accepted V1 limitation: no
optimistic concurrency control (no version/etag column) — acceptable
because nothing in this codebase yet lets two editors touch the same
memorial's draft at once; revisit if that changes.

**Builder session resumption relies entirely on `memorials_select_own`/
`memorial_drafts_select_own` — no new policy, no migration
(Mission 009).** `lib/builder/resume-session.ts` orchestrates
`DataRepository<Memorial>.findById()` and
`DraftRepository.getDraftContent()`, both already RLS-scoped; it
performs no ownership check of its own and takes no `ownerId` parameter
at all — a wrong-owner or unauthenticated `memorialId` already resolves
to the same "not found" signal these two policies already produce.

**Section validity is only partly enforced by the database.**
`memorials.enabled_sections` is checked against the *union* of optional
section ids across both editorial contexts — not against the subset
that's actually valid for that memorial's own `editorial_context` (e.g.
`ceremony` only makes sense for `announcement`). That finer check is
`lib/sections.ts`'s job. This is a deliberate boundary, not an oversight:
enforcing it in the database would mean duplicating
`config/sections.ts`'s per-context mapping as SQL and keeping the two in
sync by hand.

## Row Level Security: what protects what

Every table has RLS enabled. No table has a "deny all" fallback to
remember — that's simply what RLS does by default when no policy
matches.

| Data | Protected by | How |
|---|---|---|
| One owner's row can't be read/edited by another owner | **PostgreSQL / RLS** | `auth_user_id = auth.uid()` |
| One family's memorials, drafts, media, messages are invisible to another family | **PostgreSQL / RLS** | `owner_id = current_owner_id()`, on every table |
| Draft content is never public | **PostgreSQL / RLS** | No public policy exists on `memorial_drafts` at all |
| Only a *published* memorial's content is public, and only the published snapshot (never status, owner, entitlement) | **PostgreSQL / RLS** | `memorial_published_snapshots`'s public policy checks `status = 'published'` via `public_memorial_publication_state()`; no public policy exists on `memorials` itself |
| A visitor can only post a message type whose section is actually enabled, on a published memorial | **PostgreSQL / RLS** | `messages_insert_public`'s `WITH CHECK` |
| A slug/entitlement/memorial can't end up duplicated or double-claimed | **PostgreSQL constraints** | `UNIQUE`, partial unique indexes, `CHECK` |
| Which *subset* of optional sections is valid for a memorial's editorial context | **Application code** | `lib/sections.ts` — not enforced in SQL, see above |
| Spam / abuse on the public message-insert policy | **Neither yet — explicitly out of scope** | Mission 002 only builds the authorization check (published + section enabled). Rate-limiting/abuse prevention must be added at the application layer before this is ever exposed to real visitors. |
| Memorial/entitlement creation, publication, redemption | **Neither yet — no policy grants it** | No INSERT policy exists for `memorials` or `entitlements` for any client role. These are created by trusted server-side logic (using the service role client), not built in Mission 002. |

**Security never rests on the client interface alone.** Every rule above
that matters for isolation between families is enforced in PostgreSQL,
not in Next.js — even once a UI exists, a bug or a bypassed check in that
UI cannot expose another family's data, because the database itself
refuses the row.

> **Product rule — not a technical limitation, a launch gate:**
> **AUCUNE INSERTION PUBLIQUE DE MESSAGE NE DOIT ÊTRE ACTIVÉE EN
> PRODUCTION AVANT LA MISE EN PLACE D'UNE PROTECTION ANTI-ABUS /
> ANTI-SPAM VALIDÉE.** The `messages_insert_public` RLS policy existing
> in this schema means the database *can* accept a public message once a
> future mission builds the form that calls it — it authorizes the
> *shape* of the feature, checking that the memorial is published and
> the relevant section is enabled. It is not, on its own, product
> approval to actually expose that form to real visitors. That approval
> is a separate decision, made once a spam/abuse protection has been
> designed and validated — not before.

### The `public_memorial_publication_state()` function

Two public policies (`memorial_published_snapshots`'s SELECT and
`messages`'s INSERT) need to check `memorials.status`/`enabled_sections`
for a specific row, without ever granting a visitor direct `SELECT` on
`memorials` (which would also expose `owner_id`, `entitlement_id`,
etc.). A plain subquery from those policies would itself be blocked by
`memorials`' own RLS, since it runs as the visitor's role.

The fix is a narrow `SECURITY DEFINER` SQL function (defined in
`20260829154000_memorials.sql`) that runs with its owner's privileges —
the migration role, which owns the table and therefore bypasses its RLS —
and returns only the two columns those policies need. This is a standard
PostgreSQL pattern for "table B's policy needs to check table A without
granting table A directly," not a Supabase-specific trick.

### The `redeem_entitlement()` function

`@supabase/supabase-js` exposes no transaction API: every
`.from().insert()` / `.update()` is its own PostgREST request, hence its
own transaction. A redemption is two writes plus the
`memorials_create_draft` trigger, and no ordering of independent
transactions avoids a window where one landed and the other did not — an
entitlement consumed with no memorial, or a memorial whose entitlement is
still `available`. One function call is one statement, therefore one
transaction, therefore all-or-nothing.

What it is: an **integrity envelope** — lock, verify, consume, create,
commit or roll back entirely. It receives `memorial_type` and `skin_id`
already decided and validated by the TypeScript domain
(`config/offers.ts`, `lib/entitlement/offer-skin.ts`) and knows nothing
about offers, skins, cultures, sales channels or UI. HERITAGE product
logic does not live in the database.

**`SECURITY INVOKER`, not `SECURITY DEFINER`** — deliberately the
opposite choice from `public_memorial_publication_state()` above, for the
opposite reason. That function *must* be DEFINER: it is evaluated inside
RLS policies as `anon`/`authenticated`, roles that must never read
`memorials`. `redeem_entitlement()` is called by the server-side service
role, which carries `BYPASSRLS` and — since Mission 013C — the exact
table privileges the function's body needs, granted explicitly in
`20260901190000_privilege_model.sql`. Keeping it INVOKER means the
function itself holds no ambient privilege, so it can never become a
privilege-escalation vector. If `EXECUTE` were ever granted here by
mistake, the body would run with that caller's own rights and be
refused twice over: no client role holds INSERT on `memorials` or any
privilege at all on `entitlements`, and no policy grants them an INSERT
either. (Mission 021B gave `authenticated` SELECT on `memorials` for the
Builder's own read — a read, scoped by `memorials_select_own`, which
changes nothing about that argument.)

(Before Mission 013C this paragraph said `service_role` carried "full
DML grants". It never did — see **The privilege model** below.) `EXECUTE` is revoked from
`PUBLIC` and granted only to `service_role`; the harness asserts that
`anon` and `authenticated` cannot call it.

Behaviour, all proved in `scripts/db/test-local.sh` against a real
cluster:

| Entitlement state | Result |
| --- | --- |
| `available` | Consumed; exactly one memorial created; returns `redeemed`. |
| `redeemed`, same owner | No second memorial; returns the existing `memorial_id` with `already_redeemed` (a lost response followed by a retry is a network event, not a corruption). |
| `redeemed`, different owner | Refused (`entitlement_owned_by_another_owner`). |
| `revoked` | Refused (`entitlement_not_available:revoked`); nothing created, nothing mutated. |
| `redeemed` with no memorial | Refused (`entitlement_redeemed_without_memorial`) — a real integrity anomaly, surfaced loudly, never "repaired" by minting a second memorial. |
| unknown id | Refused (`entitlement_not_found`). |

Concurrency is handled by `SELECT ... FOR UPDATE` on the entitlement row.
A second redemption of the same entitlement blocks there; under READ
COMMITTED (PostgreSQL's default, and Supabase's) it then re-reads the row
as the winner committed it, sees `redeemed`, and takes the idempotent or
refusal branch. Two winners are impossible.

### Progressive memorial columns

`memorials.editorial_context`, `memorials.language` and `memorials.slug`
are nullable (Mission 011A). A memorial row exists from the instant an
entitlement is redeemed — before the family has chosen its editorial
context or language, and long before a public slug can be generated
(that needs the deceased's name). NULL here is the explicit initial
state, not an accident; `status` stays `draft`, which already means
exactly this, so no new lifecycle value was invented for it.

The `CHECK` constraints are kept: in PostgreSQL a CHECK passes when its
expression is NULL, so `language in ('en','fr','es')` still rejects
`'zz'` while allowing NULL. `slug` stays `UNIQUE`, and PostgreSQL's
default unique index is **NULLS DISTINCT** — every NULL is distinct from
every other, so any number of memorials may sit at `slug IS NULL`
simultaneously while two identical non-null slugs are still rejected.
Verified against the target engine (PostgreSQL 16.13:
`pg_index.indnullsnotdistinct = false`) and asserted in the harness.
`NULLS NOT DISTINCT` is deliberately not used.

The TypeScript side mirrors this honestly: `StoredMemorial`
(`types/memorial.ts`) is what persistence returns, `Memorial` is the
configured memorial the Builder consumes, and `isConfiguredMemorial()`
is the only way across — no non-null assertions, no casts.

### Activation keys (Mission 013)

`entitlements.activation_key_hash` stores only `sha256("HH1:<payload>")`
in lowercase hex — never the raw key, which exists in memory exactly
twice: when it is generated and when someone presents it. The format
version is part of what is hashed on purpose, so the same 32 characters
under a future `HH2` can never open the right an `HH1` key opens.

SHA-256 rather than bcrypt/Argon2 is a deliberate choice, not an
oversight: password hashing exists to slow the brute force of
low-entropy human secrets, while a 160-bit CSPRNG key is not
brute-forceable at any speed — and a salt would make the hash
non-deterministic, destroying the indexed exact lookup this design
needs. No pepper either. Hashing happens in TypeScript (`node:crypto`),
never in pgcrypto, so the database only ever stores an opaque value it
indexes.

The hash lives on `entitlements` rather than in a side table for one
specific reason: **replacement and activation must serialize**. An
UPDATE of this column takes the row lock on exactly the row
`redeem_entitlement` locks, so "the key was replaced mid-activation" is
settled by PostgreSQL. A side table would not contend on that lock.

**The hash is server-only by privilege.** `entitlements_select_own` is a
ROW-level policy, so it would happily expose this column on an owner's
own row. Verified against a real cluster during Mission 013's audit:
`REVOKE SELECT (activation_key_hash)` alone does **nothing** while the
role still holds table-wide SELECT — a table grant covers every column
and a column revoke cannot subtract from it.

Mission 013 first answered that with a column allowlist on
`entitlements`: revoke the table from the client roles, grant the
non-secret columns back to `authenticated`. Mission 013B's diagnostic of
the real project retired that answer, and Mission 013C replaced it —
see **The privilege model** below. `authenticated` now holds **no
privilege on `entitlements` at all**, which protects the column more
strongly than any allowlist: it needs no maintenance when a column is
added, and it cannot be undone by a policy. `service_role` keeps the
SELECT the redemption engine needs.

### The `redeem_entitlement_with_activation_key()` function

Resolving a key to an entitlement id happens before any lock, so without
this a key support had already replaced could still redeem —
`redeem_entitlement()` has no idea which key brought the request. This
wrapper re-checks the key **under the same row lock** the redemption
takes, then delegates. It holds no business logic at all: no
available/redeemed/revoked, no ownership, no idempotence, no memorial or
draft creation, no offer/skin rule. It answers one question — "is this
still the current key, now that the right is locked?" — and calls
`redeem_entitlement()` for everything else.

`redeem_entitlement(uuid, uuid, text, text)` is **unchanged**: a right
granted directly by HERITAGE has no key and still redeems through it.
The wrapper is purely additive, `SECURITY INVOKER`, and executable by
`service_role` alone.

Refusals: `HH410 activation_key_superseded` when the current hash is
NULL, the presented hash is NULL, or the two differ. The harness proves
both orders — activation-then-replacement and replacement-then-activation
— and that the wrapper genuinely blocks on the row lock.

## The privilege model

Until Mission 013C, **no HERITAGE migration granted a single table
privilege**. The schema relied on Supabase's implicit default
privileges, and a read-only diagnostic of the real project showed what
that actually produced.

Every HERITAGE table is owned by `postgres`. `pg_default_acl` holds two
entries for `public`/tables: one `FOR ROLE supabase_admin` granting all
DML to `anon`/`authenticated`/`service_role`, and one `FOR ROLE postgres`
granting only `MAINTAIN`, `REFERENCES`, `TRIGGER` and `TRUNCATE`. Tables
created by `postgres` inherit only that second, **DML-less** set. So the
defaults did apply — they simply exclude SELECT/INSERT/UPDATE/DELETE.

Measured on a cluster reproducing that state exactly:

| Call | Result |
| --- | --- |
| `service_role` → `redeem_entitlement(...)` | `permission denied for table entitlements` |
| `authenticated` → `select from memorials` | `permission denied for table owners` |
| `anon` → `select from memorial_published_snapshots` | `permission denied` |

Mission 011A's redemption RPC had therefore never been able to run
against the real project. Nothing revealed it because no code path is
wired, the tables hold zero rows — and the local harness granted itself
the missing privileges, so it stayed green (fixed; see **Local
testing**).

What the roles *did* inherit was worse than what they did not.
`TRUNCATE` is **not filtered by row-level security**: measured against
the same configuration, `anon` and `authenticated` each emptied all
seven tables while being unable to read a single row from any of them.
PostgREST never emits TRUNCATE and these roles are `NOLOGIN`, so it is
not reachable through the REST API today — but that protection came from
the shape of the API surface, not from the privilege model.

`20260901190000_privilege_model.sql` states the model explicitly:
revoke everything from `PUBLIC`, `anon`, `authenticated` and
`service_role` on all seven tables, then grant back only what a wired
code path provably needs.

| Table | `service_role` | `authenticated` | `anon` | `PUBLIC` |
| --- | --- | --- | --- | --- |
| `owners` | SELECT, INSERT | — | — | — |
| `entitlements` | SELECT, INSERT, UPDATE | — | — | — |
| `memorials` | SELECT, INSERT | SELECT ¹, UPDATE (`language`) ², UPDATE (`editorial_context`) ³ | — | — |
| `memorial_drafts` | — | SELECT, UPDATE ¹ | — | — |
| `memorial_published_snapshots` | — | — | — | — |
| `media` | — | — | — | — |
| `messages` | — | — | — | — |

¹ Opened by `20260905160000_builder_owner_access.sql` (Mission 021B) —
see **The Builder's client-role privileges** below. Everything else in
this table is `20260901190000_privilege_model.sql` (Mission 013C),
unchanged.

² Column-level only — `UPDATE (language)`, not a blanket `UPDATE` on the
table. Prepared by `20260906120000_builder_language_access.sql` (Mission
023) — see **T01's one write privilege (Mission 023)** below. **Applied
to the real Supabase project**: the QG ran this grant manually at the
end of Mission 023 and postflighted it read-only
(`authenticated_table_update = false`, `authenticated_language_update =
true`, `authenticated_effective_update_columns = {language}`, `anon_*
= false`, `rls_enabled = true`, `owner_update_policy_ok = true`) — the
migration file now represents the real, applied state, not just a
prepared one.

³ Column-level only — `UPDATE (editorial_context)`, not a blanket
`UPDATE`. Prepared by `20260906130000_builder_context_access.sql`
(Mission 024) but **not yet applied to any real Supabase project** —
see **T02's one write privilege (Mission 024)** below. `slug` stays
closed for whichever later mission generates it.

`DELETE` is granted nowhere: no code path deletes, and a purchase record
is not something a server flow should be able to remove by accident.
`memorial_drafts` needs no INSERT grant at all because
`create_memorial_draft()` became `SECURITY DEFINER` (below).

Mission 013C granted the client roles nothing, because nothing read
these tables as a client role yet — an RLS policy without a grant is
inert, not broken — and said the mission that wires an owner-facing
screen opens the grant it needs as a conscious act. Mission 021B is that
mission.

### The Builder's client-role privileges (Mission 021B)

`20260905160000_builder_owner_access.sql` opens exactly three privileges,
all for `authenticated`, all scoped further by RLS policies that resolve
the caller's own owner id:

| Privilege | Wired reader/writer |
| --- | --- |
| SELECT on `memorials` | `SupabaseMemorialConfigRepository.findConfigById` — one row, the memorial's configuration |
| SELECT on `memorial_drafts` | `SupabaseDraftRepository.getDraftContent` — loading the draft to edit |
| UPDATE on `memorial_drafts` | `SupabaseDraftRepository.saveDraftContent` — autosave, through the `saveDraftAction` Server Action, which re-authorizes every save |

Nothing else. In particular **`memorial_published_snapshots` stays closed
to every client role**: the Builder displays nothing from it. Mission
021B replaced the read path that would have needed it
(`SupabaseMemorialRepository.findById`, which composes all three memorial
tables) with the narrow `MemorialConfigRepository` port precisely so this
privilege never had to be opened for a feature nobody has built.
Publication is a later mission's, and it opens what it needs then.

No client INSERT on `memorial_drafts` (the SECURITY DEFINER trigger owns
that invariant), no client UPDATE on `memorials` as of this migration
(the family's own choices are each a later Guided Flow mission's — see
Mission 023 below for the first of them), no DELETE anywhere, nothing
for `anon`, and no new `service_role` privilege — `service_role` is not
even named in that migration's REVOKE, so what Mission 013C measured for
the redemption engine is untouched.

### T01's one write privilege (Mission 023)

`20260906120000_builder_language_access.sql` opens exactly one more
privilege, for `authenticated`, on top of Mission 021B's three:

| Privilege | Wired reader/writer |
| --- | --- |
| UPDATE (`language`) on `memorials` | `SupabaseMemorialConfigRepository.saveLanguage` — T01's language choice, through the `saveLanguageAction` Server Action, which re-authorizes every save exactly like `saveDraftAction` does |

Column-level, not a blanket `UPDATE` on the table: `saveLanguage` sets
`language` and nothing else, and the grant is the enforced ceiling for
that, not just the current code's intent — a future bug in that one
write path still could not reach `status`, `owner_id`,
`entitlement_id`, `skin_id`, `enabled_sections` or `slug` through this
privilege. `editorial_context` and `slug` stay exactly as closed as
Mission 021B left them; whichever later mission builds the
editorial-context step (or slug generation) opens the grant it needs
then, following the same discipline this migration does.

Scoped further by the same `memorials_update_own` row-level policy
(`supabase/migrations/20260829154000_memorials.sql`) Mission 021B's
`SELECT` already relies on — that policy has been sitting inert for
`UPDATE` since Mission 002 for lack of exactly this table-level
privilege.

**Applied to the real Supabase project as of the end of Mission 023** —
see footnote ² above for the QG's own postflight values.

### T02's one write privilege (Mission 024)

`20260906130000_builder_context_access.sql` opens exactly one more
privilege, for `authenticated`, on top of Mission 023's four:

| Privilege | Wired reader/writer |
| --- | --- |
| UPDATE (`editorial_context`) on `memorials` | `SupabaseMemorialConfigRepository.saveEditorialContext` — T02's editorial-context choice, through the `saveEditorialContextAction` Server Action, which re-authorizes every save exactly like `saveLanguageAction` does |

Column-level, not a blanket `UPDATE`: `saveEditorialContext` sets
`editorial_context` and nothing else, same discipline as Mission 023's
`language` grant. `slug` stays closed for whichever mission generates
it. No RLS policy change — `memorials_update_own` already covers this
column the same way it already covers `language`.

**Not yet applied to any real Supabase project.** Prepared, committed,
and validated against `scripts/db/test-local.sh`'s fully local,
no-network PostgreSQL cluster (472/472, unchanged from Mission 023's
baseline), but applying it to a real project is the QG's own, separate
step.

Two function changes go with Mission 021B's own migration (unrelated to
either column-level grant above, restated here only because this
section used to describe them immediately after the language grant):

- **`current_owner_id()` → `SECURITY DEFINER`**, `search_path` pinned,
  `public.owners` schema-qualified. It is a policy helper, not business
  logic; as INVOKER every owner-scoped policy silently required SELECT
  on `owners`, which is why a client reading `memorials` got
  *permission denied for table owners*. The escalation risk normally
  attached to DEFINER is absent: the function **takes no arguments**, so
  it cannot be pointed at another row — it resolves `auth.uid()` and
  nothing else. `EXECUTE` is revoked from `PUBLIC` and granted to
  `authenticated` alone: every policy whose expression uses it is
  declared `TO authenticated`, the two policies that also target `anon`
  call `public_memorial_publication_state()` instead, and `service_role`
  carries `BYPASSRLS` so no policy is ever evaluated for it.
- **`create_memorial_draft()` → `SECURITY DEFINER`**, likewise pinned
  and qualified. "Every memorial has exactly one draft" is a schema
  invariant, and an invariant must not depend on the privileges of
  whoever performs the INSERT — as INVOKER it did, forcing a grant on a
  table no application code ever writes.

`set_updated_at()` stays INVOKER (it touches no table) with its
`search_path` pinned. `public_memorial_publication_state()` and
`redeem_entitlement()` are untouched.

**Doctrine: security lives in Git, not in a hosting provider's
defaults.** Every migration that creates a table states its privileges
explicitly. The platform's own `ALTER DEFAULT PRIVILEGES` are
deliberately *not* modified: they are shared with Supabase-managed
objects, invisible to Git, and would not reproduce on a plain PostgreSQL
instance.

### The media engine's privileges (Mission 030)

`20260909120000_media_storage.sql` opens the first `service_role`
privileges on `media`, and opens nothing at all for a client role:

| Role | Privilege on `media` | Wired reader/writer |
| --- | --- | --- |
| `service_role` | SELECT | `SupabaseMediaRepository.findById` / `listForMemorial` / `findExpiredPending` — the owner's own media, finalization re-reading its reservation, the sweep finding expired ones |
| `service_role` | INSERT | `createPending` — `reserveMediaUpload` recording a reservation |
| `service_role` | UPDATE | `markReady` — `finalizeMediaUpload` flipping pending → ready |
| `service_role` | DELETE | `deleteById` — `deleteMedia`, and `sweepAbandonedUploads` reclaiming an abandoned upload |
| `anon` / `authenticated` | *none* | nothing reads or writes `media` as a client role |

`DELETE` is granted here where Mission 013C granted it nowhere, and the
distinction is deliberate: a purchase record is history and must not be
removable by a server flow, but a photograph is something a family is
entitled to take back, and an abandoned reservation **must** be
removable or "zero orphans by design" cannot hold. It is reachable only
through `deleteMedia` (which proves ownership against the memorial
first) and through the sweep (which can only ever see `pending` rows).

The Mission 002 policy `media_all_own` is left exactly as it is —
correct, and inert while no client grant exists.

## Storage (Mission 030)

One bucket, `memorial-media`, **private**, shared by every family and
every purpose. Originals are never public: a published memorial will
serve photographs through a derived, deliberately-published variant,
and that problem is not pre-solved by opening the sources today.

### How Storage differs from the table model

This is the one place where HERITAGE's privilege doctrine does *not*
apply as written, so it is stated explicitly rather than left to be
inferred.

For HERITAGE's own tables, the grant is the first lock and RLS the
second — Mission 013C proved a policy is inert without a grant.
`storage.objects` is **not ours**: Supabase owns it, grants the client
roles table privileges on it as part of the platform, and expects
*policies* to be the only gate.

So Mission 030 **revokes nothing on `storage.objects`** — those grants
are shared with every Supabase-managed feature, revoking them would be
invisible in Git to anyone reading only HERITAGE's schema, and it could
break platform behaviour unrelated to us. Instead it relies on the gate
Storage actually uses, and **creates no policy at all**. Under RLS, a
bucket that no policy names is a bucket no client role can read, write,
list or delete.

Two models were available; this is model **B**:

| | Model A | Model B (chosen) |
| --- | --- | --- |
| Client access to `storage.objects` | `authenticated`, fenced by policies | none |
| Where ownership is decided | an RLS policy parsing the object path and joining `memorials` | `lib/auth/memorial-access.ts`, once |
| What the browser holds | a session that can reach the bucket | a token for one object path |

Model A would re-implement `authorizeMemorialAccess` in SQL over a
string split — one authorization rule with two implementations, which is
one implementation and one future divergence. Model B keeps the rule in
one place and leaves the browser holding nothing that names the bucket.

**The risk model B carries, named so it is checked rather than
forgotten:** storage policies are written against one shared table, so a
permissive policy added by *any* other means — the dashboard's "New
policy" button, a Supabase quickstart, another feature — would apply to
`memorial-media` too. `checks/030_preflight.sql` inventories every
existing policy on `storage.objects` before anything is applied, and
`checks/030_postflight.sql` re-checks that the count is still zero
afterwards.

### Object paths

    <memorial_id>/<media_id>/original.<ext>

Both segments are server-generated UUIDs. No email, no person's name, no
activation key, no Etsy order id, no client filename — a path leaks
nothing about the family and cannot be guessed. The extension is derived
from the type **verified from the file's own bytes**, never from the
name or content-type the browser sent.

Giving every upload its own directory is what makes replacement safe
without locking: a new photograph physically cannot land on the old
one's object, so the old one keeps working until the new one is proven.
Future derivatives (Missions 033/047) become siblings under the same
media id.

`media.storage_path` holds this internal path and **never a provider
URL**. Since the bucket is private, that is now a security property as
well as the portability rule below: a leaked row hands nobody a working
link. A usable URL is a short-lived signed one, minted per read by
`lib/media/read-media.ts` and allowed to expire.

### Lifecycle, and the honest limits

`media` rows and Storage objects live in two systems that **cannot be
committed together**. No transaction spans them, and this foundation
claims no atomicity it does not have. What it does instead is choose
which side is left inconsistent by a crash:

- **Creation.** The `pending` row is written *before* any upload
  permission is issued. Every path HERITAGE hands out is therefore
  already recorded, so an abandoned upload is never an unknown object —
  it is a known row that `lib/media/orphan-sweep.ts` reclaims after
  `MEDIA_PENDING_TTL_MS` (**three hours**).

  That three hours is *derived, not chosen*. Supabase keeps a signed
  upload permission valid for two hours and `createSignedUploadUrl`
  accepts no expiry argument, so a sweep running sooner would delete a
  row and its object while the browser could still complete its
  upload — leaving an object no row records, which is exactly the
  orphan this design forbids. `config/media.ts` therefore declares the
  platform's two hours as `SIGNED_UPLOAD_PERMISSION_TTL_MS` and asserts
  `MEDIA_PENDING_TTL_MS > SIGNED_UPLOAD_PERMISSION_TTL_MS` with an
  hour of margin for clock skew (`config/media.test.ts`). If a future
  Storage version changes that lifetime, the sweep window must be
  re-derived rather than left as a number someone once wrote down.
- **Replacement.** The old media is removed only *after* the new one is
  finalized. `delete old → upload new → new fails → Hero lost` is
  structurally impossible. Both are momentarily `ready`, which is why
  there is deliberately **no** unique index forcing one ready hero per
  memorial: such a constraint would forbid exactly the overlap that
  keeps a family from losing their photograph. "Which hero is current"
  is a selection rule for the consumer — the most recently created
  `ready` hero — not a storage constraint.
- **Deletion.** The object goes first, the row second. A row pointing at
  a missing object is *visible, attributable and retryable*; an object
  no row mentions is an orphan nobody can ever find again. Both halves
  are idempotent, so a retry converges.

### File validation

`file.name`, `file.type` and the extension are claims, never evidence.
The allowlist is JPEG, PNG and WebP, and it is enforced three times:

1. at reservation, against the declared type (a cheap pre-filter);
2. by Storage itself, via the bucket's `allowed_mime_types` and
   `file_size_limit` — the only layer that can stop a bad transfer while
   it is still in flight, since uploads go browser → Storage directly;
3. at finalization, from the object's **actual leading bytes**
   (`lib/media/image-signature.ts`), read over a 16-byte Range request
   rather than by downloading the photograph.

No SVG (a script host), and no HEIC/HEIF, AVIF or GIF — see
`config/media.ts` for why each exclusion is a decision rather than an
omission.

## Local testing

`scripts/db/test-local.sh` spins up a throwaway, vanilla PostgreSQL
cluster (no Docker, no Supabase project, no network — just the
`postgresql` server package), applies every migration in order, then:

1. asserts the privilege model the migrations actually define — before
   the script itself grants anything;
2. asserts the core integrity constraints reject bad data (duplicate
   slugs, invalid enum/check values, double-claimed entitlements, a
   memorial without an owner, ...);
3. simulates two owners and an anonymous visitor and asserts RLS
   isolation between them, including the public snapshot/message
   policies.

It creates a minimal stand-in for what a real Supabase project provides
for free — an `auth.uid()` function, the `anon`/`authenticated`/
`service_role`/`authenticator` roles, and the default privileges those
roles actually inherit there — but only inside the script itself, never
in `migrations/`.

**The bootstrap is deliberately hostile.** Until Mission 013C it ran
`alter default privileges ... grant select, insert, update, delete` and,
after the migrations, a blanket `grant ... on all tables`. Between them
they manufactured every privilege the migrations never granted, which is
why this suite was green for eleven missions while the real project could
not execute `redeem_entitlement` at all. A harness that hands itself the
privileges under test proves nothing about them. It now reproduces the
remote default ACL exactly (`references, trigger, truncate` and no DML)
and grants nothing afterwards, so the migrations must supply what the
application needs and remove what the platform handed over.

A small, clearly-labelled block of **test-only grants** exists further
down, after every privilege assertion has run. It gives the client roles
the reads the RLS tests sit on top of, so those tests keep proving that
the *policies* return no rows rather than collapsing into *permission
denied*. Nothing in `migrations/` produces those grants, and the
assertions above them say so.

Mission 021B removed three entries from that block — `authenticated`
SELECT on `memorials` and SELECT/UPDATE on `memorial_drafts` — because a
migration now grants them for real. Re-granting them in the harness would
hide the day a migration stops. It also stopped granting `authenticated`
any access to `memorial_published_snapshots`: nothing reads that table as
an owner, so a test-only grant there would manufacture a privilege the
real system deliberately does not have.

```bash
scripts/db/test-local.sh
```

As of Mission 030 this passes 573/573 checks.

**One gap it cannot close.** This harness runs PostgreSQL 16, where the
`MAINTAIN` privilege does not exist; the real project runs 17+, where it
does. `REVOKE ALL PRIVILEGES` removes it there without naming it, but
only a postflight against the real project can prove that. The suite
prints an explicit note instead of pretending otherwise. More generally
it is not a substitute for testing against a real Supabase project —
real GoTrue-issued JWTs, real PostgREST.

## Préflight / postflight (`checks/`)

`checks/*_preflight.sql` and `checks/*_postflight.sql` are **read-only**
queries meant to be pasted into the Supabase SQL Editor by someone who
is not a developer. There is one pair per migration that changes the
security model: `013c`, `015b`, `019c` and `030`. Neither performs a GRANT, REVOKE, CREATE
or UPDATE; both read catalogues only, and each returns **one** result
set.

The preflight records the "before" state — privileges per role and
table, PUBLIC's ACLs, table owners, the `pg_default_acl` entries, each
function's security mode and `search_path`, which of the two migrations
are already applied, and the row counts. It is a photograph, not a gate.

The postflight is run **after** applying, in this order:

1. `migrations/20260901180000_activation_keys.sql`
2. `migrations/20260901190000_privilege_model.sql`

Every row carries its own verdict in a `verdict` column — `OK`, `INFO`,
or `ECHEC`. A single `ECHEC` row means the deployed privilege model is
not the one this repository describes. Nothing needs interpreting.

It deliberately covers what the local harness cannot: `MAINTAIN` exists
only on PostgreSQL 17+, and the local cluster runs 16. The postflight
includes it when the server has it.

Both were validated against a throwaway cluster reproducing the remote
default-ACL signature, including negatively: each of `grant truncate`,
`grant delete`, an over-broad client `grant select`, an extra `execute`
grant, a `grant ... to public`, and reverting `current_owner_id()` to a
non-pinned INVOKER was individually shown to turn rows red.

### Mission 030's pair

`checks/030_preflight.sql` and `checks/030_postflight.sql` cover the
media storage foundation. The preflight's most important job is the one
nothing else can do: it inventories **every existing policy on
`storage.objects`**, including any that filters no bucket at all, because
such a policy would silently apply to `memorial-media` and defeat model
B (see [Storage](#storage-mission-030)). It also reports whether
`storage.buckets` has the `file_size_limit` / `allowed_mime_types`
columns on this project's Storage version, since the migration writes
them only if they exist.

The postflight asserts the bucket exists and is private, that no bucket
in the project is public, that the size ceiling and the format allowlist
are the ones `config/media.ts` declares, that each forbidden format
(SVG, HEIC, HEIF, AVIF, GIF, MP4, MOV, PDF) is individually absent, that
`storage.objects` still carries zero policies with RLS enabled, that
`service_role` holds exactly four privileges on `media` and every client
role holds none, and that no unique index has appeared that would break
safe replacement.

Unlike the earlier pairs, both of these are **executed by the local
harness on every run** (`scripts/db/test-local.sh`), which asserts that
they parse and that the postflight reports zero `ECHEC` against a
database built from these migrations. A typo in SQL a non-developer will
paste into production is not something to discover in production.

### `verifications/` — pairs added after the audit corpus was closed

`AGENTS.md` makes `checks/` read-only (audit evidence): its twelve
historical files (`013c`, `015b`, `019c`, `021a`, `029b`, `030`) are never
edited and nothing is added beside them. The pre/postflights written since
(HERITAGE Direct M1-A, QG 008 Lots 1 to 3) live in `verifications/`,
with the same names, the same read-only SQL and the same role: pasted
into the Supabase SQL Editor by hand, graded `OK` / `ECHEC`, and run by
`scripts/db/test-local.sh` on every local run. They were first committed
under `checks/` and moved here unchanged (QG 008 Lot 3 régularisation).

### HERITAGE Direct M1-A's pair

`verifications/m1a_preflight.sql` and `verifications/m1a_postflight.sql` cover
`migrations/20261024180000_heritage_direct_access_foundation.sql`. The
preflight proves the migration is not yet applied, that C1 is, that the
two `updated_at` triggers the migration suspends during its backfill
exist, and photographs the row counts and the `md5` of the five
functions M1-A must NOT change (`redeem_entitlement*`,
`admin_mutate_activation_key`, `admin_revoke_entitlement`,
`commit_memorial_publication_v1`). The postflight grades 42 controls
(settings values in hours, D12 levels, Etsy memorials all `complet` with
no free deadline, privileges, `SECURITY DEFINER` + empty `search_path`,
triggers enabled) and prints the same five `md5` values for a line-by-line
comparison with the preflight.

Both are executed by the local harness, including negative proofs (a
suspended trigger, a client grant on the journal, a changed duration each
turn the postflight red).

`verifications/m1a_correctif1_postflight.sql` complements (never replaces) that
postflight once `20261024190000_heritage_direct_free_window_per_email.sql`
is applied: 12 controls (the corrected functions are the ones in place,
the window helper and the e-mail guard are executable by no role, no
application role can update `owners.email`, the guard trigger is enabled,
no address holds two free windows within 12 months).
`verifications/m1a_correctif2_postflight.sql` asserts `entitlements.access_level`
is NOT NULL and that no right lacks a level.

These three M1-A checks grade the state **right after M1-A**. Once
`20261031120000_qg008_free_offer_v8_alignment.sql` is applied, they
report — rightly — the durations and the draft gallery trigger that
QG 008 changed. The local harness therefore runs them against a second
throwaway database stopped at M1-A, and grades the final state with:

### QG 008 Lot 1's pair

`verifications/qg008_lot1_preflight.sql` proves the three M1-A migrations are
in place and QG 008 is not, and photographs the existing `avis`
memorials (drafts, drafts holding more than six photos, publications,
messages) — refusing (ECHEC) if a published `avis` copy already holds a
section or a photo count the new copy guard would forbid.
`verifications/qg008_lot1_postflight.sql` grades 31 controls: the V8 settings,
the new objects, the retired draft gallery trigger, the privileges of
every new or replaced function, the waivers table closed to every
application role, messages moderated by default, and every anchored
draft's recovery deadline. Negative proofs in the harness: a 7-day
window, the draft gallery trigger back, a client grant on the waivers.

`rollbacks/20261031120000_qg008_free_offer_v8_alignment.down.sql` is NOT
a migration and is never applied automatically. Generated by exact
extraction of the M1-A, C1 and Mission 002 function bodies, it restores
the M1-A state; it refuses to run while any waiver exists. The harness
proves it on a fresh database (after it, the three M1-A checks grade
42 + 12 + 2 OK again) and proves the QG 008 migration re-applies cleanly.

## HERITAGE Direct M1-A — free / complete access

Contract: « Offre gratuite / complète V2.1 », PO arbitrations B1, B6, B14.
Additive: no existing function is replaced.

- **Levels (D12).** `entitlements.access_level` (`avis` | `complet`) is
  always supplied explicitly — no default anywhere. Existing rights are
  backfilled `complet`; an Etsy right can only be `complet`; an `avis`
  right is direct, keyless and order-less. A memorial inherits its
  right's level at creation (trigger, HD500 if missing). The column is
  NOT NULL (correctif 2, `20261024200000_heritage_direct_access_level_required.sql`):
  a right written without a level is refused on the spot, never stored
  unusable. During the switch-over only, the entitlement adapter retries a
  `complet` right once without the column when the API does not know it
  yet (PGRST204, schema without levels); on the M1-A schema that retry is
  refused by NOT NULL. Apply the three M1-A migrations in one transaction.
- **Deadlines (B1, B14 — V8 values since QG 008).** Server-written only.
  The anchor is the first durable save after the address is verified
  (`anchor_free_memorial_v1`, idempotent): it opens a 12-month cycle
  (`free.window_opened`), and any free draft anchored later in that cycle
  inherits it — recreating a draft never opens new days (correctif 1,
  `20261024190000_heritage_direct_free_window_per_email.sql`).
  Real durations from the event: +240 h (10 d) free publication, +1080 h
  (45 d) preparation, then +168 h (7 d) recovery
  (`free_draft_recovery_until`, derived); from the first publication
  +1080 h (45 d) public, then +168 h (7 d) recovery. No correction window
  (L06 open: `free_correction_window` is NULL). Never rounded; displayed
  in Paris time by `lib/memorial/access-state.ts`. The deadlines carry no
  display or modification rule.
- **Quotas (B6).** Owner = verified e-mail address: `owners.email` is
  unique case-insensitively, only ever created from a confirmed address,
  updatable by no application role, and frozen (HD423) once the owner has
  a free history. One active free draft per owner
  (`create_free_memorial_v1`); one free first publication per owner over
  12 months, counted in the append-only `memorial_access_events` journal
  under the owner's lock (HD403); publication refused without anchor
  (HD428) or after the window (HD410), at the database's clock. Outside
  the window, or once the free publication is used, creating or anchoring
  a free draft answered `free_unavailable` and wrote nothing — **superseded
  by QG 008**: the quota never blocks the Builder (see below). A new cycle
  opens only when the previous one is over 12 months old AND no free
  publication happened in the last 12 months.
- **Gallery (QG 008).** Preparation is not limited: an `avis` draft may
  upload and reference more than six photos (V8 §3.2). The PUBLISHED copy
  of an `avis` holds at most six (HD413), chosen by the family
  (`lib/memorial/publication-policy.ts`). An optional per-draft storage cap
  (`avis_gallery_rows_cap`, NULL = none) awaits the L09 / QG 017 decision.
- **Upgrade.** `upgrade_memorial_access_v1` turns the SAME memorial
  `complet`, touching no content; idempotent on
  `(source, external_reference)`, HD409 on a concurrent reuse.

Durations and quotas live in the one-row `memorial_access_settings`
table, unreadable by every client role and by `service_role`.

## QG 008 Lot 1 — V8 alignment

`migrations/20261031120000_qg008_free_offer_v8_alignment.sql`, additive,
applied after the three M1-A migrations.

- **Quota (PO decision QG 008).** One free publication per verified
  address over 12 rolling months, consumed ONLY by a successful free
  publication (`free.first_published`, written in the publication's own
  transaction). Creating, saving, abandoning or replacing a draft consumes
  nothing and renews no deadline. **The quota limits free publication
  only, never the Builder nor the complete offer** (QG decision):
  `create_free_memorial_v1` never refuses for it (only an unknown owner or
  an already active draft), and `anchor_free_memorial_v1` anchors a draft
  of an address that cannot publish for free with a ZERO-length free
  window (`free_publish_until = free_anchor_at`,
  `anchored_without_free_publication`) and 45 days of preparation —
  unless it replaces a still-running free draft of the address, whose
  preparation end it inherits, never extended — so the family prepares or
  buys the complete offer at once;
  no window is opened, nothing is consumed. An anchored, never-published
  draft whose window is closed receives a window (`free_window_opened`)
  only when the address genuinely regains one: a new 12-month cycle or an
  administrative waiver — never by creating another draft. The window cycle
  (`free_window_cycle`) is a separate setting with the same 12 months, so
  a later PO decision on when an unused, closed window may reopen needs no
  code.
- **Administrative waiver.** `free_publication_waivers`, written only by
  `grant_free_publication_waiver_v1` / `revoke_free_publication_waiver_v1`
  (service_role; the caller's admin identity is checked server-side;
  every grant and revocation lands in `admin_audit_events`). One active
  waiver per address; idempotent on its reference. It allows ONE more
  free publication: beyond the quota, and with one new 10-day window if
  the address's window is closed. Consumed only by that successful
  publication (`free.waiver_used`, the waiver id as unique reference).
  No screen calls it yet.
- **Free copy guard.** A trigger on `memorial_published_snapshots`
  refuses, for an `avis`, any top-level key outside
  `memorial_access_settings.avis_snapshot_keys` (no video, no
  contributions) and any seventh gallery photo — whatever path writes.
- **`commit_memorial_publication_v2`.** Same locks and CAS as v1, plus the
  access level re-read under lock; it publishes the server-side
  projection, never the raw draft, and every published photo must come
  from the locked draft. `lib/memorial/publish-memorial.ts` uses it.
- **Public visibility.** `memorial_publicly_visible_v1`: an `avis` is
  public only until `free_public_until` (45 d). It bounds
  `public_memorial_publication_state` (public snapshot reads, message
  policy) and `record_symbolic_offering_v1` — no scheduled job needed.
  Complete memorials are not bounded here (five years: L05).
- **Messages.** `visible` defaults to `false` (moderation first); the
  insert policy requires `visible = false`, a public memorial, the
  family-enabled section, and `complet` for testimonials and memory
  messages. The table stays closed to client roles (QG 013 / 014).
- **Gestures.** Allowed for both levels (V8 §6); opening per memorial is
  `symbolic_offering_eligibility`, opened automatically at the first
  publication since QG 016 (see below).

## QG 016 — Offrandes symboliques opened at the first publication

`migrations/20261105090000_qg016_offerings_open_at_publication.sql`,
additive (`record_symbolic_offering_v1` untouched). QG decision (option A):
the Offrandes belong to the free AND the complete offer (V8 §6), active by
default, disabled by the family's choice. The C1 lock had no opening path;
the V8 doctrine prevails.

- **Opening.** An `AFTER INSERT` trigger on `memorial_published_snapshots`
  (`memorial_published_snapshots_open_offerings`) inserts the memorial's
  eligibility row, open-ended, in the publication's own transaction. The
  snapshot is written with `insert … on conflict do update`, so only the
  FIRST publication fires it; a republication never does. `on conflict do
  nothing`: an existing row — an administrative suspension (`closes_at`)
  above all — is never modified, never reopened.
- **Catch-up.** Memorials already published, Intemporel, holding a
  snapshot and publicly visible when the migration runs are opened
  (idempotent). An expired `avis` is not.
- **Still checked at every deposit** (unchanged): published, Intemporel,
  publicly visible (`memorial_publicly_visible_v1`: the 45 days of an
  `avis`), not disabled in the PUBLISHED copy
  (`presentation.hiddenSections`), an open eligibility, the per-memorial
  ceilings, idempotency. Without an open row, refusal stays the default.
- **Suspension.** A reviewed SQL update setting `closes_at` (QG mission);
  no client role nor `service_role` can write the lock.
- **Checks.** `verifications/qg016_offrandes_preflight.sql` (before: lock
  empty, not applied, catch-up preview) and
  `verifications/qg016_offrandes_postflight.sql` (after: trigger, function,
  privileges, catch-up). Rollback:
  `rollbacks/20261105090000_qg016_offerings_open_at_publication.down.sql`
  (removes the trigger, its function and the open-ended openings; keeps
  suspensions and every gesture received).
- **Local proof.** `scripts/db/test-local.sh`, section « QG 016 Offrandes ».

## QG 008 Lot 2 — guest draft → durable draft

`migrations/20261101090000_qg008_lot2_guest_draft_transfer.sql`, additive,
applied after the Lot 1 migration (it calls `create_free_memorial_v1` and
`anchor_free_memorial_v1`).

- **`guest_draft_transfers`** — one row per (verified owner, guest
  `transferKey`): the durable draft it created, the photo map (local photo
  id → ready server media of that draft), and `started` / `completed`.
  Closed to every application role; RLS on.
- **`begin_guest_draft_transfer_v1`** — the FIRST durable save: under the
  owner's lock, creates and anchors ONE draft (the 45 days of preparation
  start here, never when the guest Builder opens; the free quota never
  blocks — Lot 1), sets the family's T01 language; or resumes the same
  transfer (`resumed`: same draft, no deadline recomputed, no event). If
  the owner already has an active draft: `active_draft_exists`, nothing
  created or overwritten.
- **`record_guest_draft_transfer_media_v1`** — accepts only a READY media
  of the transfer's draft and owner, with the announced purpose; one local
  photo ↔ one media; idempotent.
- **`find_guest_draft_transfer_v1`** (read only, never creates) and
  **`complete_guest_draft_transfer_v1`** (idempotent).
- The durable content is rebuilt server-side (`lib/guest-draft/guest-draft-transfer.ts`)
  from the re-validated guest draft and this photo map only, and written
  through the Builder's own audited path, only over the untouched draft.

Checks: `verifications/qg008_lot2_preflight.sql`, `verifications/qg008_lot2_postflight.sql`.
Rollback (never automatic): `rollbacks/20261101090000_qg008_lot2_guest_draft_transfer.down.sql`,
refused while any transfer exists.

## QG 008 Lot 3 — publication from the private Preview

`migrations/20261102090000_qg008_lot3_publication_from_preview.sql`, additive,
applied after the Lot 2 migration. It adds ONE function and changes nothing
of the existing engine (windows, quotas, durations, V8 guards untouched).

- **`commit_memorial_publication_v3`** — `service_role` only, `SECURITY
  DEFINER`, empty `search_path`. The first publication from the Preview as
  ONE transaction: under the memorial and draft locks, checks the owner,
  the expected revision, language, skin, variant, slug, access level and
  content, then the Hero photo (a ready `hero` media of this memorial, the
  same as the draft's — otherwise `HD422` « hero photo required »), sets
  `ready` and calls `commit_memorial_publication_v2` (its CAS and the V8
  triggers HD410 / HD403 / HD413 / HD428 apply as before). Any refusal
  rolls the whole transaction back: no `ready` state persists.
- **Idempotence** — a second call returns `already_published` ONLY when the
  stored snapshot equals the content sent, the draft revision and content
  equal the expected ones and the access level is the same (proved under
  lock, since `memorial_published_snapshots` is closed to every role).
  Anything else: `40001` conflict, never a false success.
- No client right on `memorials.status` (checked by the pre/postflight).

`HD422` follows the existing HD convention (HTTP semantics: 403, 409, 410,
413, 423, 428).

- **`20261102100000_qg008_lot3_v3_publication_identity.sql`** (QG final
  review) — replaces v3 (append-only): the `already_published` branch also
  requires the memorial's `language`, `skin_id`, `skin_variant` and `slug`
  to equal the expected ones (otherwise 40001), and these four parameters
  plus the access level are mandatory on entry (22023), as in v2. Its
  rollback reinstalls the exact 20261102090000 body.

Checks: `verifications/qg008_lot3_preflight.sql`, `verifications/qg008_lot3_postflight.sql`. The postflight
grades 5 controls, the fifth (`C. identite`) proving the correction is in place.
Rollback (never automatic): `rollbacks/20261102090000_qg008_lot3_publication_from_preview.down.sql`
(drops v3 only; every publication and snapshot is kept).

### Lot 3 v4 — public slug generated at the first publication

`migrations/20261103090000_qg008_lot3_v4_publication_slug.sql`, additive
(v3 and v2 untouched). `memorials.slug` was nullable « until the real slug
is generated by the publication flow » (20260901120000), no role can write
it, and nothing generated it — while v3/v2 require and compare it: no real
publication could succeed (S1 on TEST, 2026-11-03). QG / PO decisions: an
OPAQUE public slug (no name of the deceased), generated automatically and
stably at the first publication, never typed by the family.

- **`memorial_public_slug_v1(id, length)`** — pure, immutable, callable by
  no client role: the hexadecimal prefix (12 to 64 characters) of the
  SHA-256 of `heritage-public-slug-v1:<id>`. Same id ⇒ same slug, always: a
  refused attempt (rolled back) followed by a new one yields EXACTLY the
  same slug; it is never regenerated.
- **`commit_memorial_publication_v4`** — `service_role` only, `SECURITY
  DEFINER`, empty `search_path`; v3's parameters, but `p_expected_slug` may
  be NULL (« no slug yet »). Under the memorial row lock and after the
  owner check (42501): a NULL slug is generated (first free candidate of
  12, 16, … 64 characters, advisory lock per candidate) only for a first
  publication (`draft`, never published) whose caller expected none; a
  stored slug must equal the expected one when one is given, and is reused
  when none is given (a second click prepared before the first publication).
  Then v3, unchanged, in the same transaction — any refusal rolls the slug
  back too. Returns the resolved slug.
- No client right on `memorials.slug` (checked by the pre/postflight).

Checks: `verifications/qg008_lot3_v4_preflight.sql` (8 controls),
`verifications/qg008_lot3_v4_postflight.sql` (6 controls, including a fixed
SHA-256 vector and « no published memorial without slug »). Rollback (never
automatic): `rollbacks/20261103090000_qg008_lot3_v4_publication_slug.down.sql`
(drops the two functions; every slug and publication is kept).

### QG 016 / M1 — secure public read of a published memorial

`migrations/20261104090000_qg016_m1_read_public_memorial.sql`, additive (no
table, policy, table privilege or existing function touched). Since
20260901190000 (Mission 013C) `memorial_published_snapshots` is readable by
NO role, and `memorials` only by its owner or `service_role`: nothing could
show a published memorial from its slug. QG decision: keep the table
privileges closed and add one read function.

- **`read_public_memorial_v1(p_slug)`** — `service_role` only, `SECURITY
  DEFINER`, `STABLE`, empty `search_path`. Zero or one row: an EXACT slug
  match, `status = 'published'` and `memorial_publicly_visible_v1(id, now())`
  (complet; or avis before `free_public_until`). Returns the identity
  columns (id, slug, skin, variant, language, access level, first published
  at), the PUBLISHED SNAPSHOT (`published_at`, `content`) — never the draft,
  which it does not read — and `media`: only the `ready` media of this
  memorial that the snapshot references (`hero.photo.mediaId` as `hero`,
  `gallery.items[].mediaId` as `gallery`), with `storage_path` and
  dimensions FOR THE SERVER to sign a short read URL; `storage_path` never
  reaches a browser. NULL, empty, unknown, draft, ready, editing, archived,
  expired avis, missing snapshot: zero rows, no error.

Checks: `verifications/qg016_m1_preflight.sql` (6 controls, including « the
snapshot table is still closed (013C) »), `verifications/qg016_m1_postflight.sql`
(8 controls: privileges, body, behaviour on every slug, returned media).
Rollback (never automatic): `rollbacks/20261104090000_qg016_m1_read_public_memorial.down.sql`
(drops the function; no data touched).

## C3 — public ACL hardening (applied on Supabase B)

`migrations/20261111100000_c3_secure_public_acl.sql` (V3, commit `e0d29ec`)
is **applied and closed on Supabase B** (QG decision). Its header still
reads « NON APPLIQUÉE à Supabase B »: it was written before the application,
and migrations are append-only, so the file is left as it is and this
section is the record.

What it changes:

- default privileges of `postgres` in `public`: new tables and sequences
  grant nothing to `PUBLIC`, `anon`, `authenticated` or `service_role`;
- event trigger `heritage_c3_close_public_function_acl` (private schema
  `heritage_c3`): every function created **or replaced** in `public` by
  `postgres` starts with no EXECUTE for anyone;
- ten function ACLs aligned, and `public_memorial_publication_state()`
  answers only for a memorial that is published AND publicly visible
  (empty `search_path`).

**Rule for every migration written after C3.** A `CREATE OR REPLACE
FUNCTION` re-closes the function's existing grants, and a new table is
closed to every role, `service_role` included. A migration must therefore
issue the grants it needs explicitly, AFTER each `CREATE [OR REPLACE]`. The
bench proves this behaviour (section « C3 » of `scripts/db/test-local.sh`).

Checks: `verifications/c3_security_postflight.sql` grades Supabase B itself
(it also pins B's exact catalog and row counts, so it cannot run on the
bench). The bench re-asserts each posture control of that postflight, plus
the privileges the existing parcours call (every `.rpc(...)` of the
application: `service_role` only). Rollback (never automatic):
`rollbacks/20261111100000_c3_secure_public_acl.down.sql`.

## Sauvegardes et restauration

**Base réelle : `scripts/db/sauvegarde-supabase.mjs`** (fichier chiffré, comptes et droits compris, preuve de restauration,
retour en arrière, Windows) : `docs/sauvegarde-manuelle-supabase.md`. Le script ci-dessous, plus ancien, ne couvre que
`public`, en clair et sans les droits : base locale seulement.

`scripts/db/backup-supabase.sh` — deux modes, aucun des deux n'écrit dans le
projet :

```bash
SUPABASE_DB_URL="postgresql://…" scripts/db/backup-supabase.sh backup backups/
scripts/db/backup-supabase.sh verify backups/heritage-<ref>-<date>.dump
```

- `backup` : `pg_dump` au format custom du schéma `public` (tables, données,
  fonctions, politiques), plus un inventaire du nombre de lignes par table lu
  dans le projet au même moment, et une empreinte SHA-256.
- `verify` : restaure le fichier dans un PostgreSQL local jetable (même
  mécanisme que `test-local.sh`, sans Docker ni réseau) et compare chaque
  table à l'inventaire. Vérifié sur une base locale rejouant toutes les
  migrations : 22 tables, comptages identiques, 49 fonctions restaurées.

Ce que le dump ne contient pas, et qui se restaure par les outils Supabase :
le schéma `auth` (comptes, identités — une restauration de `public` seule
laisse `owners.auth_user_id` orphelin tant que `auth.users` n'est pas restauré
avec les mêmes identifiants), le schéma `storage` et surtout les **objets du
bucket `memorial-media`** (les photos), à sauvegarder séparément (Storage API
ou outil de synchronisation, avec la clé `service_role`).

Les fichiers produits contiennent des données de familles : `*.dump*` et
`backups/` sont ignorés par git ; à conserver chiffrés, hors du dépôt.

## Migration workflow

Migrations are plain, numbered SQL files in `migrations/`, applied in
filename order. This is the source of truth for the schema — if HERITAGE
recreates a Supabase project from scratch, or moves to a different
PostgreSQL host entirely, replaying these files in order reproduces the
schema exactly. Nothing about the schema exists only in a dashboard.

To apply them by hand against any Postgres instance:

```bash
for f in supabase/migrations/*.sql; do
  psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f "$f"
done
```

(Once a real Supabase project exists, the Supabase CLI's own migration
commands work the same way against these same files — nothing here is
CLI-specific.)

Adding a new migration: create a new file named
`<next-timestamp>_<short-description>.sql`, write forward-only SQL (no
down-migrations in V1 — reasonable for a schema this size, revisit if
that ever becomes painful), and add it to `scripts/db/test-local.sh`'s
coverage if it changes a constraint or policy worth asserting.

### Before applying `20260831160000_entitlement_offer_model.sql` to a real project

This migration drops `entitlements.skin_id` — destructive if any real
row already holds a value there. It has been validated only against
`scripts/db/test-local.sh`'s throwaway local cluster, never against a
real Supabase project. Before applying it remotely, run this read-only
query against the real project and confirm the result with a human
before proceeding:

```sql
select count(*) as total_rows,
       count(*) filter (where skin_id is not null) as rows_with_a_skin
from entitlements;
```

- **`total_rows = 0`**: nothing to preserve, the migration applies
  as-is.
- **`total_rows > 0` and `rows_with_a_skin = 0`**: existing rows have no
  skin set — the migration still applies as-is, but confirm what
  `offer_id` each of those rows should get (the migration cannot infer
  this; `alter column offer_id set not null` will refuse to run until
  every row has one).
- **`rows_with_a_skin > 0`**: real purchase data would be discarded.
  STOP — do not run this migration as-is. Decide the backfill (which
  `offer_id` each existing `skin_id` value maps to) with that data in
  hand before adapting the migration.

### Before applying `20260901120000_redeem_entitlement.sql` to a real project

This migration is **additive and non-destructive**: it relaxes three
`NOT NULL` constraints (which can never fail on existing data) and
creates one function. It drops no column, changes no policy, and adds no
table. It has been validated only against `scripts/db/test-local.sh`'s
throwaway local cluster, never against a real Supabase project.

Run this **read-only** query against the real project first and confirm
the result with a human before proceeding. It reads catalogue metadata
and row counts only — it writes nothing and locks nothing:

```sql
-- 1. Current nullability of the three columns being relaxed.
select column_name, is_nullable, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'memorials'
  and column_name in ('editorial_context', 'language', 'slug')
order by column_name;

-- 2. Rows affected by the relaxation (informational: relaxing NOT NULL
--    never rewrites or invalidates a row, so any count is safe).
select count(*) as memorials_total,
       count(*) filter (where editorial_context is null) as context_null,
       count(*) filter (where language is null)          as language_null,
       count(*) filter (where slug is null)              as slug_null
from memorials;

-- 3. The constraints and index this migration relies on must already
--    exist and must NOT be dropped by it.
select conname, contype
from pg_constraint
where conrelid = 'public.memorials'::regclass
  and conname in ('memorials_entitlement_id_key',
                  'memorials_memorial_type_check',
                  'memorials_skin_id_check',
                  'memorials_language_check',
                  'memorials_editorial_context_check')
order by conname;

select indexrelid::regclass as index_name,
       indisunique,
       indnullsnotdistinct
from pg_index
where indrelid = 'public.memorials'::regclass
  and indisunique;

-- 4. The function must not already exist under a different signature,
--    and service_role must exist to receive the grant.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as is_security_definer
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'redeem_entitlement';

select rolname, rolbypassrls from pg_roles where rolname = 'service_role';
```

Expected before applying:

- **(1)** all three columns report `is_nullable = NO`. If any already
  reports `YES`, part of this migration was applied before — stop and
  reconcile rather than re-running blindly.
- **(2)** any counts are acceptable; all three NULL counts will be `0`
  on a project that has never redeemed anything. This query exists to
  record the "before" state, not to gate the migration.
- **(3)** `memorials_entitlement_id_key` (the UNIQUE the whole
  "1 entitlement = 1 memorial" guarantee rests on) must be present, and
  the unique index on `slug` must report `indnullsnotdistinct = false`.
  If it reports `true`, STOP: multiple NULL slugs would collide and
  redemption would fail on the second memorial. The CHECK constraint
  names listed were confirmed against a cluster built from these
  migrations alone; a real project that recreated one could carry a
  different name. That is informational only — this migration references
  none of them by name.
- **(4)** `redeem_entitlement` must return **no rows** (it does not exist
  yet), and `service_role` must exist with `rolbypassrls = t`. After
  applying, the same query must report
  `args = p_entitlement_id uuid, p_owner_id uuid, p_memorial_type text, p_skin_id text`
  and `is_security_definer = f`. If the
  function already exists, compare its signature and `prosecdef` before
  re-creating it — `create or replace` would silently change behaviour.

Nothing in this migration has been applied to any real Supabase project.

## Portability

- **The schema is reconstructible from Git alone.** See "Migration
  workflow" above.
- **Business logic lives in HERITAGE's own code, not in Supabase.** The
  only non-trivial logic in these migrations is schema-level integrity
  (the `updated_at` trigger, the auto-created draft row, the
  `public_memorial_publication_state()` read-only helper) — never a
  Supabase Edge Function, and nothing that decides product behaviour.
- **Media paths are internal, never persisted provider URLs.**
  `media.storage_path` is a HERITAGE-defined key; the actual URL is
  resolved on read by `lib/adapters/supabase/media-storage-provider.ts`.
  Moving storage providers means changing that one file, not any stored
  data.
- **`auth_user_id` is an external reference, not an identity.** See "Key
  design decisions" above.
- **No Edge Functions.** All Supabase-side logic in Mission 002 is plain
  SQL (functions, triggers) — none of it is a Supabase Edge Function.
- **Exporting to a standard PostgreSQL instance later:** `pg_dump` the
  database (schema and/or data), restore it into any PostgreSQL 13+
  instance, replay any migrations newer than the dump if needed, and
  point `lib/supabase/*` at a non-Supabase Postgres-compatible client (or
  replace those two files — nothing else in the codebase talks to
  Postgres directly, by design; see rule 2 in the Mission 002 brief).

## Setting up a real Supabase project (when that becomes the next step)

Nothing in Mission 002 required a real Supabase project — everything
above was built and tested locally. Creating one is the natural next
step before a future mission can build real authentication or the
Builder, but it is a decision for a human to make deliberately, not
something to do inside a coding session. When that time comes:

1. **Create the project** at supabase.com (or self-host) — a human
   action, needs a Supabase account.
2. **Apply these migrations** to it, in order (see "Migration workflow"
   above), either via `psql` or the Supabase CLI.
3. **Configure environment variables** — copy `.env.example` to
   `.env.local` for local development, and set the same variable names
   in Netlify's site environment variable settings for deployed
   environments. The actual values (project URL, anon key, service role
   key) come from the Supabase dashboard's Project Settings → API page,
   and must never be pasted into a chat, an issue, or committed to Git —
   only into `.env.local` (already git-ignored) or Netlify's own
   environment variable UI.
4. **Verify**: run `scripts/db/test-local.sh` (still works — it never
   touches the real project) and, separately, confirm from the Supabase
   dashboard's Table Editor that all seven tables exist with RLS enabled.
