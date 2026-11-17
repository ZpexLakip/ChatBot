import test from "node:test";
import assert from "node:assert/strict";
import { createChat } from "../server/chatbot.js";
import { genericPaymentPrices } from "../server/revgas.js";
const cfg = {
  ai: false,
  write: false,
  establishment: 7,
  channel: "",
  dealScope: "generic",
  priceField: "suggested_value",
  valueMode: "unit",
};
const product = {
  id: 42,
  description: "GLP 13KG",
  establishment_id: 7,
  stock_quantity: 5,
  inactive: false,
};
const rows = [
  {
    product_id: 42,
    payment_type: "PIX",
    type: "PAYMENT_TYPE",
    suggested_value: 125,
  },
  {
    product_id: 42,
    payment_type: "MONEY",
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
    product_id: 42,
    payment_type: "CARTAO_DE_DEBITO",
    type: "PAYMENT_TYPE",
    suggested_value: 125,
  },
  {
    product_id: 42,
    payment_type: "PIX",
    type: "PAYMENT_TYPE",
    customer_id: 1,
    suggested_value: 1,
  },
];
const forbidden = async () => {
  throw Object.assign(Error("Sem permissão"), { status: 403 });
};
const client = {
  establishments: async () => [{ id: 7 }],
  products: async () => [product],
  deals: async (q) => {
    assert.equal(q.customer_isnull, true);
    assert.equal(q.tag_isnull, true);
    return rows.filter(
      (r) => !q.payment_type || r.payment_type === q.payment_type,
    );
  },
  customers: forbidden,
  payments: forbidden,
  createSale: async () => {
    throw Error("Não deve gravar");
  },
};
test("Consultar preços antes de informar dados pessoais e continuar compra", async () => {
  let lookups = 0;
  const c = createChat({
    cfg,
    client: {
      ...client,
      customers: async () => {
        lookups++;
        return [];
      },
    },
  });
  const id = c.start().sessionId;
  assert.equal((await c.message(id, "Consultar preços")).stage, "product");
  const r = await c.message(id, "42");
  assert.equal(r.stage, "menu");
  assert.match(r.reply, /Pix:.*125,00/);
  assert.match(r.reply, /crédito:.*133,00/);
  assert.equal(lookups, 0);
  assert.equal((await c.message(id, "Comprar este produto")).stage, "quantity");
  assert.equal(lookups, 0);
});
test("Pergunta de preço direta sem passar pelo cadastro", async () => {
  const c = createChat({ cfg, client });
  const r = await c.message(c.start().sessionId, "Quanto custa o GLP 13KG?");
  assert.match(r.reply, /125,00/);
  assert.match(r.reply, /133,00/);
});
test("Preço aparece ao selecionar produto no fluxo de compra", async () => {
  const c = createChat({ cfg, client });
  const id = c.start().sessionId;
  await c.message(id, "Comprar gás");
  const r = await c.message(id, "42");
  assert.equal(r.stage, "quantity");
  assert.match(r.reply, /125,00/);
  assert.match(r.reply, /Quantas/);
});
test("Catálogo não corta produtos depois da posição 25 e exclui indisponíveis", async () => {
  const products = Array.from({ length: 32 }, (_, i) => ({
    ...product,
    id: 100 + i,
    description: "Produto " + i,
  }));
  products.push({ ...product, id: 999, stock_quantity: 0 });
  const c = createChat({
    cfg,
    client: { ...client, products: async () => products },
  });
  const id = c.start().sessionId;
  const r = await c.message(id, "Ver produtos");
  assert.equal(r.options.length, 32);
  assert.equal(r.options.at(-1).value, "131");
});
test("Endereço detalhado (data ou objeto) é preferido à listagem", async () => {
  const c = createChat({
    cfg,
    client: {
      ...client,
      request: async (p) => {
        assert.equal(p, "/establishments/7");
        return {
          data: {
            id: 7,
            location: "Avenida Teste",
            number: "333",
            city: "Cidade Teste",
            complement: "Sala 310",
          },
        };
      },
    },
  });
  const r = await c.message(c.start().sessionId, "Endereço da revenda");
  assert.match(r.reply, /Avenida Teste.*Sala 310/);
});
test("Preços genéricos excluem registros de cliente e ambiguidades", async () => {
  const r = await genericPaymentPrices(client, 7, 42, cfg);
  assert.equal(r.find((x) => x.payment_type === "PIX").price, 125);
  const conflicting = {
    ...client,
    deals: async () => [...rows, { ...rows[0], suggested_value: 130 }],
  };
  assert.equal(
    (await genericPaymentPrices(conflicting, 7, 42, cfg)).some(
      (p) => p.payment_type === "PIX",
    ),
    false,
  );
});
