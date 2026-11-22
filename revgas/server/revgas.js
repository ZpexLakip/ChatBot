import { config } from "./config.js";

const BASE = "https://api.revgas.com/v1";
const allowed =
  /^\/(products|customers|establishments|payment-types|deals|sales)(\/\d+)?$/;
const errors = {
  400: "Requisição inválida.",
  401: "Chave RevGás inválida ou ausente.",
  402: "Acesso bloqueado pela assinatura.",
  403: "Chave sem permissão para esta operação.",
  404: "Registro não encontrado.",
  409: "Conflito ou duplicação: confira o ERP antes de tentar novamente.",
  422: "A RevGás rejeitou campos do pedido.",
  429: "Limite de requisições atingido. Tente novamente em instantes.",
  500: "Falha interna da RevGás.",
};

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const positiveId = (value) =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

// 1. Cliente HTTP: autenticação, fila (limite oficial de 1/s) e paginação.
export function makeClient({
  key = config.key,
  write = config.write,
  transport = fetch,
  interval = 1100,
} = {}) {
  let queue = Promise.resolve();
  let last = 0;

  async function request(path, { method = "GET", query = {}, body } = {}) {
    if (!allowed.test(path)) throw Error("Operação fora da lista permitida.");
    if (
      method !== "GET" &&
      !(method === "POST" && path === "/sales" && write)
    ) {
      throw Error("Gravação real bloqueada.");
    }
    if (!key) throw Error("Configure REVGAS_API_KEY no .env.");
    const url = new URL(BASE + path);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "")
        url.searchParams.set(name, String(value));
    }
    const task = async () => {
      const wait = interval - (Date.now() - last);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      last = Date.now();
      let response;
      try {
        response = await transport(url, {
          method,
          headers: {
            Authorization: key,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(20000),
          redirect: "error",
        });
      } catch {
        throw new ApiError(
          0,
          method === "POST"
            ? "Resultado da gravação incerto; confira o ERP antes de repetir."
            : "Não foi possível conectar à RevGás.",
        );
      }
      if (!response.ok)
        throw new ApiError(
          response.status,
          errors[response.status] || `RevGás HTTP ${response.status}.`,
        );
      if (method === "POST" && response.status !== 201) {
        throw new ApiError(
          response.status,
          "Resposta inesperada de gravação; confira o ERP.",
        );
      }
      try {
        return await response.json();
      } catch {
        throw new ApiError(response.status, "Resposta inválida da RevGás.");
      }
    };
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  async function list(path, query = {}, maxPages = 30) {
    const rows = [];
    for (let page = 1; page <= maxPages; page++) {
      const result = await request(path, {
        query: { ...query, page, page_size: 100 },
      });
      if (!Array.isArray(result.data) || !result.pagination)
        throw Error("Formato de paginação não reconhecido.");
      rows.push(...result.data);
      const p = result.pagination;
      if (
        p.has_next === false ||
        result.data.length === 0 ||
        (Number.isFinite(p.total_count) && rows.length >= p.total_count) ||
        (!("has_next" in p) &&
          !("total_count" in p) &&
          result.data.length < 100)
      )
        return rows;
    }
    throw Error("Consulta excede o limite de páginas; refine o filtro.");
  }

  // 2. Apenas as operações de negócio necessárias para a compra.
  return {
    request,
    list,
    products: (id) =>
      list("/products", { establishment_id: id, inactive: false }),
    establishments: () => list("/establishments"),
    payments: (id) =>
      list("/payment-types", { establishment_id: id, status: "ACTIVE" }),
    customers: (phone) => list("/customers", { phone }),
    deals: (filters) => list("/deals", filters),
    createSale: (body) => request("/sales", { method: "POST", body }),
  };
}

// 3. Validações e montagem do JSON exigido pelo POST /sales.
const money = (v) =>
  typeof v === "number" &&
  Number.isFinite(v) &&
  v > 0 &&
  Number.isSafeInteger(Math.round(v * 100)) &&
  Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

export function normalizePhone(value) {
  let phone = String(value || "").replace(/\D/g, "");
  if (phone.length > 11 && phone.startsWith("55")) phone = phone.slice(2);
  return /^\d{10,11}$/.test(phone) ? phone : null;
}
export const fmt = (value) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    value,
  );

export function resolvePrice(rows, field) {
  if (!field || !/^\w+(\.\w+)*$/.test(field)) {
    throw Error(
      "Preço não configurado: falta confirmar o campo oficial do acordo. Execute npm.cmd run diagnostico.",
    );
  }
  const values = rows.map((row) =>
    field
      .split(".")
      .reduce(
        (obj, key) => (obj && Object.hasOwn(obj, key) ? obj[key] : undefined),
        row,
      ),
  );
  if (
    !rows.length ||
    values.some((v) => !money(v)) ||
    new Set(values.map((v) => Math.round(v * 100))).size !== 1
  ) {
    throw Error(
      "A API não retornou um preço inequívoco para este pedido. Consulte a revenda.",
    );
  }
  return values[0];
}

