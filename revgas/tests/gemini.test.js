import test from "node:test";
import assert from "node:assert/strict";
import { createGemini } from "../server/ia.js";
import { createChat } from "../server/chatbot.js";

const ok = (value) => new Response(JSON.stringify(value), { status: 200 });

test("Gemini usa chave no cabeçalho e JSON estruturado", async () => {
  let sent;
  const gemini = createGemini({
    key: "TEST_KEY",
    model: "gemini-3.5-flash-lite",
    transport: async (url, req) => {
      sent = { url, headers: req.headers, body: JSON.parse(req.body) };
      return ok({
        candidates: [
          { content: { role: "model", parts: [{ text: '{"intent":"buy"}' }] } },
        ],
      });
    },
  });
  const result = await gemini.chat(
    [
      { role: "system", content: "Extraia a intenção" },
      { role: "user", content: "quero gás" },
    ],
    { format: { type: "object" } },
  );
  assert.equal(JSON.parse(result.content).intent, "buy");
  assert.equal(sent.headers["x-goog-api-key"], "TEST_KEY");
  assert.match(sent.url, /:generateContent$/);
  assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
  assert.equal(sent.body.generationConfig.responseJsonSchema.type, "object");
});

test("Gemini usa batch de embeddings e conserva ordem", async () => {
  const gemini = createGemini({
    key: "TEST_KEY",
    embeddingModel: "gemini-embedding-001",
    transport: async (url, req) => {
      assert.match(url, /:batchEmbedContents$/);
      assert.equal(JSON.parse(req.body).requests.length, 2);
      return ok({ embeddings: [{ values: [1, 2] }, { values: [3, 4] }] });
    },
  });
  assert.deepEqual(await gemini.embed(["a", "b"]), [
    [1, 2],
    [3, 4],
  ]);
});

test("Tool Calling preserva partes nativas e respostas de função", async () => {
  let count = 0;
  const gemini = createGemini({
    key: "TEST_KEY",
    transport: async (url, req) => {
      const b = JSON.parse(req.body);
      if (++count === 1) {
        assert.equal(b.tools[0].functionDeclarations[0].name, "catalogo");
        return ok({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: { name: "catalogo", id: "c1", args: {} },
                    thoughtSignature: "opaque",
                  },
                ],
              },
            },
          ],
        });
      }
      assert.equal(b.contents[1].parts[0].thoughtSignature, "opaque");
      assert.equal(b.contents[2].parts[0].functionResponse.id, "c1");
      assert.deepEqual(
        b.contents[2].parts[0].functionResponse.response.result,
        [{ stock: 2 }],
      );
      return ok({
        candidates: [
          {
            content: {
              role: "model",
              parts: [{ text: "Estoque consultado." }],
            },
          },
        ],
      });
    },
  });
  const history = [{ role: "user", content: "tem gás?" }];
  history.push(
    await gemini.chat(history, {
      tools: [
        {
          function: {
            name: "catalogo",
            description: "Consultar",
            parameters: { type: "object", properties: {} },
          },
        },
      ],
    }),
  );
  history.push({
    role: "tool",
    tool_name: "catalogo",
    callId: "c1",
    content: '[{"stock":2}]',
  });
  assert.equal((await gemini.chat(history)).content, "Estoque consultado.");
});

test("Dados de cadastro não são enviados ao modelo", async () => {
  const seen = [];
  const c = createChat({
    client: {
      establishments: async () => [{ id: 7 }],
      products: async () => [
        {
          id: 42,
          description: "GLP 13KG",
          establishment_id: 7,
          stock_quantity: 3,
        },
      ],
      customers: async () => [],
    },
    cfg: { ai: true, write: false },
    extract: async (t) => {
      seen.push(t);
      return { intent: "buy", product: "GLP 13KG", quantity: 2 };
    },
    question: async (t) => {
      seen.push(t);
      return { text: "Resposta" };
    },
  });
  const id = c.start().sessionId;
  await c.message(id, "quero dois botijões GLP 13KG");
  await c.message(id, "Pessoa autorizada");
  await c.message(id, "11999998888");
  assert.equal(seen.length, 1);
  assert.ok(!JSON.stringify(seen).includes("Pessoa autorizada"));
  assert.ok(!JSON.stringify(seen).includes("11999998888"));
});
