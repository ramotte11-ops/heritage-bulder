// CI-01 — aucun test ne peut être ignoré en silence.
//
// Vitest sort en succès quand des tests sont ignorés. Ce contrôle relit son
// rapport JSON et échoue sur tout test non exécuté qui n'est pas déclaré ici.
//
//   node scripts/ci/test-report-guard.mjs unit <rapport.json>   (npm test)
//   node scripts/ci/test-report-guard.mjs sql  <rapport.json>   (base jetable)
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Suites PostgreSQL : ignorées par `npm test` (sans moteur), exécutées en
// totalité par scripts/db/premium-journal-integration.sh. La valeur est le
// nombre minimal de tests : ajouter un test ne demande rien, en retirer un
// oblige à modifier ce fichier.
const SQL_SUITES = {
  "lib/premium-journal/sql-integration.test.ts": 16,
  "lib/entitlement/hh1-durability.test.ts": 8,
  "lib/entitlement/hh1-redeem.test.ts": 9,
};

// Générateurs de relevés, sans aucune assertion : ils n'écrivent un fichier
// que sur demande (R1_EVIDENCE_FILE / R2_EVIDENCE_FILE). Les mêmes parcours et
// frontières sont vérifiés par les tests actifs « pour tout k » du même fichier.
const EVIDENCE_ONLY = new Set([
  "lib/commerce/pricing/price-manager.reauthorization.test.ts > 10-C.2-R1 — relevé de preuves relevé exhaustif des frontières",
  "lib/commerce/pricing/price-manager.transport.test.ts > 10-C.2-R2 — relevé de preuves (transport) relevé exhaustif des frontières HTTP et SQL",
]);

const [mode, reportFile] = process.argv.slice(2);
if (!["unit", "sql"].includes(mode) || !reportFile) {
  console.error("usage : test-report-guard.mjs unit|sql <rapport.json>");
  process.exit(2);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const report = JSON.parse(readFileSync(reportFile, "utf8"));
const problems = report.success === true ? [] : ["le rapport Vitest n'est pas un succès"];
const counts = { passed: 0, declared: 0 };
const passedByFile = new Map();

for (const suite of report.testResults) {
  const file = path.relative(root, suite.name).split(path.sep).join("/");
  for (const test of suite.assertionResults) {
    if (test.status === "passed") {
      counts.passed += 1;
      passedByFile.set(file, (passedByFile.get(file) ?? 0) + 1);
    } else if (mode === "unit" && (file in SQL_SUITES || EVIDENCE_ONLY.has(`${file} > ${test.fullName}`))) {
      counts.declared += 1;
    } else {
      problems.push(`test non exécuté (${test.status}) : ${file} > ${test.fullName}`);
    }
  }
}
if (counts.passed === 0) problems.push("aucun test exécuté");
if (mode === "sql") {
  for (const [file, minimum] of Object.entries(SQL_SUITES)) {
    const passed = passedByFile.get(file) ?? 0;
    console.log(`${file} : ${passed} réussis (minimum ${minimum})`);
    if (passed < minimum) problems.push(`${file} : ${passed} tests réussis, ${minimum} attendus au minimum`);
  }
}

console.log(`${counts.passed} tests réussis, ${counts.declared} ignorés déclarés, ${problems.length} anomalie(s)`);
for (const problem of problems) console.error(`${process.env.GITHUB_ACTIONS ? "::error::" : "ÉCHEC "}${problem}`);
process.exit(problems.length === 0 ? 0 : 1);
