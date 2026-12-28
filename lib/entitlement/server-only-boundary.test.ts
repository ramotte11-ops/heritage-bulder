import { describe, expect, it } from "vitest";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Mission 011B, test P — the service-role key must never be able to
 * reach a browser bundle.
 *
 * Next.js already keeps SUPABASE_SERVICE_ROLE_KEY out of client bundles
 * because it is not prefixed NEXT_PUBLIC_ — but that protection only
 * holds if no client-reachable module ever constructs the service-role
 * client in the first place. The canonical belt-and-braces guard would
 * be `import "server-only"`, which throws at build time; that package is
 * not installed here and adding a dependency is out of this mission's
 * scope, so this test enforces the same property directly instead of
 * trusting a comment.
 *
 * It walks the real import graph: every "use client" module, plus
 * everything each of them transitively imports, must not include the
 * service-role client or any repository that can only work with it. A
 * regression fails `npm run test`, not just review.
 */

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");

/**
 * Modules that must never appear in a client component's import graph:
 * the one that CONSTRUCTS the service-role client, and the repositories
 * that are useless without it.
 *
 * lib/supabase/env.ts is deliberately NOT listed. It is shared with the
 * public/anon client (getSupabasePublicEnv), and it is not a leak
 * vector: the service-role key is read through a dynamic
 * `process.env[name]` lookup of a non-NEXT_PUBLIC_ variable, which Next
 * never inlines and never exposes to a browser. Its safety is asserted
 * directly in its own test below instead.
 */
