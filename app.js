"use strict";
{
const $ = id => document.getElementById(id);
const TIMES = [[1800, "раз в 30 минут"], [3600, "раз в час"], [7200, "раз в 2 часа"], [10800, "раз в 3 часа"], [21600, "раз в 6 часов"], [43200, "раз в 12 часов"], [86400, "раз в сутки"]];
const label = s => (TIMES.find(t => t[0] === s) || [0, "?"])[1];
const perHour = s => (3600 / s).toLocaleString("ru", {maximumFractionDigits: 2});
let access = null, state = null, draft = null, busy = false, msgTimer;

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
function say(text, ms = 4500) { $("msg").textContent = text; $("msg").hidden = false; clearTimeout(msgTimer); msgTimer = setTimeout(() => $("msg").hidden = true, ms); }

function parseAccess(text) {
  const q = new URLSearchParams(text.slice(text.indexOf("#") + 1)), api = q.get("api"), key = q.get("key");
  return api && key && /^[a-z0-9.-]+$/i.test(api) ? {api, key} : null;
}
function parseUser(text) {
  let t = text.trim();
  const m = t.match(/instagram\.com\/([^/?#\s]+)/i);
  if (m) t = m[1];
  t = t.replace(/^@/, "").toLowerCase();
  if (["p", "reel", "reels", "stories", "explore", "tv"].includes(t)) return null;
  return /^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}$/.test(t) && !t.endsWith(".") ? t : null;
}

async function call(method, body) {
  let r;
  try {
    r = await fetch(`https://${access.api}/api/profiles`, {method, cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: {Authorization: "Bearer " + access.key, ...(body && {"Content-Type": "application/json"})}, body: body && JSON.stringify(body)});
  } catch { throw new Error("Нет связи с сервером. Проверьте интернет и попробуйте ещё раз."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || "Ошибка сервера"), {status: r.status});
  return data;
}

function status(p) {
  if (p.error === "not_found") return ["bad", "Профиль не найден"];
  if (p.error) return ["bad", "Не удалось проверить, бот попробует ещё"];
  if (!p.checked) return ["", "Ждёт первой проверки (с 22:00 до 7:30 бот отдыхает)"];
  return ["good", "Проверен " + new Date(p.checked * 1000).toLocaleString("ru", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})];
}

function picker(p, field, title, i) {
  const s = el("select", {id: `${field}${i}`, ariaLabel: title}, ...TIMES.map(([v, t]) => el("option", {value: v, textContent: t, selected: v === p[field]})));
  s.onchange = () => { p[field] = +s.value; cost(); };
  return s;
}

function render() {
  const editing = !!draft, list = draft || state.profiles;
  $("edit").hidden = editing || !list.length; $("cancel").hidden = $("save").hidden = $("xh").hidden = !editing;
  $("save").disabled = $("cancel").disabled = busy;
  $("empty").hidden = list.length > 0;
  $("rows").replaceChildren(...list.map((p, i) => {
    const cell = (cls, name, ...kids) => { const c = el("td", {className: cls}, ...kids); if (name) c.dataset.l = name; return c; };
    const row = el("tr", {}, cell("n", "", String(i + 1)));
    if (!editing) {
      const [cls, text] = status(p), url = `https://www.instagram.com/${p.user}/`;
      const freq = s => [el("b", {textContent: label(s)}), el("small", {textContent: `${perHour(s)} в час`})];
      row.append(cell("p", "", el("b", {textContent: p.name || p.user}), el("small", {className: cls, textContent: text})),
        cell("l", "", el("a", {href: url, target: "_blank", rel: "noopener noreferrer", textContent: url.replace("https://www.", "")})),
        cell("f", "Проверка постов", ...freq(p.post)), cell("f", "Проверка рилсов", ...freq(p.reel)));
      return row;
    }
    const name = el("input", {id: "name" + i, value: p.name, maxLength: 60, placeholder: p.user || "Название", ariaLabel: "Название профиля"});
    name.oninput = () => p.name = name.value;
    const link = el("input", {id: "link" + i, value: p.raw, placeholder: "Ссылка или @имя", ariaLabel: "Ссылка на профиль", autocapitalize: "off", spellcheck: false});
    if (p.bad) link.ariaInvalid = "true";
    link.oninput = () => { p.raw = link.value; p.bad = ""; link.ariaInvalid = "false"; };
    const del = el("button", {className: "del", type: "button", title: "Удалить", ariaLabel: `Удалить профиль ${p.name || p.user || i + 1}`});
    del.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
    del.onclick = () => { draft.splice(i, 1); render(); };
    row.append(cell("p", "Название", name), cell("l", "Ссылка", link, ...(p.bad ? [el("small", {className: "bad", textContent: p.bad})] : [])),
      cell("f", "Проверка постов", picker(p, "post", "Проверка постов", i)), cell("f", "Проверка рилсов", picker(p, "reel", "Проверка рилсов", i)), cell("x", "", del));
    return row;
  }));
  cost();
}

// Apify free-plan prices; assumes 45 publications a month per profile.
function cost() {
  const list = draft || state.profiles, posts = 45, day = 14.5 * 3600;  // No checks from 22:00 to 7:30.
  const checks = every => 30 * Math.min(86400 / every, day / every + 1);
  let usd = list.length ? checks(Math.min(...list.map(p => p.reel))) * .001 : 0;
  for (const p of list) usd += checks(p.post) * .0017 + posts * .0026 * (1 + Math.min(3600, p.reel) / p.reel) + posts * .0017 * (3 + Math.min(21600, 2 * p.post) / p.post);
  const limit = state.limit, over = usd > limit, money = v => "$" + v.toFixed(2);
  $("est").replaceChildren("Примерный расход: ", el("b", {textContent: `${money(usd)} из ${money(limit)} в месяц`}));
  $("fill").style.width = Math.min(100, usd / limit * 100) + "%";
  $("used").className = over ? "bad" : "";
  $("used").textContent = (over ? "Бесплатного лимита не хватит: проверяйте реже или уберите профиль. " : "Расчёт для 1–2 публикаций в день на профиль. ")
    + (state.usage == null ? "" : `Уже израсходовано в этом месяце: ${money(state.usage)}.`);
}

const startEdit = () => { draft = state.profiles.map(p => ({user: p.user, name: p.name, post: p.post, reel: p.reel, raw: `https://www.instagram.com/${p.user}/`})); };
$("edit").onclick = () => { startEdit(); render(); };
$("cancel").onclick = () => { draft = null; render(); };
$("add").onclick = () => {
  if (busy) return;
  if (!draft) startEdit();
  draft.push({user: "", name: "", post: 10800, reel: 3600, raw: ""});
  render(); $("link" + (draft.length - 1)).focus();
};
$("save").onclick = async () => {
  const used = new Set();
  for (const p of draft) {
    p.user = parseUser(p.raw) || "";
    p.bad = !p.user ? "Нужна ссылка на профиль или @имя" : used.has(p.user) ? "Этот профиль уже есть в списке" : "";
    used.add(p.user);
  }
  if (draft.some(p => p.bad)) { render(); $("link" + draft.findIndex(p => p.bad)).focus(); return; }
  const gone = state.profiles.filter(p => !used.has(p.user));
  if (gone.length && !confirm(`Перестать следить за: ${gone.map(p => p.name || p.user).join(", ")}?`)) return;
  busy = true; render();
  try {
    state = await call("PUT", {rev: state.rev, profiles: draft.map(({user, name, post, reel}) => ({user, name, post, reel}))});
    draft = null; say("Сохранено. Бот уже работает с новым списком.");
  } catch (e) {
    if (e.status === 409) say("Список изменили в другом окне. Нажмите «Отмена» и повторите правку.", 8000); else say(e.message, 7000);
    if (e.status === 409) state = await call("GET").catch(() => state);
  }
  busy = false; render();
};

function showLogin() { $("app").hidden = true; $("login").hidden = false; }
async function open() {
  try {
    state = await call("GET");
    localStorage.setItem("panel-access", JSON.stringify(access));
    $("login").hidden = true; $("app").hidden = false; render();
  } catch (e) {
    if (e.status === 401) localStorage.removeItem("panel-access");
    showLogin(); say(e.message, 8000);
  }
}
$("loginform").onsubmit = e => {
  e.preventDefault(); access = parseAccess($("link").value.trim());
  if (access) open(); else say("Это не похоже на личную ссылку.");
};
setInterval(async () => {
  if (document.hidden || !state || draft || busy) return;
  try { const s = await call("GET"); if (!draft && !busy) { state = s; render(); } } catch {}
}, 20000);

const fromLink = parseAccess(location.hash);
if (location.hash) history.replaceState(null, "", location.pathname);
try { access = fromLink || JSON.parse(localStorage.getItem("panel-access")); } catch {}
if (access) open(); else showLogin();
}
