import { describe, expect, it } from "vitest";
import { isNotificationId, notificationsHref, parseNotificationCriteria, parseNotificationPage, unreadLabel } from "./notifications";

const UUID = "0b8f3c1e-5a4d-4c2b-9e7f-112233445566";
const AT = "2026-12-25T10:00:00.123456+00:00";
const item = { id: `created:${UUID}`, kind: "created", detail: "free", memorialId: UUID, at: AT, read: false };
const page = { items: [item], unread: 1, hasMore: false, startedAt: AT, readAt: AT };

describe("notifications administratives : règles", () => {
  it("lit une page et garde les microsecondes de la base", () => {
    expect(parseNotificationPage(page)).toEqual({
      ...page, items: [{ id: item.id, nature: "created:free", subject: { memorialId: UUID }, at: AT, read: false }],
    });
  });

  it("lit une alerte technique, et la refuse si son service est inconnu", () => {
    const alert = { id: `incident:${UUID}`, kind: "alert", detail: "incident", memorialId: null, service: "video", explanation: "x", at: AT, read: false };
    expect(parseNotificationPage({ ...page, items: [alert] }).items[0]).toMatchObject({ nature: "alert:incident", subject: { service: "video", explanation: "x" } });
    expect(isNotificationId(alert.id)).toBe(true);
    for (const wrong of [{ service: "autre" }, { service: undefined }, { explanation: null }]) {
      expect(() => parseNotificationPage({ ...page, items: [{ ...alert, ...wrong }] })).toThrow();
    }
  });

  it("07-MUSIQUE — lit une musique signalée", () => {
    const report = { ...item, id: `music:${UUID}`, kind: "music_report", detail: "received" };
    expect(parseNotificationPage({ ...page, items: [report] }).items[0]).toMatchObject({ nature: "music_report:received", subject: { memorialId: UUID } });
    expect(isNotificationId(report.id)).toBe(true);
  });

  it("07-MUSIQUE — lit des écoutes inhabituelles, d'un hommage ou du site", () => {
    const read = (over: object) => parseNotificationPage({ ...page, items: [{ ...item, id: `ceiling:${UUID}`, kind: "music_traffic", ...over }] })?.items[0];
    expect(read({ detail: "memorial_ceiling" })).toMatchObject({ nature: "music_traffic:memorial_ceiling", subject: { memorialId: UUID } });
    expect(read({ id: `listens:${UUID}`, detail: "site_listens", memorialId: null })).toMatchObject({ nature: "music_traffic:site_listens", subject: { memorialId: null } });
    expect([`listens:${UUID}`, `ceiling:${UUID}`].every(isNotificationId)).toBe(true);
  });

  it.each([
    ["rien", null],
    ["sans nombre de non lues", { ...page, unread: null }],
    ["sans date de mise en service", { ...page, startedAt: null }],
    ["nature inconnue", { ...page, items: [{ ...item, kind: "refund" }] }],
    ["nature héritée d’Object", { ...page, items: [{ ...item, kind: "constructor" }] }],
    ["détail d’une autre nature", { ...page, items: [{ ...item, detail: "granted" }] }],
    ["état de lecture absent", { ...page, items: [{ ...item, read: undefined }] }],
  ])("refuse en entier une réponse inattendue : %s", (_, data) => {
    expect(() => parseNotificationPage(data)).toThrow();
  });

  it("plafonne le compteur affiché", () => {
    expect([0, 1, 99, 100].map(unreadLabel)).toEqual(["0", "1", "99", "99+"]);
  });

  it("relit exactement l’adresse qu’il a écrite", () => {
    for (const unreadOnly of [false, true]) {
      for (const before of [null, { at: AT, id: item.id }]) {
        const { searchParams } = new URL(notificationsHref({ unreadOnly, before }), "https://heritage.test");
        expect(parseNotificationCriteria(Object.fromEntries(searchParams))).toEqual({ unreadOnly, before });
      }
    }
  });

  it.each([
    { filtre: "lues" }, { avant: AT }, { ref: item.id }, { avant: "hier", ref: item.id },
    { avant: AT, ref: "created:1" }, { avant: [AT, AT], ref: item.id },
  ])("refuse une adresse inconnue : %j", (params) => {
    expect(parseNotificationCriteria(params)).toBeNull();
  });

  it("ne reconnaît que ses propres identifiants", () => {
    expect(isNotificationId(`purchase:${UUID}`)).toBe(true);
    for (const id of [UUID, `order:${UUID}`, `created:${UUID} `, null]) expect(isNotificationId(id)).toBe(false);
  });
});
