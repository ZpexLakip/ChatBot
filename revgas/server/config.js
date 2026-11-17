import { existsSync, readFileSync } from "node:fs";
// Carrega as credenciais locais. Nunca disponibilize este arquivo ao navegador.
const file = new URL("../.env", import.meta.url);
if (existsSync(file)) {
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z_]+)=(.*)$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].trim();
    }
  }
}
const e = process.env;
export const config = {
  port: Number(e.PORT || 3002),
  key: e.REVGAS_API_KEY || "",
  write: e.ALLOW_REAL_SALES === "true",
  establishment: Number(e.REVGAS_ESTABLISHMENT_ID) || 2580,
  channel: e.REVGAS_CHANNEL || "",
  priceField: e.REVGAS_DEAL_PRICE_FIELD || "suggested_value",
  dealScope: e.REVGAS_DEAL_SCOPE || "generic",
  valueMode: e.REVGAS_SALE_VALUE_MODE || "unit",
  ai: e.AI_MODE !== "off" && !!e.GEMINI_API_KEY,
  geminiKey: e.GEMINI_API_KEY || "",
  model: e.GEMINI_MODEL || "gemini-3.5-flash-lite",
  embed: e.GEMINI_EMBED_MODEL || "gemini-embedding-001",
  // Autorize somente após verificar as regras de privacidade da empresa.
  allowAiCustomerData: e.AI_ALLOW_CUSTOMER_DATA === "true",
  hype: e.ENABLE_HYPE === "true",
  advancedRag: e.RAG_ADVANCED === "true",
};