const SERVER_ONLY_MODULES = [
  "lib/supabase/service-role-client.ts",
  "lib/adapters/supabase/owner-repository.ts",
  "lib/adapters/supabase/entitlement-repository.ts",
  // Mission 013: these hold the activation-key secret material — the
  // CSPRNG, the hashing, and every primitive that issues, replaces or
  // redeems a key. `node:crypto` is a server module and none of this has
  // any business reaching a browser bundle.
  "lib/entitlement/activation-key.ts",
  "lib/entitlement/issue-entitlement.ts",
  "lib/entitlement/activation-key-lifecycle.ts",
  "lib/entitlement/redeem-with-activation-key.ts",
  // Mission 014: the authorization layer. `heritage-session.ts`
  // constructs the service-role client, and the ownership repository is
  // only usable with it — `authenticated` holds no privilege on
  // `memorials` (Mission 013C). Neither has any business in a browser
  // bundle, and an authorization decision must never be reachable from
  // code the user controls.
  "lib/adapters/supabase/memorial-ownership-repository.ts",
  "lib/auth/heritage-session.ts",
  // Chef 14, 14-T2: key-based Premium conversion. Hashes the typed key and
  // calls the service-role RPCs; the browser only ever sees
  // lib/entitlement/key-conversion-view.ts.
  "lib/entitlement/premium-key-conversion.ts",
  "lib/adapters/supabase/premium-key-conversion-repository.ts",
  // Chef 14, S2: the Premium journal composition builds the service-role
  // client and the production Blobs store; the engine adapter is useless
  // without that client.
  "lib/premium-journal/runtime.ts",
  "lib/premium-journal/supabase-engine.ts",
  // S2 raccordement: the decorators and the select-only read model run with
  // the service-role client.
  "lib/premium-journal/wiring.ts",
  "lib/premium-journal/supabase-read-model.ts",
  // Mission 030: the media engine. Both adapters run with the
  // service-role client over `media` and over the private
  // `memorial-media` bucket — `authenticated` holds no privilege on
  // either, and no policy on storage.objects names that bucket, so
  // service_role's RLS bypass is the ONLY route to a family's
  // photographs. A browser holding one of these would hold
  // read/write/delete over every family's originals.
  "lib/adapters/supabase/media-repository.ts",
  "lib/adapters/supabase/media-object-store.ts",
  // Mints signed read URLs for private objects, and performs no
  // ownership check of its own by design (see its port). Server side
  // only, behind lib/media/read-media.ts.
  "lib/adapters/supabase/media-storage-provider.ts",
  // The maintenance sweep runs with no session and across memorials.
  // It is bounded to `pending` rows, but it is emphatically not
  // something a browser may reach.
  "lib/media/orphan-sweep.ts",
  // Mission 015A: the staff support reads. They run with the
  // service-role client over owners/entitlements/memorials — every
  // family's record, not just the caller's — so nothing client-reachable
  // may import them.
  "lib/adapters/supabase/admin-support-repository.ts",
  "lib/admin/admin-session.ts",
  // Mission 12-C.1: the dashboard reads, across every family's records.
  "lib/adapters/supabase/admin-dashboard-repository.ts",
  "lib/admin/dashboard-session.ts",
  // Mission 12-C.2: the memorial list, with the owners' email addresses.
  "lib/adapters/supabase/admin-memorial-list-repository.ts",
  "lib/admin/memorial-list-session.ts",
  "lib/adapters/supabase/memorial-filters.ts",
  // Mission 12-C.3: the service checks, with every provider credential.
  "lib/admin/services-probes.ts",
  "lib/admin/services-health-session.ts",
  // Mission 12-C.4-A: the notifications, across every family's records.
  "lib/adapters/supabase/admin-notification-repository.ts",
  "lib/admin/notifications-session.ts",
  // Mission 12-C.4-B: the watch, with every provider credential.
  "lib/admin/services-observation.ts",
  "lib/admin/technical-alert-mail.ts",
  "lib/admin/technical-watch-stores.ts",
  "lib/admin/technical-watch-runtime.ts",
  "lib/admin/technical-watch-session.ts",
  // Chef 09, 09-Q: the mails to families, with the provider key and the
  // families' addresses; the PNG engine and the entry of the sharing pages.
  "lib/mail/brevo.ts",
  "lib/mail/family-mail-runtime.ts",
  "lib/mail/family-mails.ts",
  "lib/memorial/sharing/tribute-qr-png.ts",
  "lib/owner/load-shared-tribute.ts",
  // Mission 015B: the audited Admin mutations. The adapter constructs
  // the service-role client's RPC calls; the pure module generates a
  // fresh activation key via node:crypto (lib/entitlement/activation-key.ts)
  // before ever calling it. Neither has any business in a browser
  // bundle — a client can only ever reach the Server Action in
  // app/admin/actions.ts, which is where Next.js itself draws the line
  // (see "stops at a Server Action boundary" below).
  "lib/adapters/supabase/admin-entitlement-repository.ts",
  "lib/admin/admin-mutations.ts",
  // Mission 018: Etsy provisioning composes the issuing primitive above,
  // so it inherits both the CSPRNG and the service-role repository. It
  // is reached from a future server-side webhook handler, never from a
  // browser.
  "lib/integration/etsy/provision-purchase.ts",
  // Mission 019C: the generic HERITAGE activation surface. The adapter
  // constructs the rate-limit RPC call with the service-role client;
  // activate-heritage-access.ts composes it with the Mission 013 key
  // primitives above; activation-session.ts is the wiring that resolves
  // the session and constructs all three server-only repositories. None
  // of this has any business in a browser bundle — a client can only
  // ever reach app/activate/actions.ts, a Server Action.
  "lib/adapters/supabase/activation-rate-limiter.ts",
  "lib/entitlement/activate-heritage-access.ts",
  "lib/entitlement/activation-session.ts",
  // Offrandes symboliques C1: the adapter calls the service-role-only
  // recording RPC, and the server wiring constructs the service-role
  // client. No browser bundle may reach either; C1 wires them to no route.
  "lib/adapters/supabase/symbolic-offering-repository.ts",
  "lib/memorial/symbolic-offerings/server-record-symbolic-offering.ts",
  // M8-E2: Contributions des proches. The adapters call service-role-only
  // RPCs and the private media bucket; form-token.ts holds the HMAC
  // secret (node:crypto); photo-processing.ts loads the native `sharp`;
  // the engines and the wiring compose them. A browser reaches them only
  // through Server Actions (app/hommage/[slug]/contribution-actions.ts,
  // lib/memorial/contributions/family-contribution-actions.ts).
  "lib/adapters/supabase/contribution-repository.ts",
  "lib/adapters/supabase/contribution-photo-store.ts",
  "lib/memorial/contributions/form-token.ts",
  "lib/memorial/contributions/photo-processing.ts",
  "lib/memorial/contributions/visitor-contributions.ts",
  "lib/memorial/contributions/family-contributions.ts",
  "lib/memorial/contributions/server-contributions.ts",
  // Mission 019B: the Etsy channel's server half.
  //
  // `config.ts` reads ETSY_API_SHARED_SECRET and the bootstrap refresh
  // token — neither is NEXT_PUBLIC_, and neither may be reached from a
  // module that could be bundled. `api-client.ts` signs requests with
  // them; `seller-credential.ts` and its repository hold the one
  // long-lived integration credential HERITAGE has; the two session
  // files construct the service-role client; the claim and support
  // modules compose the Mission 013 key primitives.
  //
  // A client can only ever reach app/activate/actions.ts,
  // app/admin/actions.ts (Server Actions) or /api/etsy/callback (a Route
  // Handler) — all three of which Next.js itself keeps server-side.
  "lib/integration/etsy/config.ts",
  // Not a secret holder, but a CSPRNG one: oauth.ts draws the `state`
  // and PKCE verifier from node:crypto. Nothing that generates the
  // material protecting a handshake belongs in a browser bundle.
  "lib/integration/etsy/oauth.ts",
  "lib/integration/etsy/api-client.ts",
  "lib/integration/etsy/seller-credential.ts",
  "lib/adapters/supabase/seller-credential-repository.ts",
  "lib/adapters/supabase/admin-audit-repository.ts",
  "lib/integration/etsy/oauth-cookies.ts",
  "lib/integration/etsy/claim-by-etsy-identity.ts",
  "lib/integration/etsy/etsy-session.ts",
  // Mission 033: wires Mission 030's media primitives to the
  // service-role client (see its own docstring) — the same shape as
  // etsy-session.ts/admin-session.ts above. A client can only ever
  // reach it through app/builder/[memorialId]/page.tsx (a Server
  // Component) or media-actions.ts (a Server Action) — neither bundled
  // to the browser.
  //
  // lib/builder/guided-flow/resolve-hero-photo-step.ts is deliberately
  // NOT listed here, same reasoning as lib/media/read-media.ts and
  // lib/builder/resume-session.ts (also absent): it takes its
  // `MediaEngineDeps`/`DraftRepository` as injected parameters and
  // imports no service-role client or secret-holding module itself — a
  // client component importing it would drag in nothing dangerous. The
  // real boundary is where those deps get CONSTRUCTED, which is this
  // file, and that is what is guarded.
  "lib/media/server-media-engine.ts",
  // QG 017 A2: constructs the service-role client for the account-wide
  // publication-status RPC. Only Server Components / Server Actions may
  // reach it; the browser receives the mapped status, never the client.
  "lib/memorial/load-owner-free-publication-status.ts",
  // QG 016 / M2: the public consultation. The reader calls
  // read_public_memorial_v1 with the service-role client and receives
  // private storage paths; the resolver signs them; the loader wires
  // both. Only signed URLs may ever leave the server.
  "lib/memorial/public/read-public-memorial.ts",
  "lib/memorial/public/public-snapshot-media-resolver.ts",
  "lib/memorial/public/load-public-memorial.ts",
  // VID-07: video hosting (Mux). The configuration holds the Mux API token,
  // the webhook secret and the signed-playback private key; the runtime
  // builds the service-role client. None of it may reach a browser bundle:
  // the browser only ever receives a one-time upload URL or short-lived
  // signed playback URLs.
  "lib/memorial/video/hosting/mux-config.ts",
  "lib/memorial/video/hosting/mux-api.ts",
  "lib/memorial/video/hosting/mux-webhook.ts",
  "lib/memorial/video/hosting/mux-playback.ts",
  "lib/memorial/video/hosting/hosted-video-repository.ts",
  "lib/memorial/video/hosting/hosted-video-service.ts",
  "lib/memorial/video/hosting/hosting-runtime.ts",
  "lib/memorial/video/hosting/public-video-playback.ts",
  "lib/memorial/video/hosting/global-reconcile.ts",
  // 10-C.1-B: Stripe commerce. The configuration holds the restricted Stripe
  // key and the webhook signing secrets; the runtime builds the service-role
  // client; the services decide payments. None of it may reach a browser
  // bundle: the browser only ever receives a Stripe Checkout URL.
  "lib/commerce/stripe/config.ts",
  "lib/commerce/stripe/stripe-provider.ts",
  "lib/commerce/stripe/commerce-repository.ts",
  "lib/commerce/stripe/checkout-service.ts",
  "lib/commerce/stripe/payment-sync.ts",
  "lib/commerce/stripe/reconcile.ts",
  "lib/commerce/stripe/webhook.ts",
  "lib/commerce/stripe/runtime.ts",
  // 10-C.1-K: administrative commerce reads (financial data, service-role
  // client). Server foundations for Chef 12: never in a browser bundle.
  "lib/commerce/admin/admin-reads.ts",
  "lib/commerce/admin/runtime.ts",
  "lib/admin/commerce-access.ts",
  // 12-C.5: Premium gifts. Generates the raw key and holds the service-role client.
  "lib/admin/premium-gifts-session.ts",
  "lib/adapters/supabase/admin-gift-repository.ts",
];

