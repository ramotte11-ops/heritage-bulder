import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminNotification, NotificationNature, NotificationPage } from "@/lib/admin/notifications";

const mocks = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), loadNotifications: vi.fn(), loadNotificationPreview: vi.fn(),
  markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("@/lib/admin/admin-session", () => ({ requireAdminForRequest: mocks.requireAdminForRequest }));
vi.mock("@/lib/admin/notifications-session", () => mocks);
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

const { default: Page, dynamic } = await import("./page");
const { NotificationList } = await import("./NotificationList");
const { NotificationBell } = await import("../_components/NotificationBell");
const { NOTIFICATION_TEXTS } = await import("./labels");
const { markAllNotificationsReadAction, markNotificationReadAction } = await import("./actions");

const AT = "2026-07-14T22:30:00.123456+00:00";
const uuid = (n: number) => `0b8f3c1e-5a4d-4c2b-9e7f-${String(n).padStart(12, "0")}`;
const item = (n: number, nature: NotificationNature = "created:free", read = false): AdminNotification =>
  ({ id: `created:${uuid(n)}`, nature, subject: { memorialId: uuid(n) }, at: AT, read });
const ready = (value: Partial<NotificationPage>) =>
  ({ status: "ready", value: { items: [], unread: 0, hasMore: false, startedAt: AT, readAt: AT, ...value } });
const ALL = { unreadOnly: false, before: null };
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  Object.entries(fields).forEach(([name, value]) => data.set(name, value));
  return data;
};

