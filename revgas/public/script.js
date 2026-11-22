const messages = document.querySelector("#messages"),
  form = document.querySelector("#form"),
  input = document.querySelector("#message"),
  send = document.querySelector("#send"),
  reset = document.querySelector("#reset");
let session = null,
  busy = false,
  done = false;
function append(role, text) {
  const m = document.createElement("div");
  m.className = "message " + role;
  const who = document.createElement("div");
  who.className = "who";
  who.textContent = role === "user" ? "Você" : "RevGás";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;
  m.append(who, bubble);
  messages.append(m);
  messages.scrollTop = messages.scrollHeight;
  return m;
}
function controls() {
  send.disabled = input.disabled = busy || done || !session;
  reset.disabled = busy;
  document
    .querySelectorAll(".choices button")
    .forEach((b) => (b.disabled = busy || done));
}
async function api(path, body) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error || "Erro local");
  return d;
}
function show(d) {
  const m = append("bot", d.reply);
  input.placeholder = d.placeholder || "Digite sua mensagem...";
  if (d.options?.length && !d.done) {
    const group = document.createElement("div");
    group.className = "choices";
    for (const opt of d.options) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = opt.label;
      b.addEventListener("click", () => submit(opt.value, opt.label, "option"));
      group.append(b);
    }
    m.append(group);
  }
  messages.scrollTop = messages.scrollHeight;
}
function clearChoices() {
  document.querySelectorAll(".choices").forEach((x) => x.remove());
}
async function start() {
  busy = true;
  session = null;
  done = false;
  controls();
  messages.replaceChildren();
  const w = append("bot", "Iniciando...");
  try {
    const d = await api("/api/session", {});
    session = d.sessionId;
    w.remove();
    show(d);
  } catch (e) {
    w.remove();
    append("bot", "Não consegui iniciar: " + e.message);
  } finally {
    busy = false;
    controls();
    input.focus();
  }
}
async function submit(text, label = text, source = "text") {
  if (busy || !session || done || !text.trim()) return;
  clearChoices();
  input.value = "";
  append("user", label);
  busy = true;
  controls();
  const w = append("bot", "Respondendo...");
  try {
    const d = await api("/api/chat", { sessionId: session, message: text, source });
    w.remove();
    done = d.done;
    show(d);
  } catch (e) {
    w.remove();
    append("bot", "Não consegui responder: " + e.message);
  } finally {
    busy = false;
    controls();
    if (!done) input.focus();
  }
}
form.addEventListener("submit", (e) => {
  e.preventDefault();
  submit(input.value.trim());
});
reset.addEventListener("click", start);
start();
