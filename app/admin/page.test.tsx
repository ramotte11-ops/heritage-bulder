import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import type { AdminSupportRecord } from "@/lib/admin/support-search";

/**
 * Mission 015A — the Admin page itself.
 *
 * Who reaches the page at all, that a refused caller never causes a
 * support read, and (12-REC-02-B) what each search outcome renders.
 */

const { requireAdminForRequest, runAdminSupportSearch, notFound } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(),
  runAdminSupportSearch: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/lib/admin/admin-session", () => ({
  requireAdminForRequest,
  runAdminSupportSearch,
}));
vi.mock("next/navigation", () => ({
  notFound,
  unstable_rethrow: () => {},
  useRouter: () => ({ refresh: () => {} }),
}));

const { default: AdminSupportPage } = await import("./page");

type Params = { kind?: string | string[]; q?: string | string[] };

function params(searchParams: Params = {}) {
  return { searchParams: Promise.resolve(searchParams) };
}

async function render(searchParams?: Params): Promise<string> {
  return renderToStaticMarkup(await AdminSupportPage(params(searchParams)));
}

describe("AdminSupportPage — the gate", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset();
    runAdminSupportSearch.mockReset();
    notFound.mockClear();
  });

  // --- a refused caller learns nothing, not even that this page exists
  it("404s for anyone the Admin gate refuses", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    await expect(AdminSupportPage(params({ q: "famille@example.test" }))).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(notFound).toHaveBeenCalled();
  });

  it("performs NO support read when the gate refuses", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    await expect(
      AdminSupportPage(params({ kind: "ownerEmail", q: "famille@example.test" })),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    expect(runAdminSupportSearch).not.toHaveBeenCalled();
  });

  it("checks the gate BEFORE reading the query string", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    // A searchParams promise that would blow up if awaited: the gate
    // must have refused before anything touched it.
    const exploding = {
      searchParams: Promise.reject(new Error("searchParams must not be read")),
    } as unknown as { searchParams: Promise<{ kind?: string; q?: string }> };
    // Keep Node from reporting the rejection as unhandled if, as
    // expected, nothing ever awaits it.
    exploding.searchParams.catch(() => {});

    await expect(AdminSupportPage(exploding)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renders for staff", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "granted" });

    const page = await AdminSupportPage(params());

    expect(page).toBeTruthy();
    expect(notFound).not.toHaveBeenCalled();
  });
});

describe("AdminSupportPage — what it asks for", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    runAdminSupportSearch.mockReset().mockResolvedValue({
      status: "completed",
      result: { status: "notFound" },
    });
    notFound.mockClear();
  });

  it("runs no search when the form has not been submitted", async () => {
    await AdminSupportPage(params());

    expect(runAdminSupportSearch).not.toHaveBeenCalled();
  });

  it("runs no search for a blank value", async () => {
    for (const q of ["", "   "]) {
      await AdminSupportPage(params({ kind: "ownerEmail", q }));
    }

    expect(runAdminSupportSearch).not.toHaveBeenCalled();
  });

  it("passes the requested mode and value through, unchanged", async () => {
    await AdminSupportPage(params({ kind: "memorialId", q: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }));

    expect(runAdminSupportSearch).toHaveBeenCalledExactlyOnceWith({
      kind: "memorialId",
      value: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    });
  });

  // --- an unknown mode must not silently become a different search
  it("refuses an unknown kind as invalid, never running a search under a different mode", async () => {
    const page = await AdminSupportPage(
      params({ kind: "'; drop table owners; --", q: "x@example.test" }),
    );

    expect(runAdminSupportSearch).not.toHaveBeenCalled();
    expect(page).toBeTruthy();
  });

  it("uses ownerEmail as the default only when no kind is present at all", async () => {
    await AdminSupportPage(params({ q: "x@example.test" }));

    expect(runAdminSupportSearch).toHaveBeenCalledExactlyOnceWith({
      kind: "ownerEmail",
      value: "x@example.test",
    });
  });

  it("never receives an owner id, a role, or an actor from the URL", async () => {
    await AdminSupportPage(
      params({
        kind: "ownerEmail",
        q: "famille@example.test",
        // Extra parameters an attacker would try. The page's own type
        // ignores them, and this asserts they reach nothing.
        ...({ ownerId: "somebody-else", role: "admin", isHeritageAdmin: "true" } as Record<
          string,
          string
        >),
      }),
    );

    const [call] = runAdminSupportSearch.mock.calls;
    expect(Object.keys(call[0]).sort()).toEqual(["kind", "value"]);
  });

  it("renders the service's own refusal rather than a record, if it ever refuses", async () => {
    runAdminSupportSearch.mockResolvedValue({ status: "denied" });

    expect(await render({ kind: "ownerEmail", q: "a@example.test" })).toContain("Accès refusé.");
  });
});

const OWNER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "famille@example.test",
  hasAuthAccount: true,
  createdAt: "2026-01-01T10:00:00Z",
  updatedAt: "2026-01-01T10:00:00Z",
};

type View = AdminSupportRecord["entitlements"][number];

function view(
  n: number,
  entitlement: Partial<View["entitlement"]> = {},
  memorial: Partial<NonNullable<View["memorial"]>> | null = {},
): View {
  const id = `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${n}`;
  return {
    entitlement: {
      id, source: "direct", externalOrderId: null, offerId: "intemporel", accessLevel: "avis",
      status: "redeemed", ownerId: OWNER.id, createdAt: OWNER.createdAt,
      redeemedAt: "2026-01-02T10:00:00Z", updatedAt: OWNER.updatedAt, ...entitlement,
    },
    memorial: memorial && {
      id: `cccccccc-cccc-4ccc-8ccc-ccccccccccc${n}`, ownerId: OWNER.id, entitlementId: id,
      memorialType: "person", editorialContext: null, skin: "intemporel", skinVariant: "light",
      language: "fr", status: "draft", accessLevel: "avis", publicationState: "draft",
      firstPublishedAt: null, visibleUntil: null, slug: null,
      createdAt: OWNER.createdAt, updatedAt: OWNER.updatedAt, ...memorial,
    },
  };
}

