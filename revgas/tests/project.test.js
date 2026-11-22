import test from "node:test";
import assert from "node:assert/strict";
import { makeClient } from "../server/revgas.js";
import {
  normalizePhone,
  resolvePrice,
  makePayload,
  quote,
} from "../server/revgas.js";
import { docs, graphNeighbors, executeReadPlan } from "../server/rag.js";
import { createChat } from "../server/chatbot.js";
// Objetos sintéticos exclusivamente de teste automatizado: nunca são carregados pelo servidor.
const cfg = {
  ai: false,
  write: false,
  establishment: 7,
  channel: "DISK",
  priceField: "approved_value",
  valueMode: "unit",
};
const p = {
  id: 42,
  description: "Produto de teste unitário",
  establishment_id: 7,
  stock_quantity: 3,
};
const state = {
  customerId: 9,
  establishmentId: 7,
  product: p,
  quantity: 2,
  price: 100,
  payment: "PIX",
  location: "Rua teste",
  number: "12",
  neighborhood: "Bairro teste",
  city: "Cidade teste",
  state_federation: "Piauí",
};
const stub = {
  customers: async () => [{ id: 9, name: "Cliente Teste" }],
  establishments: async () => [{ id: 7, description: "Estabelecimento teste" }],
  products: async () => [p],
  payments: async () => [{ payment_type: "PIX", status: "ACTIVE" }],
  deals: async () => [{ approved_value: 100 }],
  createSale: async () => {
    throw Error("Não deveria gravar");
  },
};
test("Authorization sem Bearer e paginação oficial", async () => {
  let calls = [];
  const c = makeClient({
    key: "UNIT_TEST_KEY",
    interval: 0,
    transport: async (url, o) => {
      calls.push([url.toString(), o]);
      const page = Number(url.searchParams.get("page"));
      return new Response(
        JSON.stringify({
          data: [{ id: page }],
          pagination: { page, has_next: page === 1, total_count: 2 },
        }),
        { status: 200 },
      );
    },
  });
  assert.equal((await c.products(7)).length, 2);
  assert.equal(calls[0][1].headers.Authorization, "UNIT_TEST_KEY");
  assert.match(calls[0][0], /establishment_id=7/);
  assert.match(calls[1][0], /page=2/);
});
test("bloqueia POST por padrão e rotas arbitrárias", async () => {
  let count = 0;
  const c = makeClient({
    key: "test",
    write: false,
    transport: async () => {
      count++;
    },
  });
  await assert.rejects(c.createSale({}), /bloqueada/);
  await assert.rejects(c.request("/accounts"), /permitida/);
  assert.equal(count, 0);
});
test("429 tratado sem repetir automaticamente", async () => {
  let count = 0;
  const c = makeClient({
    key: "test",
    interval: 0,
    transport: async () => {
      count++;
      return new Response("{}", { status: 429 });
    },
  });
  await assert.rejects(c.products(7), /Limite/);
  assert.equal(count, 1);
});
test("intervalo entre requisições concorrentes", async () => {
  let times = [];
  const c = makeClient({
    key: "test",
    interval: 25,
    transport: async () => {
      times.push(Date.now());
      return new Response(
        JSON.stringify({ data: [], pagination: { has_next: false } }),
      );
    },
  });
  await Promise.all([c.products(7), c.payments(7), c.establishments()]);
  assert.equal(times.length, 3);
  assert.ok(times[1] - times[0] >= 20 && times[2] - times[1] >= 20);
});
test("preço desconhecido ou ambíguo bloqueia", () => {
  assert.throws(() => resolvePrice([], "approved_value"));
  assert.throws(() =>
    resolvePrice(
      [{ approved_value: 1 }, { approved_value: 2 }],
      "approved_value",
    ),
  );
  assert.throws(() => resolvePrice([{ value: 1 }], ""));
  assert.equal(resolvePrice([{ approved_value: 100 }], "approved_value"), 100);
});
test("contrato da venda e total em centavos", () => {
  const b = makePayload(state, cfg);
  assert.equal(b.products[0].value, 100);
  assert.equal(b.payments[0].value, 200);
  assert.equal(b.origin, "INTEGRATION");
  assert.equal(b.option, "NORMAL");
  assert.equal(b.broadcast, "NONE");
  assert.equal(
    makePayload(state, { ...cfg, valueMode: "total" }).products[0].value,
    200,
  );
  assert.throws(() => makePayload(state, { ...cfg, valueMode: "" }));
  assert.throws(() => makePayload({ ...state, quantity: 4 }, cfg));
});
test("estoque e pagamento reconsultados", async () => {
  assert.equal((await quote(stub, state, cfg)).price, 100);
  await assert.rejects(
    quote(
      { ...stub, products: async () => [{ ...p, stock_quantity: 0 }] },
      state,
      cfg,
    ),
    /estoque/,
  );
  await assert.rejects(
    quote({ ...stub, payments: async () => [] }, state, cfg),
    /Pagamento/,
  );
});
test("consulta SQL parametrizada e grafo de documentos", () => {
  assert.ok(docs.some((d) => d.id === "createSale"));
  assert.ok(
    graphNeighbors(docs.filter((d) => d.id === "createSale")).length > 1,
  );
  assert.ok(executeReadPlan({ field: "title", term: "venda" }).length > 0);
  assert.throws(() =>
    executeReadPlan({ field: "id; DROP TABLE docs", term: "" }),
  );
  assert.deepEqual(
    executeReadPlan({ field: "title", term: "' OR 1=1 --" }),
    [],
  );
});
const order = [
  "Comprar gás",
  "42",
  "2",
  "Cliente Teste",
  "11999998888",
  "Rua teste",
  "12",
  "Bairro teste",
  "Cidade teste",
  "PI",
  "Pular complemento",
  "PIX",
];
async function play(c, id, steps) {
  let r;
  for (const t of steps) r = await c.message(id, t);
  return r;
}
test("fluxo de venda em leitura: catálogo, exemplos e confirmação", async () => {
  const c = createChat({ client: stub, cfg });
  const start = c.start();
  assert.match(start.reply, /Como posso ajudar/);
  assert.equal(start.options.length, 5);
  const id = start.sessionId;
  const cat = await c.message(id, "Comprar gás");
  assert.equal(cat.options[0].value, "42");
  assert.match((await c.message(id, "42")).reply, /Quantas/);
  assert.match((await c.message(id, "2")).reply, /Maria Silva/);
  assert.match((await c.message(id, "Cliente Teste")).reply, /DDD/);
  assert.match((await c.message(id, "Não sei")).reply, /localizar/);
  const r = await play(c, id, order.slice(4));
  assert.match(r.reply, /Confira/);
  assert.ok(r.options.some((o) => o.label === "Editar pedido"));
  await c.message(id, "Editar pedido");
  assert.equal((await c.message(id, "Quantidade")).stage, "quantity");
  const revised = await c.message(id, "1");
  assert.equal(revised.stage, "confirm");
  assert.match(revised.reply, /1 ×/);
  assert.match(revised.reply, /Rua teste, 12/);
  assert.match(revised.reply, /Cliente Teste/);
  assert.doesNotMatch(r.reply, /Complemento:/);
  const done = await c.message(id, "CONFIRMAR PEDIDO");
  assert.equal(done.done, true);
  assert.match(done.reply, /NÃO foi registrado/);
});
test("cliente sem permissão: continua rascunho, não registra", async () => {
  const c = createChat({
    client: {
      ...stub,
      customers: async () => {
        const e = Error("Chave sem permissão");
        e.status = 403;
        throw e;
      },
      payments: async () => {
        const e = Error("Chave sem permissão");
        e.status = 403;
        throw e;
      },
    },
    cfg,
  });
  const id = c.start().sessionId;
  const r = await play(c, id, order.slice(0, -1));
  assert.equal(r.stage, "blocked");
  assert.match(r.reply, /formas de pagamento/);
  assert.match(r.reply, /Nenhuma venda/);
  assert.equal(r.done, false);
});
test("cliente desconhecido não gera registro fictício", async () => {
  const c = createChat({ client: { ...stub, customers: async () => [] }, cfg });
  const id = c.start().sessionId;
  const r = await play(c, id, order);
  assert.equal(r.stage, "blocked");
  assert.match(r.reply, /cliente real identificado/);
});
test("envio autorizado uma vez, somente após confirmação exata", async () => {
  let writes = 0;
  const c = createChat({
    client: {
      ...stub,
      createSale: async (payload) => {
        writes++;
        assert.equal(payload.complement, "Apto 302, bloco B");
        return { id: 88, status: "OPEN", total: 200 };
      },
    },
    cfg: { ...cfg, write: true },
  });
  const id = c.start().sessionId;
  const r = await play(c, id, [
    ...order.slice(0, -2),
    "Apto 302, bloco B",
    "PIX",
  ]);
  assert.match(r.reply, /Complemento: Apto 302, bloco B/);
  await c.message(id, "sim");
  assert.equal(writes, 0);
  assert.match((await c.message(id, "CONFIRMAR VENDA")).reply, /ID: 88/);
  await c.message(id, "CONFIRMAR VENDA");
  assert.equal(writes, 1);
});
test("texto livre interpreta pedido, pergunta não avança etapa", async () => {
  let count = 0;
  const c = createChat({
    client: stub,
    cfg: { ...cfg, ai: true },
    extract: async () => ({ intent: "buy", product: "42", quantity: 2 }),
    question: async () => {
      count++;
      return { text: "Resposta recuperada" };
    },
  });
  const id = c.start().sessionId;
  assert.match(
    (await c.message(id, "O que é P13?")).reply,
    /Resposta recuperada/,
  );
  assert.match(
    (await c.message(id, "quero dois botijões")).reply,
    /Maria Silva/,
  );
  assert.match(
    (await c.message(id, "Qual o prazo de entrega?")).reply,
    /Resposta recuperada/,
  );
  assert.equal(count, 2);
  assert.match((await c.message(id, "Cliente Teste")).reply, /telefone/);
});
test("saudação não avança cadastro; pergunta de preço não inventa", async () => {
  const c = createChat({ client: stub, cfg });
  const id = c.start().sessionId;
  assert.equal((await c.message(id, "opa")).stage, "menu");
  await play(c, id, order.slice(0, 3));
  for (const msg of ["oi", "opa", "bom dia", "123"])
    assert.equal((await c.message(id, msg)).stage, "name");
  assert.match(
    (await c.message(id, "Quanto custa?")).reply,
    /não tenho um valor oficial/,
  );
});
