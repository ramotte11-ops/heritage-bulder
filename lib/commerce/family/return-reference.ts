/**
 * R-2 (25 décembre 2026) — la référence d'un retour de paiement survit à une
 * reconnexion.
 *
 * Un retour Stripe reçu sans session ouverte menait à la connexion, puis à
 * l'espace familial : la référence était perdue, et le paiement attendait le
 * seul webhook. proxy.ts la dépose désormais dans un cookie de même hôte,
 * illisible par le navigateur et bref ; la page de retour la reprend après la
 * connexion. Elle n'est toujours recopiée dans aucune URL.
 *
 * Ce n'est ni une preuve ni un droit : comme le paramètre de Stripe, elle
 * n'est honorée que pour une commande de la famille connectée, puis relue
 * chez Stripe (`returnFromCheckout`).
 */
export const RETURN_PATH = "/owner/commerce/retour";
export const RETURN_COOKIE = "heritage_commerce_return";

const SESSION = /^cs_(?:test|live)_[A-Za-z0-9]{1,240}$/;

export function checkoutReference(value: unknown): string | null {
  return typeof value === "string" && SESSION.test(value) ? value : null;
}

/**
 * Path « / » : après la connexion, Next.js rend la page de retour avec les
 * cookies reçus par /login. Lax : le retour de Stripe est une navigation
 * venue d'un autre site.
 */
export const returnCookieOptions = (secure: boolean) => ({ httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: 60 * 60 });