describe("Notifications administratives", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.requireAdminForRequest.mockResolvedValue({ status: "granted" });
  });

  it("répond 404 avant toute lecture si l’accès est refusé", async () => {
    mocks.requireAdminForRequest.mockResolvedValue({ status: "denied" });

    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.loadNotifications).not.toHaveBeenCalled();
    expect(mocks.loadNotificationPreview).not.toHaveBeenCalled();
    expect(dynamic).toBe("force-dynamic");
  });

  it("ne lit aucune liste pour une adresse inconnue", async () => {
    const markup = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ filtre: "x" }) }));
    expect(markup).toContain("Cette adresse n’est pas valide.");
    expect(mocks.loadNotifications).not.toHaveBeenCalled();
  });

  it("affiche la nature, la date de Paris, le dossier et l’état de chaque notification", async () => {
    mocks.loadNotifications.mockResolvedValue(ready({ items: [item(1), item(2, "purchase:granted", true)], unread: 1, hasMore: true }));
    const markup = renderToStaticMarkup(await NotificationList({ criteria: ALL }));

    expect(markup).toContain("1 notification non lue.");
    expect(markup).toContain("Nouvel hommage créé");
    expect(markup).toContain("Achat Premium confirmé");
    expect(markup).toContain("15 juillet 2026 à 00:30, heure de Paris");
    expect(markup).toContain(`/admin?kind=memorialId&amp;q=${uuid(1)}#resultats`);
    expect(markup.match(/>Marquer comme lue</g)).toHaveLength(1);
    expect(markup).toContain(`avant=${encodeURIComponent(AT)}&amp;ref=${encodeURIComponent(item(2).id)}`);
  });

  it("07-MUSIQUE — une musique signalée mène à la musique de cet hommage", async () => {
    mocks.loadNotifications.mockResolvedValue(ready({ items: [item(1, "music_report:received")], unread: 1 }));
    const markup = renderToStaticMarkup(await NotificationList({ criteria: ALL }));
    expect(markup).toContain("Musique signalée");
    expect(markup).toContain(`href="/admin/musique?q=${uuid(1)}"`);
    expect(markup).toContain("L’hommage reste en ligne.");

    mocks.loadNotifications.mockResolvedValue(ready({ items: [{ ...item(1, "music_traffic:site_ceiling"), subject: { memorialId: null } }], unread: 1 }));
    const site = renderToStaticMarkup(await NotificationList({ criteria: ALL }));
    expect(site).toContain("Musique au silence sur tous les hommages");
    expect(site).toContain('href="/admin/musique"');
  });

  it("ne parle d’encaissement que pour un achat", () => {
    for (const [nature, { title, detail }] of Object.entries(NOTIFICATION_TEXTS)) {
      const purchase = nature.startsWith("purchase:");
      expect(/^Achat/.test(title), nature).toBe(purchase);
      expect(/est encaissé/.test(detail) && !/Aucune vente/.test(detail), nature).toBe(purchase);
      if (nature.startsWith("key_activated:") && nature !== "key_activated:held") expect(detail).toContain("Ce n’est pas une vente encaissée.");
    }
  });

  it("présente une alerte technique avec son service, son responsable et la page Santé", async () => {
    const alert = (nature: NotificationNature, id: string): AdminNotification =>
      ({ id, nature, subject: { service: "video", explanation: "Le service vidéo ne répond pas." }, at: AT, read: false });
    const items = [alert("alert:resolved", `closed:${uuid(1)}`), alert("alert:incident", `incident:${uuid(1)}`)];
    mocks.loadNotifications.mockResolvedValue(ready({ items, unread: 2 }));
    mocks.loadNotificationPreview.mockResolvedValue(ready({ items, unread: 2 }));
    const markup = renderToStaticMarkup(await NotificationList({ criteria: ALL }));

    expect(markup).toContain("Incident : Service vidéo (Mux)");
    expect(markup).toContain("Le service vidéo ne répond pas.");
    expect(markup).toContain("Détecté le 15 juillet 2026 à 00:30, heure de Paris");
    expect(markup.match(/Responsable technique : Chef 11/g)).toHaveLength(1);
    expect(markup).toContain("Incident résolu : Service vidéo (Mux)");
    expect(markup).toContain("Le service fonctionne de nouveau normalement.");
    expect(markup.match(/href="\/admin\/sante"/g)).toHaveLength(2);
    expect(markup).not.toContain("Voir le dossier");
    expect(renderToStaticMarkup(await NotificationBell())).toContain("Incident : Service vidéo (Mux)");
  });

  it("ne présente jamais une panne comme une absence de notification", async () => {
    for (const [status, text] of [["error", "n’ont pas pu être lues"], ["unavailable", "ne sont pas encore en service"]]) {
      mocks.loadNotifications.mockResolvedValue({ status });
      mocks.loadNotificationPreview.mockResolvedValue({ status });
      const list = renderToStaticMarkup(await NotificationList({ criteria: ALL }));
      const bell = renderToStaticMarkup(await NotificationBell());
      expect(list).toMatch(/La lecture a échoué|Information indisponible/);
      expect(bell).toContain(text);
      expect(bell).toContain("information indisponible");
      expect(list + bell).not.toMatch(/[Aa]ucune notification|aucune non lue/);
    }
  });

  it("compte les non lues sur la cloche et les dit aux lecteurs d’écran", async () => {
    mocks.loadNotificationPreview.mockResolvedValue(ready({ items: [item(1)], unread: 100 }));
    const many = renderToStaticMarkup(await NotificationBell());
    expect(many).toContain('aria-label="Notifications, 99+ non lues"');
    expect(many).toContain("Tout marquer comme lu");

    mocks.loadNotificationPreview.mockResolvedValue(ready({ items: [item(1, "created:free", true)] }));
    const none = renderToStaticMarkup(await NotificationBell());
    expect(none).toContain('aria-label="Notifications, aucune non lue"');
    expect(none).not.toContain("Tout marquer comme lu");
  });

  it("refuse un formulaire falsifié et ne rafraîchit qu’après un enregistrement réel", async () => {
    for (const fields of [{}, { id: "x", at: AT }, { id: item(1).id, at: "hier" }]) {
      expect(await markNotificationReadAction("idle", form(fields as Record<string, string>))).toBe("failed");
    }
    expect(await markAllNotificationsReadAction("idle", form({ seenAt: "infinity" }))).toBe("failed");
    expect(mocks.markNotificationRead).not.toHaveBeenCalled();
    expect(mocks.markAllNotificationsRead).not.toHaveBeenCalled();

    mocks.markNotificationRead.mockResolvedValue(false);
    expect(await markNotificationReadAction("idle", form({ id: item(1).id, at: AT }))).toBe("failed");
    expect(mocks.revalidatePath).not.toHaveBeenCalled();

    mocks.markAllNotificationsRead.mockResolvedValue(true);
    expect(await markAllNotificationsReadAction("idle", form({ seenAt: AT, adminAuthUserId: "autre" }))).toBe("idle");
    expect(mocks.markAllNotificationsRead).toHaveBeenCalledExactlyOnceWith(AT);
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin", "layout");
  });
});