export function makePayload(s, cfg = config) {
  if (
    !positiveId(s.customerId) ||
    !positiveId(s.establishmentId) ||
    !positiveId(s.product?.id)
  )
    throw Error("Identificadores reais ausentes.");
  if (
    !Number.isSafeInteger(s.quantity) ||
    s.quantity < 1 ||
    s.quantity > 100 ||
    s.quantity > s.product.stock_quantity
  )
    throw Error("Quantidade indisponível.");
  if (!money(s.price)) throw Error("Preço oficial ausente.");
  if (!["unit", "total"].includes(cfg.valueMode))
    throw Error(
      "Confirme se products.value é unitário ou total antes de preparar o POST.",
    );
  if (!["DISK", "SINO", "WHATSAPP"].includes(cfg.channel))
    throw Error(
      "Configure o canal aprovado pela RevGás. O schema não possui canal WEB.",
    );
  if (
    !["PIX", "MONEY", "CARTAO_DE_CREDITO", "CARTAO_DE_DEBITO"].includes(
      s.payment,
    )
  )
    throw Error("Forma de pagamento não suportada.");
  const address = {};
  for (const key of [
    "location",
    "number",
    "neighborhood",
    "city",
    "state_federation",
  ]) {
    if (typeof s[key] !== "string" || !s[key].trim() || s[key].length > 200)
      throw Error("Endereço incompleto: " + key);
    address[key] = s[key].trim();
  }
  for (const key of ["complement", "landmark"])
    if (s[key]) address[key] = String(s[key]).slice(0, 200);
  const totalCents = Math.round(s.price * 100) * s.quantity;
  if (!Number.isSafeInteger(totalCents))
    throw Error("Valor total fora do limite seguro.");
  const total = totalCents / 100;
  return {
    ...address,
    customer_id: Number(s.customerId),
    establishment_id: Number(s.establishmentId),
    products: [
      {
        product_id: Number(s.product.id),
        quantity: s.quantity,
        value: cfg.valueMode === "unit" ? s.price : total,
      },
    ],
    payments: [{ payment_type: s.payment, value: total }],
    channel: cfg.channel,
    origin: "INTEGRATION",
    option: "NORMAL",
    broadcast: "NONE",
  };
}

// 4. Reconsulta os dados antes de confirmar: o modelo nunca determina o preço.
export async function quote(client, s, cfg = config) {
  const products = await client.products(s.establishmentId);
  const product = products.find(
    (p) =>
      String(p.id) === String(s.product.id) &&
      String(p.establishment_id) === String(s.establishmentId),
  );
  if (
    !product ||
    !Number.isInteger(product.stock_quantity) ||
    product.stock_quantity < s.quantity
  )
    throw Error("Produto sem estoque suficiente na RevGás.");
  const payments = await client.payments(s.establishmentId);
  if (
    !payments.some((p) => p.payment_type === s.payment && p.status === "ACTIVE")
  )
    throw Error("Pagamento não ativo neste estabelecimento.");
  const filters =
    cfg.dealScope === "generic"
      ? { customer_isnull: true, tag_isnull: true }
      : { customer_id: s.customerId };
  const rows = await client.deals({
    establishment_id: s.establishmentId,
    product_id: product.id,
    payment_type: s.payment,
    ...filters,
  });
  const price =
    cfg.dealScope === "generic"
      ? resolvePrice(
          genericMatches(rows, product.id, s.payment),
          cfg.priceField,
        )
      : resolvePrice(rows, cfg.priceField);
  return { product, price };
}

// Cotação provisória: os acordos não comprovam que a forma de pagamento está ativa.
export async function quoteGeneric(client, s, cfg = config) {
  const products = await client.products(s.establishmentId);
  const product = products.find(
    (p) =>
      Number(p.id) === Number(s.product.id) &&
      Number(p.establishment_id) === Number(s.establishmentId) &&
      p.inactive !== true,
  );
  if (
    !product ||
    !Number.isSafeInteger(s.quantity) ||
    s.quantity < 1 ||
    !Number.isInteger(product.stock_quantity) ||
    product.stock_quantity < s.quantity
  )
    throw Error("Produto sem estoque suficiente na RevGás.");
  const rows = await client.deals({
    establishment_id: s.establishmentId,
    product_id: product.id,
    payment_type: s.payment,
    customer_isnull: true,
    tag_isnull: true,
  });
  const matching = genericMatches(rows, product.id, s.payment);
  return { product, price: resolvePrice(matching, cfg.priceField) };
}

// Não misturar acordos de outros produtos, clientes ou categorias.
export function genericMatches(rows, productId, payment) {
  return rows.filter(
    (r) =>
      Number(r.product_id) === Number(productId) &&
      r.payment_type === payment &&
      r.type === "PAYMENT_TYPE" &&
      r.customer_id == null &&
      r.tag_id == null,
  );
}
export async function genericPaymentPrices(
  client,
  establishmentId,
  productId,
  cfg = config,
) {
  const rows = await client.deals({
    establishment_id: establishmentId,
    product_id: productId,
    customer_isnull: true,
    tag_isnull: true,
  });
  return resolveGenericPaymentPrices(rows, productId, cfg.priceField);
}

export async function genericPriceTable(
  client,
  establishmentId,
  products,
  cfg = config,
) {
  if (products.length === 1) {
    const [product] = products;
    const prices = await genericPaymentPrices(client, establishmentId, product.id, cfg);
    return [{ product: product.description, prices }];
  }
  const rows = await client.deals({
    establishment_id: establishmentId,
    customer_isnull: true,
    tag_isnull: true,
  });
  return products.map((product) => ({
    product: product.description,
    prices: resolveGenericPaymentPrices(rows, product.id, cfg.priceField),
  }));
}

function resolveGenericPaymentPrices(rows, productId, priceField) {
  return ["PIX", "MONEY", "CARTAO_DE_CREDITO", "CARTAO_DE_DEBITO"].flatMap(
    (code) => {
      try {
        return [
          {
            payment_type: code,
            price: resolvePrice(
              genericMatches(rows, productId, code),
              priceField,
            ),
          },
        ];
      } catch {
        return [];
      }
    },
  );
}
