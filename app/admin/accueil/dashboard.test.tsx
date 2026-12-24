import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardOutcome } from "@/lib/admin/dashboard-session";

const { loadAdminDashboard } = vi.hoisted(() => ({ loadAdminDashboard: vi.fn() }));
vi.mock("@/lib/admin/dashboard-session", () => ({ loadAdminDashboard }));

const { Dashboard } = await import("./Dashboard");

const ZERO = {
  total: 0,
  level: { free: 0, premium: 0, unknown: 0 },
  publication: { online: 0, inPreparation: 0, offline: 0, unknown: 0 },
  collection: { intemporel: 0, epure: 0, other: 0 },
};

async function render(outcome: Partial<Extract<DashboardOutcome, { status: "completed" }>>) {
  loadAdminDashboard.mockResolvedValue({
    status: "completed", readAt: "2026-12-24T12:00:00Z",
    counters: { status: "ready", value: ZERO }, activity: { status: "ready", value: [] }, ...outcome,
  });
  return renderToStaticMarkup(await Dashboard());
}

describe("Tableau de bord", () => {
  beforeEach(() => loadAdminDashboard.mockReset());

  it("affiche un zéro réel comme un zéro", async () => {
    const markup = await render({});

    expect(markup).toMatch(/<strong>0<\/strong>/);
    expect(markup.match(/<dd class="[^"]*count[^"]*">0<\/dd>/g)).toHaveLength(7);
    // No total, no share: neither a percentage nor a filled bar.
    expect(markup).not.toMatch(/\d\s*%|inline-size/);
    expect(markup.match(/Aucun hommage à répartir/g)).toHaveLength(3);
    expect(markup).toContain("Aucune activité enregistrée.");
    expect(markup).not.toMatch(/indisponible|a échoué/);
  });

  it("n’affiche aucun chiffre quand l’information manque ou que la lecture échoue", async () => {
    const missing = await render({ counters: { status: "unavailable" } });
    const failed = await render({ counters: { status: "error" } });

    expect(missing).toContain("Information indisponible.");
    expect(failed).toContain("La lecture a échoué.");
    expect(failed).toContain('role="alert"');
    for (const markup of [missing, failed]) expect(markup).not.toMatch(/<dd|<strong>|inline-size|%/);
  });

  it("dessine chaque barre à la proportion exacte affichée à côté", async () => {
    const markup = await render({
      counters: {
        status: "ready",
        value: {
          total: 8,
          level: { free: 8, premium: 0, unknown: 0 },
          publication: { online: 4, inPreparation: 3, offline: 1, unknown: 0 },
          collection: { intemporel: 6, epure: 2, other: 0 },
        },
      },
    });
    const widths = [...markup.matchAll(/inline-size:([\d.]+)%/g)].map((match) => Number(match[1]));
    const shares = [...markup.matchAll(/>([\d,]+)\s%<\/dd>/g)].map((match) => match[1]);

    // Premium is a real zero: a percentage, but no filled bar.
    expect(widths).toEqual([100, 50, 37.5, 12.5, 75, 25]);
    expect(shares).toEqual(["100", "0", "50", "37,5", "12,5", "75", "25"]);
  });

  it("n’arrondit ni à 0 % ni à 100 % une part qui ne l’est pas", async () => {
    const value = { ...ZERO, total: 5000, level: { free: 4999, premium: 1, unknown: 0 } };
    const markup = await render({ counters: { status: "ready", value } });

    expect(markup).toMatch(/&gt; 99,9\s%/);
    expect(markup).toMatch(/&lt; 0,1\s%/);
  });

  it("signale les hommages non classés au lieu de les fondre dans un autre compteur", async () => {
    const markup = await render({
      counters: {
        status: "ready",
        value: {
          total: 1,
          level: { ...ZERO.level, unknown: 1 },
          publication: { ...ZERO.publication, unknown: 1 },
          collection: { ...ZERO.collection, other: 1 },
        },
      },
    });

    for (const label of ["Non renseignée", "Statut non reconnu", "Autres identités"]) expect(markup).toContain(label);
  });

  it("distingue activation et publication, et renvoie vers le Support", async () => {
    const markup = await render({
      activity: {
        status: "ready",
        value: [
          { type: "published", at: "2026-12-23T10:00:00Z", reference: { kind: "memorialId", id: "m1" } },
          { type: "activated", at: "2026-12-22T10:00:00Z", reference: { kind: "entitlementId", id: "e1" } },
        ],
      },
    });

    expect(markup).toContain("Hommage publié pour la première fois");
    expect(markup).toContain("Droit Premium activé");
    expect(markup).toContain('href="/admin?kind=memorialId&amp;q=m1#resultats"');
    expect(markup).toContain('href="/admin?kind=entitlementId&amp;q=e1#resultats"');
  });

  it("ne rend aucune donnée si le service refuse l’accès", async () => {
    loadAdminDashboard.mockResolvedValue({ status: "denied" });

    expect(renderToStaticMarkup(await Dashboard())).toMatch(/^<p[^>]*role="alert"[^>]*>Accès refusé\.<\/p>$/);
  });
});
