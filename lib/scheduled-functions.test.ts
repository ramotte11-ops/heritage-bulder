import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * QG-QUAL-01 — the scheduled functions are loaded here as Netlify publishes
 * them: our files in one ES module, every package left outside and resolved by
 * Node itself. Vitest and Next.js both resolve `next/navigation`; Node does
 * not, and technical-watch failed on that line at every production pass while
 * its tests were green.
 */
const root = resolve(import.meta.dirname, "..");
const functions = join(root, "netlify/functions");
/** COR-07 — outside the published directory: nothing there is deployed, called nor billed. */
const paused = join(root, "netlify/functions-en-pause");
/** COR-03 — answers the backup machine when asked; has no schedule. */
const ON_REQUEST = "backup-registers.mts";
const run = promisify(execFile);
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "heritage-functions-"));
  await symlink(join(root, "node_modules"), join(directory, "node_modules"), "junction");
});
afterAll(async () => {
  await unlink(join(directory, "node_modules"));
  await rm(directory, { recursive: true, force: true });
});

/** Built, then loaded and called by Node alone, as an unpublished deploy: nothing may run. */
async function load(folder: string, name: string) {
  const bundle = await rolldown({
    input: join(folder, name), platform: "node", tsconfig: join(root, "tsconfig.json"),
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("@/") && !/^[A-Za-z]:/.test(id),
  });
  const file = join(directory, name.replace(/\.mts$/, ".mjs"));
  const { output } = await bundle.write({ file, format: "esm", codeSplitting: false });
  await bundle.close();
  const script = `const m = await import(${JSON.stringify(pathToFileURL(file).href)});
    const r = await m.default(new Request("https://example.invalid", { method: "POST" }), { deploy: { context: "deploy-preview", published: false } });
    console.log(JSON.stringify({ schedule: m.config?.schedule, status: r.status }));`;
  const { stdout } = await run(process.execPath, ["--input-type=module", "-e", script], { cwd: directory, env: { NODE_ENV: "production", PATH: process.env.PATH } });
  return { ...(JSON.parse(stdout) as { schedule?: string; status: number }), imports: output.flatMap((chunk) => (chunk.type === "chunk" ? chunk.imports : [])) };
}

describe("scheduled functions, as Netlify publishes them", async () => {
  const files = (await Promise.all([functions, paused].map(async (folder) =>
    (await readdir(folder)).filter((name) => name.endsWith(".mts")).sort().map((name) => [name, folder] as const)))).flat();

  it("are the two active ones: any other file there would be published too", async () => {
    expect(await readdir(functions).then((all) => all.sort())).toEqual(["commerce-reconcile.mts", "media-sweep.mts"]);
  });

  it("keep the disabled services apart, ready to come back as they are", async () => {
    expect(await readdir(paused).then((all) => all.sort())).toEqual(["LISEZMOI.md", ON_REQUEST, "family-mail.mts", "technical-watch.mts"]);
  });

  it.each(files)("%s loads in Node alone, without Next.js, and stays inert outside production", async (name, folder) => {
    const { schedule, status, imports } = await load(folder, name);
    if (name === ON_REQUEST) {
      expect(schedule).toBeUndefined();
      expect(status).toBe(404);
    } else {
      expect(schedule).toMatch(/^[\d*,/]+ \* \* \* \*$/);
      expect(status).toBe(204);
    }
    expect(imports.filter((id) => /^(next|react|react-dom)(\/|$)/.test(id))).toEqual([]);
  }, 20_000);
});