function found(entitlements: View[], owner: typeof OWNER | null = OWNER) {
  runAdminSupportSearch.mockResolvedValue({
    status: "completed",
    result: { status: "found", record: { owner, entitlements } },
  });
}

describe("AdminSupportPage — every submitted search gets an answer", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    runAdminSupportSearch.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows no result area before anything is submitted", async () => {
    expect(await render()).not.toContain('id="resultats"');
  });

  it.each<[string, Params, string]>([
    ["blank", { kind: "ownerEmail", q: "  " }, "Saisissez une valeur à rechercher."],
    ["missing", { kind: "ownerEmail" }, "Saisissez une valeur à rechercher."],
    ["repeated value", { kind: "ownerEmail", q: ["a@example.test", "b@example.test"] }, "Une seule valeur"],
    ["repeated kind", { kind: ["ownerEmail", "memorialId"], q: "a@example.test" }, "Ce type de recherche"],
    ["unknown kind", { kind: "displayName", q: "x" }, "Ce type de recherche"],
  ])("explains a %s submission without reading anything", async (_name, search, message) => {
    const markup = await render(search);

    expect(markup).toContain('role="alert"');
    expect(markup).toContain(message);
    expect(runAdminSupportSearch).not.toHaveBeenCalled();
  });

  it("explains a malformed value in the words of the chosen mode", async () => {
    runAdminSupportSearch.mockResolvedValue({
      status: "completed", result: { status: "invalidQuery", reason: "malformedId" },
    });

    expect(await render({ kind: "externalOrderId", q: "abc" })).toContain("uniquement des chiffres");
  });

  it("answers an unmatched search above the Etsy panel", async () => {
    runAdminSupportSearch.mockResolvedValue({ status: "completed", result: { status: "notFound" } });
    const markup = await render({ kind: "ownerEmail", q: "a@example.test" });

    expect(markup).toContain('role="status"');
    expect(markup.indexOf("Aucun résultat pour cette recherche.")).toBeGreaterThan(-1);
    expect(markup.indexOf("Aucun résultat")).toBeLessThan(markup.indexOf("Achat Etsy sans compte"));
  });

  it("reports a failure as such, and never logs the searched value", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    runAdminSupportSearch.mockRejectedValue(
      Object.assign(new Error("failed for secret@example.test"), { code: "57014" }),
    );
    const markup = await render({ kind: "ownerEmail", q: "secret@example.test" });

    expect(markup).toContain("La recherche est momentanément indisponible.");
    expect(markup).not.toContain("Aucun résultat");
    expect(JSON.stringify(log.mock.calls)).toContain("57014");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret@example.test");
  });
});

describe("AdminSupportPage — what a record shows", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    runAdminSupportSearch.mockReset();
  });
  const search = () => render({ kind: "ownerEmail", q: OWNER.email });

  it("lists several tributes with their own level, publication and collection", async () => {
    found([
      view(1),
      view(2, {}, { skin: "epure", skinVariant: "dark", accessLevel: "complet", publicationState: "online" }),
      view(3, { status: "available", accessLevel: "complet", source: "etsy", externalOrderId: "321" }, null),
    ]);
    const markup = await search();
    const [, first, second, third] = markup.split(/<h3[^>]*>/).slice(1);

    expect(markup).toContain("3 dossiers trouvés");
    expect(first).toMatch(/^Hommage Intemporel/);
    expect(first).toContain(">Gratuit<");
    expect(first).toContain(">Brouillon<");
    // Converted: the memorial's level wins over the right's original one.
    expect(second).toMatch(/^Hommage Épure/);
    expect(second).toContain(">Premium<");
    expect(second).not.toContain(">Gratuit<");
    expect(second).toContain("Publié, en ligne");
    expect(second).toContain(">Claire<");
    expect(third).toMatch(/^Droit sans hommage/);
    expect(third).toContain(">Premium<");
    expect(third).toContain("Droit non activé");
  });

  it("offers the sensitive operations on an available right only", async () => {
    const labels = ["Remplacer la clé", "Invalider la clé", "Révoquer le droit"];

    found([view(1, { status: "available" }, null)], null);
    const available = await search();
    for (const label of labels) expect(available).toContain(`${label}</button>`);

    for (const status of ["redeemed", "revoked"] as const) {
      found([view(1, { status })]);
      const markup = await search();
      for (const label of labels) expect(markup).not.toContain(label);
    }
  });

  it("does not guess a level that is not stored", async () => {
    found([view(1, { status: "available", accessLevel: null }, null)], null);
    const markup = await search();

    expect(markup).toContain("Niveau non renseigné");
    expect(markup).not.toMatch(/>(Gratuit|Premium)</);
  });

  it("never says that a right spent on a conversion was not activated", async () => {
    found([view(1, { status: "redeemed", accessLevel: "complet" }, null)]);
    const markup = await search();

    expect(markup).toContain("Il a pu servir à passer un hommage existant en Premium.");
    expect(markup).not.toContain("jamais été activé");
  });

  it("shows an owner who holds no right", async () => {
    found([]);
    expect(await search()).toContain("Ce propriétaire existe mais ne détient aucun droit.");
  });
});
