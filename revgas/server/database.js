import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
export const docs = JSON.parse(
  readFileSync(new URL("../docs/knowledge.json", import.meta.url), "utf8"),
);
// Banco apenas da documentação, nunca do ERP. Modelo escolhe projeção e filtro permitidos; SQL parametrizado.
const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE docs (id TEXT PRIMARY KEY, title TEXT, body TEXT)");
const insert = db.prepare("INSERT INTO docs VALUES (?, ?, ?)");
for (const d of docs) insert.run(d.id, d.title, d.text);
export function executeReadPlan(p) {
  if (
    !p ||
    !["title", "body"].includes(p.field) ||
    typeof p.term !== "string" ||
    p.term.length > 150
  )
    throw Error("Plano SQL não permitido.");
  const column = p.field === "title" ? "title" : "body";
  return db
    .prepare(
      `SELECT id,title FROM docs WHERE instr(lower(${column}),lower(?))>0 LIMIT 10`,
    )
    .all(p.term);
}