const SOURCE_DIRECTORIES = ["app", "components", "lib", "types", "config"];
const SOURCE_EXTENSIONS = [".ts", ".tsx"];
const repoRelative = (file: string): string => path.relative(REPO_ROOT, file).split(path.sep).join("/");

function listSourceFiles(): string[] {
  const files: string[] = [];

  function walk(directory: string): void {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (SOURCE_EXTENSIONS.includes(path.extname(full)) && !full.includes(".test.")) {
        files.push(repoRelative(full));
      }
    }
  }

  for (const directory of SOURCE_DIRECTORIES) {
    const full = path.join(REPO_ROOT, directory);
    if (existsSync(full)) walk(full);
  }

  return files;
}

/** Resolves a specifier to a repo-relative source path, or null when it
 * is external (a package) or unresolvable. */
function resolveSpecifier(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = path.join(REPO_ROOT, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(REPO_ROOT, path.dirname(fromFile), specifier);
  } else {
    return null; // a node_modules package
  }

  for (const candidate of [
    base,
    ...SOURCE_EXTENSIONS.map((extension) => `${base}${extension}`),
    ...SOURCE_EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return repoRelative(candidate);
    }
  }

  return null;
}

/** Every local module `file` imports. Covers static imports/re-exports
 * and dynamic import() — including type-only imports, deliberately: a
 * `import type` is erased at build time, but treating it as an edge
 * keeps this check conservative rather than clever. */
