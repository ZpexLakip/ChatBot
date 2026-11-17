import { config } from "./config.js";
import { structured, embed } from "./ia.js";

try {
  if (!config.geminiKey) throw Error("Configure GEMINI_API_KEY no .env.");
  // Texto público, sem dados de clientes ou de estoque.
  const response = await structured(
    "Responda com JSON contendo um booleano ok igual a true.",
    "Teste técnico",
    {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    },
  );
  if (response.ok !== true) throw Error("Resposta estruturada inesperada.");
  const vectors = await embed(["Documentação de criação de venda."]);
  console.log(
    `Gemini: resposta estruturada OK. Embedding: ${vectors[0].length} dimensões.`,
  );
  console.log("Nenhuma chamada à RevGás foi realizada.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
