import { makeClient, positiveId } from "./revgas.js";
import { config } from "./config.js";
const c = makeClient({ write: false });
const shape = (v, depth = 0) =>
  depth > 3
    ? "…"
    : Array.isArray(v)
      ? v.length
        ? [shape(v[0], depth + 1)]
        : []
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v).map(([k, x]) => [k, shape(x, depth + 1)]),
          )
        : v === null
          ? "null"
          : typeof v;
try {
  const e = await c.establishments();
  console.log(
    "Estabelecimentos (somente IDs):",
    e.filter((x) => positiveId(x.id)).map((x) => x.id),
  );
  const id = config.establishment || Number(process.argv[2]);
  if (!positiveId(id) || !e.some((x) => Number(x.id) === id))
    throw Error(
      "Informe um ID de estabelecimento autorizado: npm.cmd run diagnostico -- ID",
    );
  const p = await c.products(id);
  console.log("Produtos: campos", JSON.stringify(shape(p), null, 2));
  const pm = await c.payments(id);
  console.log(
    "Pagamentos ativos:",
    pm.map((x) => x.payment_type),
  );
  const product = p.find((x) => positiveId(x.id));
  if (product) {
    const d = await c.deals({ establishment_id: id, product_id: product.id });
    console.log(
      "Acordos: campos (sem valores)",
      JSON.stringify(shape(d), null, 2),
    );
  }
  console.log(
    "Nenhum POST foi feito. Confirme campo e semântica de preço com a RevGás.",
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
