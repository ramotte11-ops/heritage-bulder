// COR-03 — Fichiers Supabase Storage : lecture pour la sauvegarde, écriture
// pour une restauration (destination déjà contrôlée par guard.ts).
export type StorageAccess = { url: string; apiKey: string; login?: { email: string; password: string }; fetch?: typeof fetch };

const encode = (path: string) => path.split("/").map(encodeURIComponent).join("/");
export class FileGone extends Error {}
class FileThere extends Error {}

/**
 * Accès Storage. Avec `login`, l'outil se connecte comme un compte de
 * sauvegarde qui ne peut que lire (règle RLS, docs/cor03 §7) ; sans lui, la clé
 * fournie sert directement.
 */
export function storage(access: StorageAccess) {
  const call = access.fetch ?? fetch;
  const origin = access.url.replace(/\/$/, "");
  let session: Promise<{ token: string; until: number }> | null = null;

  async function token(): Promise<string> {
    if (!access.login) return access.apiKey;
    const signIn = async () => {
      const response = await call(`${origin}/auth/v1/token?grant_type=password`, { method: "POST", signal: AbortSignal.timeout(30_000),
        headers: { apikey: access.apiKey, "content-type": "application/json" }, body: JSON.stringify(access.login) });
      if (!response.ok) throw new Error(`fichiers : connexion du compte de sauvegarde refusée (${response.status})`);
      const body = await response.json() as { access_token: string; expires_in: number };
      return { token: body.access_token, until: Date.now() + Math.max(60, body.expires_in - 300) * 1000 };
    };
    if (!session || (await session).until < Date.now()) session = signIn();
    try {
      return (await session).token;
    } catch (error) {
      session = null; // une panne passagère de la connexion ne condamne pas la suite
      throw error;
    }
  }

  async function request(method: string, path: string, body?: Uint8Array, headers: Record<string, string> = {}): Promise<Response> {
    for (let attempt = 1; ; attempt += 1) {
      let failure = "sans réponse";
      try {
        const response = await call(`${origin}/storage/v1/${path}`, { method, signal: AbortSignal.timeout(120_000),
          headers: { apikey: access.apiKey, authorization: `Bearer ${await token()}`, ...headers }, ...(body ? { body: body as BodyInit } : {}) });
        if (response.ok) return response;
        const text = await response.text();
        // Storage répond 400 avec « not_found » pour un fichier absent ou invisible.
        if (response.status === 404 || /"(statusCode|status)":\s*"?404|not_found/i.test(text)) throw new FileGone("fichiers : fichier absent");
        if (method === "POST" && /"(statusCode|status)":\s*"?409|"Duplicate"/.test(text)) throw new FileThere();
        failure = String(response.status);
        if (response.status < 500 && response.status !== 429 && response.status !== 408) throw new Error(`fichiers : refus (${method} ${failure})`);
      } catch (error) {
        if (error instanceof FileGone || error instanceof FileThere || (error instanceof Error && error.message.startsWith("fichiers : "))) throw error;
      }
      if (attempt >= 4) throw new Error(`fichiers : injoignable (${method} ${failure})`);
      await new Promise((resolve) => setTimeout(resolve, 250 * 4 ** (attempt - 1)));
    }
  }

  return {
    async read(bucket: string, path: string): Promise<Buffer> {
      return Buffer.from(await (await request("GET", `object/authenticated/${encodeURIComponent(bucket)}/${encode(path)}`)).arrayBuffer());
    },
    /** Jamais d'écrasement : `false` si un fichier occupe déjà cette place. */
    async write(bucket: string, path: string, body: Uint8Array, type: string, cache: string): Promise<boolean> {
      try {
        await request("POST", `object/${encodeURIComponent(bucket)}/${encode(path)}`, body, { "content-type": type, "cache-control": cache, "x-upsert": "false" });
        return true;
      } catch (error) {
        if (error instanceof FileThere) return false;
        throw error;
      }
    },
  };
}
export type Storage = ReturnType<typeof storage>;
