import { listFacts, tokenize, scoreFact, optionName, coverage } from "../src/ledger.mjs";

const text = process.argv[2];
const pt = tokenize(text);
const facts = listFacts().filter((f) => f.kind !== "note");

console.log(`proposal tokens: ${[...pt].join(" ")}\n`);

const rows = [];
for (const fact of facts) {
  const best = scoreFact(pt, fact);
  if (best.score > 0) rows.push({ fact: fact.id, title: fact.title, ...best });
}
rows.sort((a, b) => b.score - a.score);
for (const r of rows.slice(0, 6)) {
  console.log(`${r.score.toFixed(2)}  ${r.fact}  ${r.scope.padEnd(8)}  ${r.text.slice(0, 90)}`);
}
