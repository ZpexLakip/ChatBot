import test from "node:test";
import assert from "node:assert/strict";
import { createChat } from "../server/chatbot.js";
import { answerSimple } from "../server/rag.js";
const cfg = { ai: true, write: false, establishment: 2580 };
// Fixtures exclusively in tests; no mock catalog or address is used at runtime.
test("pergunta do print e esclarecimento: loja física, não servidor", async () => {
  let calls = 0;
  const c = createChat({
    cfg,
    client: { establishments: async () => [{ id: 2580 }] },
    question: async () => {
      calls++;
      return { text: "https://api.revgas.com/v1" };
    },
  });
  const id = c.start().sessionId;
  for (const t of [
    "Como faço pra ir até a rede da RevGas?",
    "digo, o local real",
  ]) {
    const r = await c.message(id, t);
    assert.equal(r.stage, "menu");
    assert.match(r.reply, /endereço completo/);
    assert.doesNotMatch(r.reply, /https?:|servidor|endpoint/);
  }
  assert.equal(calls, 0);
});
test("endereço físico retornado pelo estabelecimento é usado; sede não é confundida com revenda", async () => {
  const c = createChat({
    cfg,
    client: {
      establishments: async () => [
        {
          id: 2580,
          address: {
            location: "Rua Teste Unitário",
            number: 12,
            city: "Cidade Teste",
          },
        },
      ],
    },
  });
  const id = c.start().sessionId;
  assert.match(
    (await c.message(id, "Onde fica a loja?")).reply,
    /Rua Teste Unitário, 12, Cidade Teste/,
  );
  assert.match(
    (await c.message(id, "Qual o endereço da sede da RevGás?")).reply,
    /não tenho o endereço oficial da sede/i,
  );
});
test("consulta negada não inventa localização", async () => {
  const c = createChat({
    cfg,
    client: {
      establishments: async () => {
        throw Error("403");
      },
    },
  });
  assert.match(
    (await c.message(c.start().sessionId, "Onde fica a loja?")).reply,
    /Não consegui consultá-lo/,
  );
});
test("dúvida de consumidor não recebe documentação técnica; consulta técnica recebe", async () => {
  let sent;
  const generate = async (messages) => {
    sent = messages;
    return { content: "Resposta curta" };
  };
  await answerSimple("O que é GLP?", {}, 2580, null, {
    previousQuestion: "Como funciona o gás?",
    generate,
  });
  let data = JSON.parse(sent[1].content);
  assert.equal(data.context.previousQuestion, "Como funciona o gás?");
  assert.equal(data.context.documents, undefined);
  await answerSimple("Qual endpoint POST da API cria venda?", {}, 2580, null, {
    generate,
  });
  data = JSON.parse(sent[1].content);
  assert.ok(data.context.documents.length > 0);
});
test("bloqueia endereço de servidor em resposta ao consumidor", async () => {
  const r = await answerSimple("Como funciona a entrega?", {}, 2580, null, {
    generate: async () => ({ content: "Acesse https://api.revgas.com/v1" }),
  });
  assert.doesNotMatch(r.text, /https?:|api\.revgas/);
});
test("conserva a pergunta anterior sem enviar cadastro", async () => {
  const seen = [];
  const c = createChat({
    cfg,
    client: {},
    question: async (t, c, e, p, ctx) => {
      seen.push(ctx.previousQuestion);
      return { text: "Resposta" };
    },
  });
  const id = c.start().sessionId;
  await c.message(id, "O que é GLP?");
  await c.message(id, "E como funciona?");
  assert.deepEqual(seen, [null, "O que é GLP?"]);
});