const importsCache = new Map<string, string[]>();

function importsOf(file: string): string[] {
  const cached = importsCache.get(file);
  if (cached) return cached;
  const source = readFileSync(path.join(REPO_ROOT, file), "utf8");
  const specifiers = [
    ...source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g),
  ].map((match) => match[1]);

  const imports = specifiers
    .map((specifier) => resolveSpecifier(file, specifier))
    .filter((resolved): resolved is string => resolved !== null);
  importsCache.set(file, imports);
  return imports;
}

const serverActionCache = new Map<string, boolean>();

function isServerActionModule(file: string): boolean {
  const cached = serverActionCache.get(file);
  if (cached !== undefined) return cached;
  const head = readFileSync(path.join(REPO_ROOT, file), "utf8").slice(0, 200);
  const isServerAction = /^\s*["']use server["']/.test(head);
  serverActionCache.set(file, isServerAction);
  return isServerAction;
}

/**
 * Everything `entry` can reach, stopping at any "use server" module.
 *
 * That stop is the real architectural boundary, not a convenience: Next
 * replaces a Server Action's exports client-side with a network
 * reference, so neither the module's body nor anything it imports is
 * bundled to the browser. Traversing through one would flag
 * LoginForm -> app/auth/actions.ts -> server-client.ts as if the client
 * could see it, which it cannot.
 */
function transitiveImports(entry: string): Set<string> {
  const cached = transitiveImportsCache.get(entry);
  if (cached) return cached;
  const seen = new Set<string>();
  const queue = [entry];

  while (queue.length > 0) {
    const current = queue.pop() as string;
    if (current !== entry && isServerActionModule(current)) continue;
    for (const imported of importsOf(current)) {
      if (seen.has(imported)) continue;
      seen.add(imported);
      queue.push(imported);
    }
  }

  transitiveImportsCache.set(entry, seen);
  return seen;
}

const transitiveImportsCache = new Map<string, Set<string>>();

let clientEntrypointsCache: string[] | undefined;

function clientEntrypoints(): string[] {
  if (clientEntrypointsCache) return clientEntrypointsCache;
  clientEntrypointsCache = listSourceFiles().filter((file) => {
    const head = readFileSync(path.join(REPO_ROOT, file), "utf8").slice(0, 200);
    return /^\s*["']use client["']/.test(head);
  });
  return clientEntrypointsCache;
}

describe("server-only boundary", () => {
  it("finds the client components it is supposed to be checking", () => {
    // Guards the test itself: if the discovery ever silently returned
    // nothing, every assertion below would pass vacuously.
    expect(clientEntrypoints().length).toBeGreaterThan(0);
  });

  it("resolves the modules it is supposed to be guarding", () => {
    for (const serverOnly of SERVER_ONLY_MODULES) {
      expect(existsSync(path.join(REPO_ROOT, serverOnly))).toBe(true);
    }
  });

  it("P: no client component can reach the service-role client or a server-only repository", () => {
    const violations: string[] = [];

    for (const entry of clientEntrypoints()) {
      const reachable = transitiveImports(entry);
      for (const serverOnly of SERVER_ONLY_MODULES) {
        if (reachable.has(serverOnly)) violations.push(`${entry} -> ${serverOnly}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("stops at a Server Action boundary, as Next.js itself does", () => {
    // app/auth/actions.ts is "use server"; a client component importing
    // it gets a network reference, never server-client.ts.
    const reachable = transitiveImports("components/auth/LoginForm.tsx");
    expect(reachable.has("app/auth/actions.ts")).toBe(true);
    expect(reachable.has("lib/supabase/server-client.ts")).toBe(false);
  });

  it("detects a violation when one is introduced (the check is not vacuous)", () => {
    // Proves the graph walk really does find these modules: a known
    // server-side entrypoint must reach the service-role client.
    const reachable = transitiveImports("lib/adapters/supabase/owner-repository.ts");
    expect(reachable.has("lib/adapters/owner-repository.ts")).toBe(true);

    const serviceRoleReach = transitiveImports("lib/supabase/service-role-client.ts");
    expect(serviceRoleReach.has("lib/supabase/env.ts")).toBe(true);

    // And a client component that DID import a server-only repository
    // would be caught: the walk reaches it in one hop, with no "use
    // server" module in between to stop at.
    const direct = transitiveImports("lib/adapters/supabase/entitlement-repository.ts");
    expect(direct.has("lib/adapters/entitlement-repository.ts")).toBe(true);
  });

  it("Mission 013: no client component can reach node:crypto through our modules", () => {
    // A second, independent angle on the same boundary: the key material
    // modules import node:crypto directly, so if one ever became
    // client-reachable the bundle would break loudly — but this asserts
    // it rather than relying on that.
    for (const entry of clientEntrypoints()) {
      for (const reachable of transitiveImports(entry)) {
        const source = readFileSync(path.join(REPO_ROOT, reachable), "utf8");
        expect(source).not.toContain('from "node:crypto"');
      }
    }
  }, 10_000);

  it("keeps the service-role key out of anything a client bundle could read", () => {
    const env = readFileSync(path.join(REPO_ROOT, "lib/supabase/env.ts"), "utf8");
    // The key is read from a non-NEXT_PUBLIC_ variable, which is what
    // makes Next.js strip it from client bundles.
    expect(env).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(env).not.toContain("NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY");
  });
});
