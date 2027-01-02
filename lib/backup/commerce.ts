// COR-03 — Rapprochement commercial après une restauration, en LECTURE SEULE.
// Les droits payés après la sauvegarde sont rendus par le journal Premium (S2).
// Ici : les commandes, paiements et remboursements que Stripe connaît et que la
// base restaurée a oubliés. Stripe fait autorité ; rien n'est écrit, rien n'est
// envoyé à Stripe. Entrée : exports JSON de l'API Stripe (sessions, remboursements).
import { all, type Session } from "./postgres";

type StripeList = { data: Record<string, unknown>[]; has_more?: boolean };
const id = (value: unknown): string | null => typeof value === "string" ? value : value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : null;

export type CommerceGap = { kind: "commande_absente" | "paiement_absent" | "montant_different" | "remboursement_absent" | "inconnu_de_stripe"; ref: string; amount: number | null; currency: string | null };
export type CommerceReport = { sessionsPaid: number; refunds: number; gaps: CommerceGap[] };

export type KnownOrder = { session: string | null; intent: string | null; collected: number; currency: string; created: string };

export async function compareCommerce(target: Session, environment: "test" | "live", sessions: StripeList, refunds: StripeList, since: string): Promise<CommerceReport> {
  const orders = (await all(target, `select json_build_object('session', checkout_session_id, 'intent', payment_intent_id, 'collected', amount_collected, 'currency', currency, 'created', created_at)
    from public.commerce_orders where environment = '${environment}'`)).map((line) => JSON.parse(line) as KnownOrder);
  const refunded = await all(target, `select stripe_object_id from public.commerce_financial_objects where environment = '${environment}' and object_kind = 'refund'`);
  return commerceGaps(orders, new Set(refunded), environment, sessions, refunds, since);
}

export function commerceGaps(orders: readonly KnownOrder[], known: ReadonlySet<string>, environment: "test" | "live", sessions: StripeList, refunds: StripeList, since: string): CommerceReport {
  if (sessions.has_more || refunds.has_more) throw new Error("rapprochement : export Stripe incomplet (has_more)");
  const live = environment === "live";
  if ([...sessions.data, ...refunds.data].some((row) => "livemode" in row && row.livemode !== live)) throw new Error("rapprochement : export Stripe d'un autre environnement");
  const bySession = new Map(orders.filter((o) => o.session).map((o) => [o.session, o]));
  const gaps: CommerceGap[] = [];
  const paid = sessions.data.filter((s) => s.payment_status === "paid");
  for (const session of paid) {
    const ref = String(session.id), amount = Number(session.amount_total), currency = String(session.currency);
    const order = bySession.get(ref);
    if (!order) gaps.push({ kind: "commande_absente", ref, amount, currency });
    else if (order.intent !== id(session.payment_intent) || order.collected === 0) gaps.push({ kind: "paiement_absent", ref, amount, currency });
    else if (order.collected !== amount || order.currency !== currency) gaps.push({ kind: "montant_different", ref, amount, currency });
  }
  for (const refund of refunds.data) if (refund.status !== "failed" && refund.status !== "canceled" && !known.has(String(refund.id))) {
    gaps.push({ kind: "remboursement_absent", ref: String(refund.id), amount: Number(refund.amount), currency: String(refund.currency) });
  }
  const atStripe = new Set(sessions.data.map((s) => String(s.id)));
  for (const order of orders) if (order.session && order.created >= since && !atStripe.has(order.session)) gaps.push({ kind: "inconnu_de_stripe", ref: order.session, amount: null, currency: order.currency });
  return { sessionsPaid: paid.length, refunds: refunds.data.length, gaps };
}
