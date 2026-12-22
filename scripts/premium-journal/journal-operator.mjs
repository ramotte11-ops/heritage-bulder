// S2 — Outil opérateur du journal Premium (mise en service, retour arrière).
// Poste opérateur uniquement, Node 24 :
//   node --import ./scripts/premium-journal/register.mjs scripts/premium-journal/journal-operator.mjs <commande>
// Commandes :
//   export [decisions.json]     export initial attesté, rapport conservé dans le journal
//   status <exportId>           l'export peut-il mettre le journal en service ?
//   settle                      solde des opérations interrompues (avant retour arrière)
//   revoke <exportId> <motif>   révocation définitive de l'export (retour arrière)
//   inspect key <droit> | term <hommage> | grant direct_payment|admin <référence>
//                               lecture seule d'une entrée (qualification), empreintes masquées
// Procédure complète : docs/s2-journal-premium.md §6. N'imprime aucun secret.
import { readFileSync } from "node:fs";
import { exportStatus, exportSummary, inspectJournal, operatorContext, parseInspectTarget, revokeInitialExport, runInitialExport,
  settleJournal } from "../../lib/premium-journal/operator.ts";

const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);

async function main(argv) {
  const [command, ...args] = argv;
  const ctx = operatorContext(process.env);
  switch (command) {
    case "export": {
      const run = await runInitialExport(ctx, args[0] ? readFileSync(args[0], "utf8") : null);
      print(exportSummary(run));
      return run.persisted === "written" && run.attestation.activatable && run.decisionsRejected === null ? 0 : 1;
    }
    case "status": {
      const state = await exportStatus(ctx, args[0]);
      print(state.status === "active" ? { status: "active", exportId: state.attestation.exportId } : state);
      return state.status === "active" ? 0 : 1;
    }
    case "settle": {
      const report = await settleJournal(ctx);
      print(report);
      return report.unresolved.length === 0 && report.anomalies.length === 0 ? 0 : 1;
    }
    case "revoke": {
      if (args.length !== 2) throw new Error("usage: revoke <exportId> <motif>");
      const result = await revokeInitialExport(ctx, args[0], args[1]);
      print({ revoked: args[0], result });
      return result === "written" ? 0 : 1;
    }
    case "inspect": {
      const result = await inspectJournal(ctx, parseInspectTarget(args));
      print(result);
      return result.present ? 0 : 1;
    }
    default:
      throw new Error("usage: export [decisions.json] | status <exportId> | settle | revoke <exportId> <motif> | inspect …");
  }
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
  process.stderr.write(`${error instanceof Error ? error.message : "premium journal operator failed"}\n`);
  process.exitCode = 2;
});
