import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { deletionDigest, deletionKey, deletionUuid, emptyDeletionDigest, openDeletionReceipt, readDeletionEvidence, registerNextDeletion, signDeletionEvidence,
  verifyDeletionRestore } from "../../lib/owner/deletion-ledger.ts";
import { deletionRegisterConfiguration } from "../../lib/owner/deletion-register-configuration.ts";
import { netlifyDeletionRegister, operatorDeletionRegisterAccess } from "../../lib/owner/netlify-deletion-register.ts";
import { cleanupScopeSha256, ordinaryCleanupProof, verifyOrdinaryCleanupProof } from "../../lib/media/ordinary-cleanup-proof.mjs";

// Operator workstation only: HERITAGE_RECOVERY_BLOBS_TOKEN is created for the
// intervention and revoked afterwards. The hosted runtime never holds it.
function operatorRegister() {
  return netlifyDeletionRegister(process.env, undefined, operatorDeletionRegisterAccess());
}

function needed(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function projectUrl(value) {
  const url = new URL(value);
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(value)) throw new Error("Expected a Supabase project HTTPS origin");
  return url;
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function runSql(project, query) {
  // A direct connection with certificate verification binds the operator
  // command to the intended source or restored project. Never log the DSN.
  const connection = new URL(needed("HERITAGE_RECOVERY_DATABASE_URL"));
  if (!["postgresql:", "postgres:"].includes(connection.protocol) || connection.hostname !== `db.${project.hostname}`
    || connection.searchParams.get("sslmode") !== "verify-full") throw new Error("Recovery database connection does not match project");
  for (const key of connection.searchParams.keys()) {
    if (key !== "sslmode" && key !== "sslrootcert") throw new Error("Unexpected recovery database connection option");
  }
  const password = decodeURIComponent(connection.password);
  connection.password = "";
  const args = ["-X", "-qAtw", "-v", "ON_ERROR_STOP=1", "--dbname", connection.toString()];
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  const { status, error, stdout } = spawnSync("psql", args, {
    env: { ...env, PGPASSWORD: password, PGOPTIONS: "-c standard_conforming_strings=on" },
    input: query, encoding: "utf8", maxBuffer: 1024 * 1024,
  });
  if (error || status !== 0) throw new Error("Operator SQL step failed");
  return stdout.trim();
}

async function main() {
  const command = process.argv[2];
  if (["inspect-cleanups", "attest-cleanup", "resolve-cleanup"].includes(command)) {
    cleanupAdmissions(command, projectUrl(needed("HERITAGE_RECOVERY_TARGET")), process.argv[3]);
    return;
  }
  const incident = needed("HERITAGE_RECOVERY_INCIDENT");
  if (!deletionUuid(incident)) throw new Error("Invalid incident");
  const target = projectUrl(needed("HERITAGE_RECOVERY_TARGET"));
  const epoch = needed("HERITAGE_DELETION_REGISTER_EPOCH");
  if (!deletionUuid(epoch)) throw new Error("Invalid register epoch");
  if (command === "qualify") {
    if (needed("HERITAGE_RECOVERY_ACCESS_VERIFIED") !== incident) throw new Error("Provider qualification must be verified");
    const config = deletionRegisterConfiguration();
    if (!config) throw new Error("Missing register configuration");
    const tip = JSON.parse(runSql(target, `select jsonb_build_object('rank',last_rank,'digest',last_digest)
      from public.memorial_deletion_register where singleton and epoch=${sqlLiteral(epoch)} and not exists(
        select from public.memorial_deletion_operations where finalized_at is null);`));
    if (!Number.isSafeInteger(tip.rank) || tip.rank < 0 || tip.rank === Number.MAX_SAFE_INTEGER) throw new Error("Invalid rank");
    const register = operatorRegister();
    let seen = emptyDeletionDigest;
    if (tip.rank > 0) {
      const envelope = await register.read(epoch, tip.rank);
      if (envelope === null) throw new Error("Missing confirmed receipt");
      openDeletionReceipt(config.key, epoch, tip.rank, envelope);
      seen = deletionDigest(envelope);
    }
    if (seen !== tip.digest || await register.read(epoch, tip.rank + 1) !== null) throw new Error("Unverified register head");
    if (runSql(target, `select public.qualify_memorial_deletion_register_v1(${[epoch,config.digest].map(sqlLiteral).join(",")});`) !== "t") {
      throw new Error("Register qualification refused");
    }
    process.stdout.write(JSON.stringify({ qualified: true, rank: tip.rank }) + "\n");
    return;
  }
  if (command === "settle" || command === "cut" || command === "resolve") {
    const source = projectUrl(needed("HERITAGE_RECOVERY_SOURCE"));
    if (needed("HERITAGE_RECOVERY_SOURCE_FROZEN") !== incident) throw new Error("Source ingress freeze must be verified");
    if (command === "resolve") {
      const config = deletionRegisterConfiguration();
      if (!config) throw new Error("Missing register configuration");
      const head = JSON.parse(runSql(source, `select jsonb_build_object('id',id,'rank',rank,'envelope',envelope)
        from public.memorial_deletion_operations where finalized_at is null and receipt_failure='conflict' limit 1;`));
      if (!deletionUuid(head.id) || openDeletionReceipt(config.key, epoch, head.rank, head.envelope).id !== head.id ||
          await operatorRegister().read(epoch, head.rank) !== head.envelope) throw new Error("Register conflict persists");
      const parameters = [epoch,config.digest,head.id,deletionDigest(head.envelope)].map(sqlLiteral).join(",");
      if (runSql(source, `select public.resolve_memorial_deletion_receipt_conflict_v1(${parameters});`) !== "t") {
        throw new Error("Register conflict resolution refused");
      }
      process.stdout.write(JSON.stringify({ resolved: true, rank: head.rank }) + "\n");
      return;
    }
    if (command === "settle") {
      const config = deletionRegisterConfiguration();
      if (!config) throw new Error("Missing register configuration");
      const resumed = await registerNextDeletion({
        async claim(value) {
          return JSON.parse(runSql(source, `select coalesce(public.claim_memorial_deletion_receipt_v2(${[value,config.digest].map(sqlLiteral).join(",")}), 'null');`));
        },
        async seal(id, envelope) {
          return runSql(source, `select public.seal_memorial_deletion_receipt_v1(${sqlLiteral(id)},${sqlLiteral(envelope)});`);
        },
        async finish(value, id, digest) {
          return runSql(source, `select public.finish_memorial_deletion_receipt_v2(${[value,config.digest,id,digest].map(sqlLiteral).join(",")});`) === "t";
        },
      }, operatorRegister(), epoch, config.key);
      process.stdout.write(JSON.stringify({ resumed: resumed !== null }) + "\n");
      return;
    }
    const privateKey = readFileSync(needed("HERITAGE_RECOVERY_OPERATOR_PRIVATE_KEY_FILE"), "utf8");
    const state = JSON.parse(runSql(source, `select public.freeze_memorial_deletion_register_v1(${sqlLiteral(epoch)});`));
    process.stdout.write(signDeletionEvidence(privateKey, "cut", { ...state, incident, source: source.origin, target: target.origin }) + "\n");
    return;
  }
  if (command !== "replay" && command !== "inventory" && command !== "release") {
    throw new Error("Expected qualify, settle, resolve, cut, replay, inventory or release");
  }
  const publicKey = needed("HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY");
  const signedCut = readFileSync(needed("HERITAGE_RECOVERY_CUT_FILE"), "utf8").trim();
  const candidate = readDeletionEvidence(publicKey, "cut", signedCut);
  if (candidate?.target !== target.origin || candidate?.epoch !== epoch) throw new Error("Cut is for a different recovery target");
  const { cut, receipts } = await verifyDeletionRestore(operatorRegister(), deletionKey(process.env.HERITAGE_DELETION_RECEIPT_KEY),
    publicKey, signedCut, incident);
  const scope = [sqlLiteral(incident), sqlLiteral(cut.epoch), String(cut.rank), sqlLiteral(cut.digest)].join(",");
  if (command === "replay") {
    // Separate transactions keep the database frozen even if replay rolls back.
    runSql(target, "update public.memorial_deletion_register set frozen=true where singleton;");
    runSql(target, `select public.restore_memorial_deletion_register_v1(${scope}, ${sqlLiteral(JSON.stringify(receipts))}::jsonb);`);
    process.stdout.write(JSON.stringify({ replayed: true, rank: cut.rank }) + "\n");
    return;
  }
  if (command === "inventory") {
    const candidates = JSON.stringify(receipts.map((receipt) => receipt.memorialId));
    const absent = new Set(JSON.parse(runSql(target, `
      select coalesce(jsonb_agg(value), '[]') from jsonb_array_elements_text(${sqlLiteral(candidates)}::jsonb) ids
      where not exists(select from public.memorials m where m.id=ids.value::uuid);
    `)));
    const items = receipts.filter((receipt) => absent.has(receipt.memorialId))
      .map((receipt) => ({ storagePrefix: `${receipt.memorialId}/`, videoRefs: receipt.videoRefs }));
    writeFileSync(needed("HERITAGE_RECOVERY_INVENTORY_FILE"), JSON.stringify({ incident, items }) + "\n", { flag: "wx", mode: 0o600 });
    process.stdout.write(JSON.stringify({ records: items.length }) + "\n");
    return;
  }
  if (needed("HERITAGE_RECOVERY_ACCESS_VERIFIED") !== incident) throw new Error("Recovery access checks must be verified");
  const privateKey = readFileSync(needed("HERITAGE_RECOVERY_OPERATOR_PRIVATE_KEY_FILE"), "utf8");
  const release = signDeletionEvidence(privateKey, "release", { incident, target: target.origin, digest: cut.digest,
    rank: cut.rank, verifiedAt: new Date().toISOString() });
  readDeletionEvidence(publicKey, "release", release);
  if (runSql(target, `select public.release_memorial_deletion_register_v1(${scope});`) !== "t") {
    throw new Error("Database has no matching applied recovery proof");
  }
  process.stdout.write(release + "\n");
}

function cleanupAdmissions(command, project, execution) {
  if ((execution !== undefined || command !== "inspect-cleanups") && !deletionUuid(execution)) throw new Error("Invalid admission");
  if (command === "inspect-cleanups") {
    const filter = execution === undefined ? "" : `where id=${sqlLiteral(execution)}`;
    const records = JSON.parse(runSql(project, `select coalesce(jsonb_agg(a order by a.started_at,a.id),'[]')
      from (select id,operation,resources,started_at,uncertain_at from public.memorial_ordinary_cleanup_executions
      ${filter} order by started_at,id limit 25) a;`));
    const items = records.map((record) => ({ ...record, scopeSha256: record.operation === null ? null : cleanupScopeSha256(record) }));
    writeFileSync(needed("HERITAGE_RECOVERY_INVENTORY_FILE"), JSON.stringify(items) + "\n", { flag: "wx", mode: 0o600 });
    process.stdout.write(JSON.stringify({ records: items.length }) + "\n");
    return;
  }
  const admission = JSON.parse(runSql(project, `select row_to_json(a) from
    (select id,operation,resources from public.memorial_ordinary_cleanup_executions where id=${sqlLiteral(execution)}) a;`));
  const evidence = readFileSync(needed("HERITAGE_RECOVERY_CLEANUP_EVIDENCE_FILE"));
  if (evidence.length > 65_536) throw new Error("Cleanup evidence is too large");
  if (command === "attest-cleanup") {
    const proof = ordinaryCleanupProof(project.origin, admission, evidence);
    const privateKey = readFileSync(needed("HERITAGE_RECOVERY_OPERATOR_PRIVATE_KEY_FILE"), "utf8");
    process.stdout.write(signDeletionEvidence(privateKey, "ordinary-cleanup", proof) + "\n");
    return;
  }
  const publicKey = needed("HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY");
  const token = readFileSync(needed("HERITAGE_RECOVERY_CLEANUP_PROOF_FILE"), "utf8").trim();
  const proof = verifyOrdinaryCleanupProof(publicKey, token, project.origin, admission, evidence);
  const parameters = [execution, admission.operation].map(sqlLiteral).join(",");
  const resources = admission.resources.map(sqlLiteral).join(",");
  const evidenceParameters = [proof.result, proof.evidenceSha256].map(sqlLiteral).join(",");
  if (runSql(project, `select public.resolve_ordinary_memorial_cleanup_v1(${parameters},array[${resources}],${evidenceParameters});`) !== "t") {
    throw new Error("Cleanup resolution refused");
  }
  process.stdout.write(JSON.stringify({ resolved: true }) + "\n");
}

main().catch((error) => {
  // The verification may read withdrawn identities. Restrict diagnostics to
  // the controlled status and never output a provider or database exception.
  process.stderr.write("Recovery operation blocked. Inspect the incident proof, credentials and database state in the isolated environment.\n");
  process.stderr.write(JSON.stringify({ restoration: "blocked", reopening: "locked", status: "red" }) + "\n");
  if (!(error instanceof Error)) process.stderr.write("Unexpected recovery failure.\n");
  process.exitCode = 1;
});
