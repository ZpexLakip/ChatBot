import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { interpret } from "./ia.js";
import {
  answerQuestion,
  answerSimple,
  choosePricePayment,
  isTechnicalQuestion,
} from "./rag.js";
import {
  normalizePhone,
  fmt,
  quote,
  quoteGeneric,
  genericPaymentPrices,
  genericPriceTable,
  makePayload,
  positiveId,
} from "./revgas.js";

const norm = (x) =>
  String(x ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
const clean = (x) =>
  norm(x)
    .replace(/[!?.,]+$/g, "")
    .trim();
const greeting = (x) =>
  /^(oi+|ola+|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|beleza|salve)([ ,]+(tudo bem|tudo bom|beleza))?$/.test(
    clean(x),
  );
const questionLike = (x) =>
  /\?/.test(x) ||
  /^(como|qual|quais|quanto|quantos|quando|onde|por que|porque|o que|quem|tem|voces|pode|posso|aceita|entrega|me explica|quero saber|gostaria de saber|nao sei|nao entendi|e mesmo)\b/.test(
    norm(x),
  );
// Perguntas sobre a loja física nunca são tratadas como perguntas sobre servidores.
const physicalQuestion = (t) =>
  /\b(sede|loja fisica|local fisico|local real|endereco fisico|ponto de venda)\b/.test(
    norm(t),
  ) ||
  (!isTechnicalQuestion(t) &&
    /\b(onde fica|onde e|qual (?:e )?o endereco|qual endereco|como (?:faco para |faco pra )?(?:ir|chegar)|como chegar|localizacao|endereco da (?:loja|revenda|empresa|revgas)|ir ate|chegar ate|fica em que)\b/.test(
      norm(t),
    ));
const physicalFollowup = (t) =>
  /^(?:digo |quero saber |to falando |estou falando )?(?:o |do |a |da )?(?:local|endereco|lugar)(?: real| fisico| da loja| da revenda)?[.!?]*$/.test(
    clean(t),
  );
const consumerLocation = (row) => {
  // Somente campos explicitamente identificados como endereço físico; nada de URL ou coordenadas inventadas.
  const a = row.address && typeof row.address === "object" ? row.address : row;
  const str = (v) =>
    typeof v === "string" && v.trim() && !/https?:|www\.|@/i.test(v)
      ? v.trim()
      : "";
  const street = str(a.location) || str(a.street) || str(a.logradouro);
  const city = str(a.city) || str(a.city?.description) || str(a.cidade);
  const uf =
    str(a.state_federation) ||
    str(a.state_federation?.acronym) ||
    str(a.state) ||
    str(a.uf);
  const number =
    str(a.number) ||
    (Number.isSafeInteger(a.number) && a.number > 0 ? String(a.number) : "");
  const neighborhood =
    str(a.neighborhood) || str(a.neighborhood?.description) || str(a.bairro);
  const complement = str(a.complement);
  return street && city
    ? [street, number, neighborhood, city, uf, complement]
        .filter(Boolean)
        .join(", ")
    : null;
};
const buying = (x) =>
  /\b(quero|comprar|compre|pedir|pedido|gostaria|preciso|botijao|gas|glp|p13|p20|p45)\b/.test(
    norm(x),
  );
const gasFilter = (text) =>
  /\b(gas|glp|botij(?:ao|oes))\b/.test(text) &&
  (/\b(so|somente|apenas|exclusivamente)\b/.test(text) ||
    /\b(?:produtos|catalogo|lista) (?:de|do) (?:gas|glp)\b/.test(text));
const browsingRequest = (text) =>
  /\b(ver|mostrar|mostra|mostre|listar|lista|liste|olhada|conferir|consultar|quais)\b/.test(text);
const fullCatalogRequest = (text) =>
  browsingRequest(text) &&
  /\b(todos os produtos|catalogo completo|lista completa (?:de|dos) produtos)\b/.test(text);
const priceRequest = (text) =>
  /\b(precos?|quanto cust(?:a|am)|quanto (?:e|ta|sai|fica)|qual (?:e )?o valor|valor(?:es)? (?:do|da|dos|das))\b/.test(text);
const priceTableRequest = (text) =>
  /\b(tabela de precos|precos (?:de todos os|dos) produtos|todos os precos|quais (?:sao )?os precos|quanto custam os produtos)\b/.test(text);
const currentPriceRequest = (text) =>
  /^(?:quanto custa|quanto e|quanto ta|quanto sai|quanto fica|qual (?:e )?o (?:preco|valor))(?: (?:no|na|em|com) .+)?$/.test(text);
const gasSize = /\b(?:p\s*(\d{1,2})|(\d{1,2})\s*kg)\b/g;
const gasSizes = (text) => [...text.matchAll(gasSize)].map((m) => m[1] || m[2]);
const gasProduct = (text) =>
  /\b(glp|gas|botij(?:ao|oes)|p\s*\d{1,2})\b/.test(text) &&
  !/\b(mangueiras?|regulador(?:es)?|valvulas?|suportes?|lacres?|kits?|adaptador(?:es)?|vasilhames?|vazios?)\b/.test(text);
const productText = (text) => norm(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function mentionedProducts(products, text) {
  const query = ` ${productText(text)} `;
  const mentions = [];
  for (const product of products) {
    const name = ` ${productText(product.description)} `;
    for (let start = query.indexOf(name); start !== -1; start = query.indexOf(name, start + 1))
      mentions.push({ product, start, end: start + name.length });
  }
  // Uma menção curta só conta separadamente quando aparece fora do nome completo.
  const exact = mentions.filter((m) => !mentions.some((other) =>
    other.start <= m.start && other.end >= m.end &&
    (other.start < m.start || other.end > m.end),
  )).map((m) => m.product);
  const exactSizes = new Set(exact.flatMap((p) => gasSizes(productText(p.description))));
  const sizes = new Set(gasSizes(query).filter((size) => !exactSizes.has(size)));
  const aliases = products.filter((p) => {
    const description = productText(p.description);
    return gasProduct(description) && gasSizes(description).some((size) => sizes.has(size));
  });
  return [...new Set([...exact, ...aliases])];
}
const nameFrom = (x) => {
  const v = x.trim().replace(/^(meu nome (é|e)|me chamo|eu sou|sou)\s+/iu, "");
  return v.length <= 120 &&
    /^[\p{L}][\p{L}\p{M} .’'\-]+$/u.test(v) &&
    !greeting(v) &&
    !questionLike(v) &&
    !buying(v) &&
    !/^(sim|nao|ok|obrigad[oa]|certo|ajuda|pix|dinheiro)\b/.test(norm(v))
    ? v
    : null;
};
const payments = {
  PIX: "Pix",
  MONEY: "Dinheiro",
  CARTAO_DE_CREDITO: "Cartão de crédito",
  CARTAO_DE_DEBITO: "Cartão de débito",
};
const paymentMap = Object.fromEntries(
  Object.entries(payments).flatMap(([k, v]) => [
    [norm(k), k],
    [norm(v), k],
  ]),
);
paymentMap.credito = "CARTAO_DE_CREDITO";
paymentMap.debito = "CARTAO_DE_DEBITO";
const states = Object.fromEntries(
  "AC:Acre|AL:Alagoas|AP:Amapá|AM:Amazonas|BA:Bahia|CE:Ceará|DF:Distrito Federal|ES:Espírito Santo|GO:Goiás|MA:Maranhão|MT:Mato Grosso|MS:Mato Grosso do Sul|MG:Minas Gerais|PA:Pará|PB:Paraíba|PR:Paraná|PE:Pernambuco|PI:Piauí|RJ:Rio de Janeiro|RN:Rio Grande do Norte|RS:Rio Grande do Sul|RO:Rondônia|RR:Roraima|SC:Santa Catarina|SP:São Paulo|SE:Sergipe|TO:Tocantins"
    .split("|")
    .map((x) => x.split(":")),
);
const prompts = {
  edit: ["Qual detalhe deseja corrigir?", "Escolha um detalhe."],
  menu: ["Como posso ajudar?", "Escreva uma dúvida ou escolha uma opção."],
  establishment: ["Qual revenda deseja?", "Selecione uma opção."],
  product: ["Qual produto você quer?", "Ex.: P13 ou nome do produto"],
  quantity: ["Quantas unidades?", "Ex.: 2"],
  name: ["Qual é seu nome completo? Ex.: Maria Silva.", "Ex.: Maria Silva"],
  phone: [
    "Qual é seu telefone com DDD? Ex.: (11) 99999-0000.",
    "Ex.: (11) 99999-0000",
  ],
  location: [
    "Qual é a rua ou avenida? Ex.: Rua das Flores.",
    "Ex.: Rua das Flores",
  ],
  number: ["Qual é o número da casa? Ex.: 123 ou S/N.", "Ex.: 123"],
  neighborhood: ["Qual é o bairro? Ex.: Centro.", "Ex.: Centro"],
  city: ["Qual é a cidade? Ex.: Teresina.", "Ex.: Teresina"],
  state_federation: ["Qual é o estado? Ex.: PI ou Piauí.", "Ex.: PI"],
  complement: [
    "Tem algum complemento para a entrega? Ex.: Apto 302, bloco B. Você também pode pular.",
    "Ex.: Apto 302, bloco B",
  ],
  payment: ["Como deseja pagar?", "Ex.: Pix"],
  confirm: ["Confira e confirme o pedido.", "Selecione a confirmação."],
  blocked: [
    "Não foi possível finalizar.",
    "Você pode perguntar ou tentar novamente.",
  ],
};
const personal = new Set([
  "name",
  "phone",
  "location",
  "number",
  "neighborhood",
  "city",
  "state_federation",
  "complement",
]);
const addressFields = [
  "location",
  "number",
  "neighborhood",
  "city",
  "state_federation",
];
const editableFields = {
  product: "Produto", quantity: "Quantidade", name: "Nome", phone: "Telefone",
  location: "Rua", number: "Número", neighborhood: "Bairro", city: "Cidade",
  state_federation: "Estado", complement: "Complemento", payment: "Pagamento",
};
const choice = (label, value = label) => ({ label, value });
const menuChoices = [
  choice("Comprar gás", "Comprar gás"),
  choice("Ver produtos", "Ver produtos"),
  choice("Consultar preços", "Consultar preços"),
  choice("Endereço da revenda", "Endereço da revenda"),
  choice("Tirar uma dúvida", "Tirar uma dúvida"),
];
// Não encaminhar dados de cadastro nem mensagens com identificadores/endereço reconhecíveis ao provedor.
function safeQuestion(t, s) {
  if (s.name && norm(t).includes(norm(s.name)) && norm(s.name).length > 2)
    return false;
  if (
    /\d[\d .()+-]{7,}\d|@|\b(cpf|cnpj|meu nome|me chamo|meu telefone|meu endereco|minha rua|moro|rua|avenida|travessa|cep|senha|token)\b/i.test(
      norm(t),
    )
  )
    return false;
  // Durante a coleta pessoal, só dúvidas gerais claramente reconhecíveis são encaminhadas.
  return (
    !personal.has(s.stage) ||
    (questionLike(t) &&
      /\b(gas|botijao|produto|preco|estoque|pix|pagamento|pedido|entrega|glp|p13|p20|p45|api|revgas|ddd|telefone)\b/.test(
        norm(t),
      ))
  );
}
function matchProduct(rows, text) {
  const n = norm(text);
  let m = rows.filter((p) => String(p.id) === n || norm(p.description) === n);
  if (!m.length && n.length >= 2)
    m = rows.filter((p) => norm(p.description).includes(n));
  return m.length === 1 ? m[0] : null;
}
function quantityFrom(t) {
  const n = clean(t);
  const words = {
    um: 1,
    uma: 1,
    dois: 2,
    duas: 2,
    tres: 3,
    quatro: 4,
    cinco: 5,
  };
  if (words[n]) return words[n];
  return /^\d{1,3}$/.test(n) ? Number(n) : null;
}

export function createChat({
  client,
  cfg = config,
  extract = interpret,
  pricePayment = choosePricePayment,
  question = (t, c, e, p, ctx) =>
    cfg.advancedRag && isTechnicalQuestion(t)
      ? answerQuestion(t, c, e)
      : answerSimple(t, c, e, p, ctx),
} = {}) {
  const sessions = new Map(),
    handoffs = [],
    attempts = new Map();
  function reply(s, text, options) {
    return {
      sessionId: s.id,
      reply: text,
      done: !!s.done,
      stage: s.stage,
      placeholder: prompts[s.stage]?.[1] || "Digite sua mensagem...",
      options: options ?? s.options ?? [],
    };
  }
  function step(s, stage, text, options = []) {
    s.stage = stage;
    s.options = options;
    return reply(s, text || prompts[stage][0]);
  }
  function handoff(s, reason) {
    const id = randomUUID();
    handoffs.push({
      id,
      createdAt: new Date().toISOString(),
      reason,
      summary: {
        name: s.name,
        product: s.product?.description,
        quantity: s.quantity,
      },
    });
    return step(
      s,
      "blocked",
      "Não consegui concluir o pedido. Solicitação anotada para revisão local. Protocolo: " +
        id.slice(0, 8) +
        ". Nenhuma venda enviada.",
      [choice("Tentar novamente", "Tentar novamente")],
    );
  }
  function start() {
    const now = Date.now();
    for (const [id, s] of sessions)
      if (now - s.updated > 3600000 && !s.busy) sessions.delete(id);
    if (sessions.size >= 200) throw Error("Muitas conversas abertas.");
    const s = {
      id: randomUUID(),
      stage: "menu",
      updated: now,
      options: menuChoices,
    };
    sessions.set(s.id, s);
    return reply(s, "Olá! Sou o assistente RevGás. Como posso ajudar?");
  }
  async function availableProducts(establishmentId) {
    return (await client.products(establishmentId)).filter(
      (p) =>
        positiveId(p.id) &&
        Number(p.establishment_id) === establishmentId &&
        typeof p.description === "string" &&
        p.description.trim() &&
        p.inactive !== true &&
        Number.isInteger(p.stock_quantity) &&
        p.stock_quantity > 0,
    );
  }
  async function browsingEstablishment(s) {
    if (s.establishmentId || cfg.establishment)
      return s.establishmentId || cfg.establishment;
    const rows = (await client.establishments()).filter((e) => positiveId(e.id));
    return rows.length === 1 ? Number(rows[0].id) : null;
  }
  async function filteredCatalog(s) {
    const establishment = await browsingEstablishment(s);
    if (!establishment)
      return reply(s, "Escolha uma revenda em Ver produtos para consultar o catálogo dela.");
    const products = (await availableProducts(establishment)).filter((p) =>
      gasProduct(productText(p.description)),
    );
    return reply(
      s,
      products.length
        ? `Produtos de gás disponíveis:\n${products.map((p) => `• ${p.description}`).join("\n")}`
        : "Não encontrei produtos de gás disponíveis nesta revenda.",
    );
  }
  async function catalog(s, mode = "buy") {
    s.catalogMode = mode;
    if (!s.establishmentId) {
      const list = await client.establishments();
      s.establishments = list.filter(
        (e) =>
          positiveId(e.id) &&
          (!cfg.establishment || Number(e.id) === cfg.establishment),
      );
      if (!s.establishments.length) throw Error("Nenhuma revenda disponível.");
      if (s.establishments.length === 1)
        s.establishmentId = Number(s.establishments[0].id);
      else
        return step(
          s,
          "establishment",
          null,
          s.establishments
            .slice(0, 30)
            .map((e) =>
              choice(
                String(e.description || e.name || `Revenda ${e.id}`),
                String(e.id),
              ),
            ),
        );
    }
    if (!s.catalog) s.catalog = await availableProducts(s.establishmentId);
    if (!s.catalog.length)
      throw Error("Nenhum produto disponível no estoque consultado.");
    s.catalogMode = mode;
    return step(
      s,
      "product",
      mode === "price"
        ? "Qual produto você quer consultar? Escolha para ver os preços sugeridos por pagamento."
        : "Escolha um produto disponível ou digite o nome.",
      s.catalog.map((p) => choice(String(p.description), String(p.id))),
    );
  }
  const priceText = (rows) =>
    rows.map((p) => `${payments[p.payment_type]}: ${fmt(p.price)}`).join("\n");
  async function getPrices(s, product) {
    return genericPaymentPrices(
      client,
      s.establishmentId || cfg.establishment,
      product.id,
      cfg,
    );
  }
  async function showPrice(s, product, keepStage = false) {
    const rows = await getPrices(s, product);
    const msg = rows.length
      ? `${product.description} — preços sugeridos por unidade:\n${priceText(rows)}\n\nValores dos acordos genéricos da RevGás. A disponibilidade do pagamento e eventuais condições por cliente precisam ser confirmadas.`
      : `Não encontrei preços sugeridos inequívocos para ${product.description}.`;
    if (keepStage) return reply(s, msg);
    s.quotedProduct = product;
    return step(s, "menu", msg, [
      choice("Comprar este produto", "Comprar este produto"),
      ...menuChoices,
    ]);
  }
  async function selectProduct(s, p) {
    if (s.catalogMode === "price") return showPrice(s, p);
    s.product = p;
    const r = await advance(s);
    if (cfg.dealScope === "generic" && r.stage === "quantity") {
      try {
        const rows = await getPrices(s, p);
        if (rows.length)
          r.reply = `${p.description}\nPreços sugeridos por unidade:\n${priceText(rows)}\nPagamento sujeito a confirmação.\n\n${r.reply}`;
      } catch {
        /* A cotação final sempre reconsulta a API. */
      }
    }
    return r;
  }
  async function priceQuestion(s, t, n) {
    const establishment = await browsingEstablishment(s);
    if (!establishment)
      return reply(s, "Escolha uma revenda em Consultar preços para consultar os valores dela.");
    const products = await availableProducts(establishment);
    let selected = mentionedProducts(products, n);
    if (!selected.length) {
      if (gasFilter(n)) {
        selected = products.filter((p) => gasProduct(productText(p.description)));
      } else if (priceTableRequest(n)) {
        selected = products;
      } else if (currentPriceRequest(n) || !priceRequest(n)) {
        if (s.product && cfg.dealScope !== "generic")
          return reply(
            s,
            s.price
              ? `O preço consultado para ${s.product.description} é ${fmt(s.price)} por unidade.`
              : "O preço depende do acordo comercial e da forma de pagamento da revenda. Ainda não tenho um valor oficial confirmado.",
          );
        const ids = currentPriceRequest(n) && s.product
          ? [s.product.id]
          : s.lastPriceProductIds ?? [];
        selected = products.filter((p) => ids.includes(p.id));
      }
    }
    if (!selected.length)
      return reply(s, "De qual produto você quer saber o preço? Informe o nome ou use Consultar preços.");

    const table = await genericPriceTable(client, establishment, selected, cfg);
    s.lastPriceProductIds = selected.map((p) => p.id);
    let payment = null;
    if (cfg.ai && safeQuestion(t, s)) {
      try {
        payment = await pricePayment(t, table);
      } catch {
        // A tabela da API continua disponível quando o Gemini falha.
      }
    }
    const sections = table.map(({ product, prices }) => {
      const visible = payment ? prices.filter((p) => p.payment_type === payment) : prices;
      return `${product}\n${visible.length ? priceText(visible) : "Sem preço sugerido confirmado para esta consulta."}`;
    });
    const text = `Preços sugeridos por unidade na RevGás:\n\n${sections.join("\n\n")}\n\nAs formas de pagamento precisam ser confirmadas.`;
    if (s.stage === "menu" && selected.length === 1 && !s.product) {
      s.quotedProduct = selected[0];
      // Uma consulta fora do catálogo também pode identificar a única revenda disponível.
      s.establishmentId = establishment;
      return step(s, "menu", text, [choice("Comprar este produto"), ...menuChoices]);
    }
    return reply(s, text);
  }
  async function advance(s) {
    if (!s.product) return catalog(s);
    if (
      !Number.isSafeInteger(s.quantity) ||
      s.quantity < 1 ||
      s.quantity > 100 ||
      s.quantity > s.product.stock_quantity
    )
      return step(
        s,
        "quantity",
        `Quantas unidades de ${s.product.description}?`,
        [1, 2, 3]
          .filter((n) => n <= s.product.stock_quantity)
          .map((n) => choice(String(n))),
      );
    if (!s.name) return step(s, "name");
    if (!s.phone) return step(s, "phone");
    if (!s.customerId && !s.customerBlocked) {
      try {
        const rows = await client.customers(s.phone);
        const matches = rows.filter(
          (r) => positiveId(r.id) && norm(r.name) === norm(s.name),
        );
        if (matches.length === 1) s.customerId = Number(matches[0].id);
        else s.customerBlocked = "Cadastro não localizado ou não confirmado.";
      } catch (e) {
        if (e.status === 403 || /sem permissao/.test(norm(e.message)))
          s.customerBlocked =
            "A RevGás ainda não autorizou a consulta de clientes.";
        else {
          s.phone = null;
          throw e;
        }
      }
    }
    for (const f of addressFields)
      if (!s[f])
        return step(
          s,
          f,
          (s.customerBlocked && f === "location"
            ? s.customerBlocked +
              " Podemos preparar os dados, mas não registrar a venda.\n"
            : "") + prompts[f][0],
        );
    if (s.complement === undefined)
      return step(s, "complement", null, [choice("Pular complemento")]);
    if (!s.payment) {
      try {
        s.payments = (await client.payments(s.establishmentId)).filter(
          (p) => p.status === "ACTIVE" && payments[p.payment_type],
        );
        s.paymentUnverified = false;
      } catch (e) {
        if (!(e.status === 403 || /sem permissao/.test(norm(e.message))))
          throw e;
        if (cfg.dealScope !== "generic")
          return step(
            s,
            "blocked",
            `Pedido em preparação: ${s.quantity} × ${s.product.description}.\nA RevGás não autorizou a consulta das formas de pagamento.${s.customerBlocked ? " " + s.customerBlocked : ""} Nenhuma venda foi enviada.`,
            [choice("Tentar novamente")],
          );
        s.paymentUnverified = true;
        s.payments = await getPrices(s, s.product);
      }
      if (!s.payments.length)
        return step(
          s,
          "blocked",
          "Não há forma de pagamento ativa ou acordo genérico com preço inequívoco disponível. Nenhuma venda enviada.",
          [choice("Tentar novamente")],
        );
      return step(
        s,
        "payment",
        s.paymentUnverified
          ? "Como deseja pagar? Estes são os preços sugeridos por unidade nos acordos da RevGás. A disponibilidade dos pagamentos ainda precisa ser confirmada."
          : null,
        s.payments.map((p) =>
          choice(
            payments[p.payment_type] +
              (s.paymentUnverified ? " — " + fmt(p.price) : ""),
            p.payment_type,
          ),
        ),
      );
    }
    if (!s.customerId && cfg.dealScope !== "generic")
      return step(
        s,
        "blocked",
        `${s.customerBlocked || "Cadastro não confirmado."} Não posso registrar a venda sem um cliente real identificado.`,
        [choice("Tentar novamente")],
      );
    s.preview = !!(s.paymentUnverified || !s.customerId);
    try {
      const q = s.preview
        ? await quoteGeneric(client, s, cfg)
        : await quote(client, s, cfg);
      s.product = q.product;
      s.price = q.price;
      s.payload = s.preview ? null : makePayload(s, cfg);
    } catch (e) {
      return step(
        s,
        "blocked",
        "Não foi possível validar o pedido: " +
          e.message +
          " Nenhuma venda enviada.",
        [choice("Tentar novamente")],
      );
    }
    const total = (Math.round(s.price * 100) * s.quantity) / 100;
    const address = `${s.location}, ${s.number}, ${s.neighborhood}, ${s.city} – ${s.state_federation}`;
    const deliveryAddress = s.complement
      ? `${address}\nComplemento: ${s.complement}`
      : address;
    const delivery = `${deliveryAddress}\nCliente: ${s.name}\nTelefone: ${s.phone}`;
    if (s.preview)
      return step(
        s,
        "confirm",
        `Confira sua cotação provisória:\n${s.quantity} × ${s.product.description}\nPreço sugerido unitário: ${fmt(s.price)}\nTotal estimado: ${fmt(total)}\nEntrega: ${delivery}\nPagamento pretendido: ${payments[s.payment]}\n${s.customerBlocked ? s.customerBlocked + " " : ""}${s.paymentUnverified ? "A forma de pagamento ainda precisa ser validada. " : ""}Nenhuma venda será registrada.`,
        [choice("Confirmar cotação", "CONFIRMAR COTAÇÃO"), choice("Editar pedido"), choice("Cancelar")],
      );
    return step(
      s,
      "confirm",
      `Confira seu pedido:\n${s.quantity} × ${s.product.description}\nPreço unitário: ${fmt(s.price)}\nTotal: ${fmt(s.payload.payments[0].value)}\nEntrega: ${delivery}\nPagamento: ${payments[s.payment]}\n${cfg.write ? "Confirme para registrar a venda." : "Modo consulta: confirmar apenas valida o pedido."}`,
      [
        choice(
          cfg.write ? "Confirmar venda" : "Confirmar pedido",
          cfg.write ? "CONFIRMAR VENDA" : "CONFIRMAR PEDIDO",
        ),
        choice("Editar pedido"),
        choice("Cancelar"),
      ],
    );
  }
  const confirmationCode = (s) =>
    s.preview
      ? "CONFIRMAR COTAÇÃO"
      : cfg.write
        ? "CONFIRMAR VENDA"
        : "CONFIRMAR PEDIDO";
  async function confirm(s, t) {
    const expected = confirmationCode(s);
    if (t !== expected)
      return reply(s, "Use o botão de confirmação para continuar.");
    if (s.preview) {
      const q = await quoteGeneric(client, s, cfg);
      const changed = q.price !== s.price;
      s.product = q.product;
      s.price = q.price;
      const total = (Math.round(s.price * 100) * s.quantity) / 100;
      if (changed)
        return reply(
          s,
          "Preço sugerido atualizado pela RevGás. Novo total estimado: " +
            fmt(total) +
            ". Confirme novamente.",
        );
      s.done = true;
      s.options = [];
      return reply(
        s,
        "Cotação concluída com os preços sugeridos consultados na RevGás. Total estimado: " +
          fmt(total) +
          ". Cadastro ou pagamento ainda pendente de validação. Nenhuma venda foi registrada, nenhum pagamento foi recebido e nenhuma entrega foi solicitada.",
      );
    }
    if (
      cfg.write &&
      (!cfg.establishment || cfg.establishment !== s.establishmentId)
    )
      return reply(s, "Gravação exige estabelecimento autorizado no .env.");
    const q = await quote(client, s, cfg);
    const changed = q.price !== s.price;
    s.product = q.product;
    s.price = q.price;
    s.payload = makePayload(s, cfg);
    if (changed)
      return reply(
        s,
        "Preço atualizado pela RevGás. Novo total: " +
          fmt(s.payload.payments[0].value) +
          ". Confirme novamente.",
      );
    if (!cfg.write) {
      s.done = true;
      s.options = [];
      return reply(
        s,
        `Pedido validado com dados reais. NÃO foi registrado na RevGás. Total: ${fmt(s.payload.payments[0].value)}.`,
      );
    }
    const fingerprint = JSON.stringify(s.payload);
    for (const [k, v] of attempts)
      if (Date.now() - v > 3600000) attempts.delete(k);
    if (attempts.has(fingerprint)) {
      s.done = true;
      s.options = [];
      return reply(
        s,
        "Já houve uma tentativa deste pedido. Confira o ERP antes de repetir.",
      );
    }
    attempts.set(fingerprint, Date.now());
    s.done = true;
    s.options = [];
    try {
      const raw = await client.createSale(s.payload);
      const sale = raw?.data || raw;
      if (
        !positiveId(sale.id) ||
        !["OPEN", "ACTIVE", "WARNING", "CONFIRM", "CHECK", "CANCEL"].includes(
          sale.status,
        )
      )
        throw Error("Retorno não reconhecido.");
      return reply(
        s,
        sale.status === "CANCEL"
          ? `A RevGás retornou uma venda cancelada. ID: ${sale.id}. Não há pedido ativo.`
          : `Venda registrada pela RevGás. ID: ${sale.id}\nStatus: ${sale.status}.`,
      );
    } catch (e) {
      return reply(
        s,
        "Resultado da gravação não confirmado. Confira o ERP antes de repetir. " +
          e.message,
      );
    }
  }
  async function physicalAddress(s, t) {
    s.lastTopic = "physical";
    if (/\bsede\b/.test(norm(t)))
      return reply(
        s,
        "Não tenho o endereço oficial da sede da RevGás confirmado. Posso ajudar a localizar a revenda que atende seu pedido.",
      );
    try {
      const rows = (await client.establishments()).filter(
        (e) =>
          positiveId(e.id) &&
          (!(s.establishmentId || cfg.establishment) ||
            Number(e.id) === (s.establishmentId || cfg.establishment)),
      );
      if (rows.length !== 1)
        return reply(
          s,
          rows.length > 1
            ? "Há mais de uma revenda disponível. Escolha a revenda em Comprar gás para eu identificar a loja correta."
            : "Não consegui identificar uma revenda. Posso ajudar com um pedido por aqui.",
        );
      let row = rows[0],
        address = consumerLocation(row);
      if (typeof client.request === "function") {
        try {
          const raw = await client.request("/establishments/" + Number(row.id));
          const detail = raw?.data || raw;
          if (Number(detail?.id) === Number(row.id))
            address = consumerLocation(detail) || address;
        } catch {}
      }
      if (address)
        return reply(
          s,
          "O endereço da revenda cadastrada para o atendimento é " +
            address +
            ". Não tenho confirmação de horário ou atendimento presencial.",
        );
      return reply(
        s,
        "Entendi, você quer ir até a loja física! A RevGás não disponibilizou um endereço completo da revenda nesta consulta. Prefiro não indicar um local errado. Posso ajudar com a compra por aqui.",
      );
    } catch {
      return reply(
        s,
        "Você quer o endereço da loja física. Não consegui consultá-lo agora. Posso ajudar com a compra por aqui ou encaminhar sua dúvida para revisão.",
      );
    }
  }
  async function ask(s, t) {
    if (!safeQuestion(t, s))
      return reply(
        s,
        "Para proteger seus dados, não envio essa mensagem à IA. " +
          (prompts[s.stage]?.[0] || "Faça uma dúvida geral sobre gás."),
      );
    if (!cfg.ai)
      return reply(
        s,
        "Posso ajudar com as opções do pedido. A IA de dúvidas ainda não está configurada no servidor. " +
          (personal.has(s.stage) ? prompts[s.stage][0] : ""),
      );
    try {
      const previousQuestion = s.lastSafeQuestion || null;
      const r = await question(
        t,
        client,
        s.establishmentId || cfg.establishment,
        s.product?.description,
        { previousQuestion },
      );
      s.lastSafeQuestion = t;
      s.lastTopic = "question";
      return reply(
        s,
        (r.text || "Não encontrei essa informação.") +
          (personal.has(s.stage) ? "\n\n" + prompts[s.stage][0] : ""),
      );
    } catch (e) {
      return reply(
        s,
        "Não consegui consultar a IA agora. " +
          e.message +
          " Você pode continuar pelas opções.",
      );
    }
  }
  async function message(id, text, source = "text") {
    const s = sessions.get(id);
    if (!s || Date.now() - s.updated > 3600000)
      throw Error("Conversa expirada; inicie outra.");
    if (s.done) return reply(s, "Conversa encerrada. Inicie outra.");
    if (s.busy) throw Error("Aguarde a resposta anterior.");
    s.busy = true;
    s.updated = Date.now();
    try {
      const t = text.trim(),
        n = clean(t),
        stage = s.stage;
      if (["cancelar", "cancelar pedido"].includes(n)) {
        s.done = true;
        s.options = [];
        return reply(s, "Pedido cancelado. Nenhuma venda enviada.");
      }
      if (
        ["atendente", "falar com atendente", "falar com um atendente"].includes(
          n,
        )
      )
        return handoff(s, "Pedido de atendimento humano");
      if (greeting(t)) return reply(s, "Olá! " + prompts[stage][0]);
      if (stage === "confirm" && n === "editar pedido")
        return step(s, "edit", null, [
          ...Object.values(editableFields).map((label) => choice(label)),
          choice("Voltar ao resumo"),
        ]);
      if (stage === "edit") {
        if (n === "voltar ao resumo") return await advance(s);
        const field = Object.keys(editableFields).find((key) => norm(editableFields[key]) === n);
        if (!field) return reply(s, prompts.edit[0]);
        const draft = { ...s, [field]: undefined, price: undefined, payload: null };
        if (field === "name" || field === "phone") {
          draft.customerId = null;
          draft.customerBlocked = null;
        }
        if (field === "product") draft.catalog = null;
        const response = await advance(draft);
        Object.assign(s, draft);
        return response;
      }
      if (n === "tirar uma duvida")
        return reply(s, "Claro! Qual é sua dúvida?");
      if (
        n === "endereco da revenda" ||
        physicalQuestion(t) ||
        (s.lastTopic === "physical" && physicalFollowup(t))
      )
        return await physicalAddress(s, t);
      if (n === "tentar novamente") {
        if (stage !== "blocked") return reply(s, prompts[stage][0]);
        s.customerBlocked = null;
        s.payment = null;
        s.paymentUnverified = false;
        s.preview = false;
        return await advance(s);
      }
      if (n === "comprar este produto" && s.quotedProduct && !s.product) {
        s.catalogMode = "buy";
        return await selectProduct(s, s.quotedProduct);
      }
      if (n === "consultar precos")
        return s.product
          ? await priceQuestion(s, t, "quanto custa")
          : await catalog(s, "price");
      if (source !== "option" && !isTechnicalQuestion(t)) {
        const priceFollowup =
          s.lastPriceProductIds &&
          /^(?:e )?(?:no|na|em|com) (?:pix|dinheiro|cartao|credito|debito)\b/.test(n);
        if (
          priceFollowup ||
          (priceRequest(n) && (!personal.has(stage) || questionLike(t) || browsingRequest(n)))
        )
          return await priceQuestion(s, t, n);
        if (browsingRequest(n) && gasFilter(n)) return await filteredCatalog(s);
      }
      if (
        [
          "comprar gas",
          "ver produtos",
          "catalogo",
          "mostrar produtos",
        ].includes(n) ||
        (source !== "option" &&
          ["menu", "product", "establishment"].includes(stage) &&
          fullCatalogRequest(n))
      ) {
        if (s.product)
          return reply(
            s,
            "Já há um produto selecionado. Para escolher outro, inicie nova conversa.",
          );
        return await catalog(s);
      }
      // Escolhas válidas primeiro: não exigem uma chamada ao Gemini.
      if (stage === "confirm" && t === confirmationCode(s))
        return await confirm(s, t);
      if (stage === "establishment") {
        const e = s.establishments.find(
          (e) =>
            String(e.id) === t || norm(e.description || e.name) === norm(t),
        );
        if (e) {
          s.establishmentId = Number(e.id);
          return await catalog(s, s.catalogMode || "buy");
        }
      }
      if (stage === "product") {
        const p = matchProduct(s.catalog, t);
        if (p && !questionLike(t)) return await selectProduct(s, p);
      }
      if (stage === "quantity") {
        const q = quantityFrom(t);
        if (q !== null) {
          if (q < 1 || q > 100 || q > s.product.stock_quantity)
            return reply(
              s,
              `Escolha uma quantidade entre 1 e ${Math.min(100, s.product.stock_quantity)}.`,
            );
          s.quantity = q;
          return await advance(s);
        }
      }
      if (stage === "payment") {
        const p = paymentMap[norm(t)];
        if (p && s.payments.some((x) => x.payment_type === p)) {
          s.payment = p;
          return await advance(s);
        }
      }
      // Perguntas não são confundidas com dados da etapa atual.
      if (questionLike(t)) {
        if (/^(nao sei|nao entendi|e mesmo)$/.test(n) && personal.has(stage))
          return reply(
            s,
            stage === "phone"
              ? "Sem problema! O telefone com DDD ajuda a localizar seu cadastro. Confira o número no celular. Ex.: (11) 99999-0000."
              : `Sem problema! ${prompts[stage][0]}`,
          );
        return await ask(s, t);
      }
      if (stage === "name") {
        const name = nameFrom(t);
        if (name) {
          s.name = name;
          return await advance(s);
        }
        return reply(s, "Informe seu nome completo. Ex.: Maria Silva.");
      }
      if (stage === "phone") {
        const phone = /^[+\d\s().-]+$/.test(t) ? normalizePhone(t) : null;
        if (phone) {
          s.phone = phone;
          return await advance(s);
        }
        return reply(
          s,
          "Preciso de 10 ou 11 dígitos com DDD. Ex.: (11) 99999-0000.",
        );
      }
      if (stage === "complement") {
        if (["pular complemento", "pular", "sem complemento"].includes(n))
          s.complement = "";
        else if (t.length <= 120 && /[\p{L}\d]/u.test(t) && !/[\r\n]/.test(t))
          s.complement = t;
        else return reply(s, prompts.complement[0]);
        return await advance(s);
      }
      if (addressFields.includes(stage)) {
        let val = t;
        if (stage === "number" && !/^(\d+[\p{L}]?|s\/?n|sem numero)$/iu.test(n))
          return reply(s, prompts[stage][0]);
        if (stage === "state_federation") {
          val =
            states[t.toUpperCase()] ||
            Object.values(states).find((v) => norm(v) === n);
          if (!val) return reply(s, prompts[stage][0]);
        } else if (
          stage !== "number" &&
          (!/\p{L}/u.test(t) ||
            t.length > 120 ||
            /^(sim|nao|ok|certo)$/.test(n))
        )
          return reply(s, prompts[stage][0]);
        s[stage] = val;
        return await advance(s);
      }
      // Texto livre: a IA extrai produto/quantidade quando há intenção de compra.
      if (
        ["menu", "product"].includes(stage) &&
        buying(t) &&
        !questionLike(t)
      ) {
        if (stage === "menu") {
          const r = await catalog(s);
          if (s.stage !== "product") return r;
        }
        const direct = matchProduct(s.catalog, t);
        if (direct) return await selectProduct(s, direct);
        if (
          /^(quero (comprar|pedir) gas|quero gas|comprar|fazer um pedido)$/.test(
            n,
          )
        )
          return reply(s, "Escolha um dos produtos abaixo.");
        if (cfg.ai && safeQuestion(t, s)) {
          try {
            const a = await extract(t, s.stage, {});
            if (a.intent === "question") return await ask(s, t);
            if (a.intent === "buy" && typeof a.product === "string") {
              const p = matchProduct(s.catalog, a.product);
              if (p) {
                s.product = p;
                if (
                  Number.isSafeInteger(a.quantity) &&
                  a.quantity > 0 &&
                  a.quantity <= 100 &&
                  a.quantity <= p.stock_quantity
                )
                  s.quantity = a.quantity;
                return await advance(s);
              }
            }
          } catch (e) {
            return reply(
              s,
              "Escolha o produto abaixo. A interpretação automática está indisponível: " +
                e.message,
            );
          }
        }
        return reply(s, "Escolha um dos produtos abaixo.");
      }
      return await ask(s, t);
    } catch (e) {
      return reply(
        s,
        "Não consegui continuar: " +
          e.message +
          " Você pode tentar novamente ou fazer uma pergunta.",
      );
    } finally {
      s.busy = false;
    }
  }
  return {
    start,
    message,
    handoffs: () => handoffs.map((x) => ({ ...x, summary: { ...x.summary } })),
  };
}
