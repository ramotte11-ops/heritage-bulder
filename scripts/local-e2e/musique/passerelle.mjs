// Passerelle de la pile Supabase LOCALE (à la place de Kong) : /auth/v1, /rest/v1, /storage/v1.
// Le stockage y est journalisé (octets réellement servis), et une adresse expirée
// peut être provoquée : POST /essai/coupure → la prochaine lecture d'une chanson
// est interrompue au quart du fichier, après deux secondes et demie, et son
// adresse refusée ensuite (deux adresses signées la même seconde sont identiques).
import http from "node:http";
import { appendFileSync } from "node:fs";

const PORT = Number(process.env.PORT ?? 54321), LOG = process.env.STORAGE_LOG;
const SERVICES = { "/auth/v1": 9999, "/rest/v1": 3001, "/storage/v1": 5000 };
let armed = false;
const expired = new Set();

http.createServer((request, response) => {
  const cors = { "access-control-allow-origin": request.headers.origin ?? "*", "access-control-allow-headers": "*, authorization, apikey, content-type, x-client-info, x-upsert, cache-control, range", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  if (request.method === "OPTIONS") return response.writeHead(204, cors).end();
  if (request.url === "/essai/coupure") { armed = true; return response.writeHead(204).end(); }
  const service = Object.keys(SERVICES).find((path) => request.url.startsWith(path));
  if (service === undefined) return response.writeHead(404).end();
  if (expired.has(request.url)) return response.writeHead(400, { "content-type": "application/json", ...cors }).end("{}");
  const cut = armed && request.method === "GET" && /song\.mp3\?/.test(request.url);
  if (cut) { armed = false; expired.add(request.url); }
  const headers = { ...request.headers, "x-forwarded-host": `127.0.0.1:${PORT}`, "x-forwarded-proto": "http" };
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  const upstream = http.request({ host: "127.0.0.1", port: SERVICES[service], method: request.method, path: request.url.slice(service.length) || "/", headers }, (answer) => {
    const length = Number(answer.headers["content-length"] ?? 0);
    let bytes = 0;
    response.writeHead(answer.statusCode, { ...answer.headers, ...cors });
    answer.on("data", (chunk) => {
      if (cut && bytes + chunk.length > length / 4) {
        response.write(chunk.subarray(0, Math.max(0, Math.floor(length / 4) - bytes)), () => setTimeout(() => response.destroy(), 2500));
        answer.destroy();
        return;
      }
      bytes += chunk.length;
      response.write(chunk);
    });
    answer.on("end", () => {
      response.end();
      if (LOG && service === "/storage/v1") appendFileSync(LOG, `${Date.now()} ${request.method} ${answer.statusCode} ${request.url.split("?")[0]} ${request.headers.range ?? "-"} ${bytes}\n`);
    });
  });
  upstream.on("error", (error) => { if (!response.headersSent) response.writeHead(502); response.end(String(error)); });
  request.pipe(upstream);
}).listen(PORT, "127.0.0.1");
