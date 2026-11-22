import test from "node:test";
import assert from "node:assert/strict";
import { createChat } from "../server/chatbot.js";
import { quoteGeneric } from "../server/revgas.js";
const cfg = {
  ai: false,
  write: false,
  establishment: 7,
  channel: "DISK",
  dealScope: "generic",
  priceField: "suggested_value",
  valueMode: "unit",
};
const product = {
  id: 42,
  description: "Produto de teste unitário",
  establishment_id: 7,
  stock_quantity: 3,
  inactive: false,
};
const forbidden = async () => {
  const e = Error("Sem permissão");
  e.status = 403;
  throw e;
};
const deals = [
  {
    product_id: 42,
    payment_type: "PIX",
    type: "PAYMENT_TYPE",
    suggested_value: 125,
  },
  {
    product_id: 42,
    payment_type: "CARTAO_DE_CREDITO",
    type: "PAYMENT_TYPE",
    suggested_value: 133,
  },
  {
    product_id: 99,
    payment_type: "MONEY",
    type: "PAYMENT_TYPE",
    suggested_value: 1,
  },
];
function stub(overrides = {}) {
  return {
    establishments: async () => [{ id: 7 }],
    products: async () => [product],
    customers: forbidden,
    payments: forbidden,
    deals: async (filters) => {
      assert.equal(filters.customer_isnull, true);
      assert.equal(filters.tag_isnull, true);
      return deals.filter(
        (d) => !filters.payment_type || d.payment_type === filters.payment_type,
      );
    },
    createSale: async () => {
      throw Error("Não deve gravar");
    },
    ...overrides,
  };
}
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
];
async function play(c, id, steps) {
  let r;
  for (const t of steps) r = await c.message(id, t);
  return r;
}
test("403 em clientes e pagamentos permite cotação usando acordos, sem criar venda", async () => {
  let writes = 0;
  const c = createChat({
    cfg,
    client: stub({
      createSale: async () => {
        writes++;
      },
    }),
  });
  const id = c.start().sessionId;
  const address = await play(c, id, order.slice(0, -1));
  assert.equal(address.stage, "complement");
  assert.deepEqual(address.options, [
    { label: "Pular complemento", value: "Pular complemento" },
  ]);
  const methods = await c.message(id, "Casa 2");
  assert.equal(methods.stage, "payment");
  assert.deepEqual(
    methods.options.map((p) => p.value),
    ["PIX", "CARTAO_DE_CREDITO"],
  );
  assert.match(methods.reply, /precisa ser confirmada/);
  const r = await c.message(id, "PIX");
  assert.equal(r.stage, "confirm");
  assert.match(r.reply, /250,00/);
  assert.match(r.reply, /Complemento: Casa 2/);
  await c.message(id, "Editar pedido");
  assert.equal((await c.message(id, "Complemento")).stage, "complement");
  const revised = await c.message(id, "Pular complemento");
  assert.equal(revised.stage, "confirm");
  assert.match(revised.reply, /250,00/);
  assert.doesNotMatch(revised.reply, /Casa 2/);
  const done = await c.message(id, "CONFIRMAR COTAÇÃO");
  assert.equal(done.done, true);
  assert.match(done.reply, /Nenhuma venda foi registrada/);
  assert.equal(writes, 0);
});
test("mesmo com escrita habilitada, cotação não permite POST se as permissões faltam", async () => {
  let writes = 0;
  const c = createChat({
    cfg: { ...cfg, write: true },
    client: stub({
      createSale: async () => {
        writes++;
      },
    }),
  });
  const id = c.start().sessionId;
  await play(c, id, [...order, "CARTAO_DE_CREDITO"]);
  assert.equal((await c.message(id, "CONFIRMAR VENDA")).done, false);
  const done = await c.message(id, "CONFIRMAR COTAÇÃO");
  assert.match(done.reply, /266,00/);
  assert.equal(writes, 0);
});
test("cotação não usa preço de produto diferente e bloqueia estoque insuficiente", async () => {
  const s = { product, establishmentId: 7, quantity: 2, payment: "MONEY" };
  await assert.rejects(quoteGeneric(stub(), s, cfg), /preço inequívoco/);
  await assert.rejects(
    quoteGeneric(
      stub({ products: async () => [{ ...product, stock_quantity: 0 }] }),
      { ...s, payment: "PIX" },
      cfg,
    ),
    /estoque/,
  );
});
test("endereço cadastrado inclui complemento", async () => {
  const c = createChat({
    cfg,
    client: stub({
      establishments: async () => [
        {
          id: 7,
          location: "Rua Teste",
          number: "10",
          city: "Cidade Teste",
          complement: "Sala 3",
        },
      ],
    }),
  });
  const r = await c.message(c.start().sessionId, "Onde fica a loja?");
  assert.match(r.reply, /Sala 3/);
});
