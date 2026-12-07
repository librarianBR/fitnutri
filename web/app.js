import { noticeCard } from './aviso.js';
import {
  ACTIVITIES, INDICATOR, INDICATORS, MEASURES, OBJECTIVES, SEXES, SOURCES, ageOn, bodySeries, estimateEnergy, latest, suggest,
} from './body.js';
import { barAt, bars, highlight, line, moveCursor, pointAt, progress, split } from './charts.js';
import { apply, openDb, readRaw, readState, replaceAll } from './db.js';
import { icon } from './icons.js';
import { productByCode, productsByName } from './off.js';
import {
  CSV_FORMATS, GOAL_KEYS, KEY, MACROS, NUTRIENT, NUTRIENTS, addDays, bodyCsv, buckets, dailyTotals, daysBetween, daysCsv, emptyState,
  energyMismatch, entriesCsv, fromISO, goalOn, inRange, indexFoods, isDate, looksLikeBarcode, macroKcal, mealList, ownFood, parseBackup, parseBarcode, parseNum, parseTaco, per100,
  periodStats, previousPeriod, recipeFood, search, sumItems, toISO, topFoods,
} from './logic.js';

const $ = (sel) => document.querySelector(sel);
const view = $('#view');
const toastEl = $('#toast');
const BACKUP_DAYS = 7;

let db = null;
let state = emptyState();
let taco = [];
let failed = null; // Erro ao ler os dados: nada é gravado enquanto a pessoa não decidir.
let pending = 0;

/* ---------- Utilidades ---------- */

const today = () => toISO(new Date());
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (v, digits = 0) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: digits });
const inputNum = (v) => (v === null || v === undefined || v === '' ? '' : String(Number(Number(v).toFixed(4))).replace('.', ','));
const amount = (id, v) => `${fmt(v, NUTRIENT[id].digits)} ${NUTRIENT[id].unit}`;
const short = (iso) => fromISO(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const full = (iso) => fromISO(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const swatch = (id) => `<svg class="key" viewBox="0 0 10 10" aria-hidden="true"><rect class="f-${id}" width="10" height="10" rx="2"/></svg>`;
const star = (partial, id) => (partial.has(id) ? '*' : '');
const PARTIAL_NOTE = '<p class="muted"><small>* Algum alimento não tem esse dado: o valor real pode ser maior.</small></p>';

function dayName(iso) {
  const diff = daysBetween(iso, today());
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  if (diff === -1) return 'Amanhã';
  return fromISO(iso).toLocaleDateString('pt-BR', { weekday: 'long' });
}

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { toastEl.hidden = true; }, 3500);
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* ---------- Dados ---------- */

let cache = {};
const memo = (key, fn) => (cache[key] ??= fn());
const foods = () => memo('foods', () => [
  ...state.foods.map(ownFood), ...state.recipes.filter((r) => r.items.length).map(recipeFood), ...taco,
]);
const byRef = () => memo('byRef', () => new Map(foods().map((f) => [f.ref, f])));
// Produtos consultados na internet e ainda não usados. Ao serem usados, entram em "Meus alimentos".
const online = new Map();
const findFood = (ref) => byRef().get(ref) ?? (online.has(ref) ? ownFood(online.get(ref)) : undefined);
const keepOnline = (ref) => (!byRef().has(ref) && online.has(ref) ? [{ store: 'foods', put: online.get(ref) }] : []);
const searchIndex = () => memo('index', () => indexFoods(foods()));
const byDate = () => memo('byDate', () => Map.groupBy ? Map.groupBy(state.entries, (e) => e.date) : state.entries.reduce((m, e) => m.set(e.date, [...(m.get(e.date) ?? []), e]), new Map()));
const meals = () => memo('meals', () => mealList(state.meals, state.entries));
const mealOf = (id) => meals().find((m) => m.id === id);
const shownMeals = () => meals().filter((m) => !m.hidden);
const days = () => memo('days', () => dailyTotals(state.entries));
const entriesOn = (date, meal) => (byDate().get(date) ?? []).filter((e) => !meal || e.meal === meal).sort((a, b) => (a.at < b.at ? -1 : 1));
// Quantas vezes e com qual quantidade cada alimento foi usado por último.
const usage = () => memo('usage', () => {
  const map = new Map();
  for (const e of state.entries) {
    const u = map.get(e.ref) ?? { count: 0, last: null };
    u.count++;
    if (!u.last || `${e.date}${e.at}` > `${u.last.date}${u.last.at}`) u.last = e;
    map.set(e.ref, u);
  }
  return map;
});

const touch = (stores) => {
  for (const key of ['usage', 'days', 'byDate']) if (stores.has('entries')) delete cache[key];
  if (stores.has('entries') || stores.has('meals')) delete cache.meals;
  for (const key of ['foods', 'byRef', 'index']) if (stores.has('foods') || stores.has('recipes')) delete cache[key];
};

// Atualiza a memória na hora e grava só os registros alterados.
function commit(ops) {
  if (!db || failed) {
    toast('O armazenamento está indisponível: nada foi salvo.');
    return Promise.resolve(false);
  }
  for (const op of ops) {
    if (op.meta) { state[op.meta] = op.value; continue; }
    const key = KEY[op.store];
    const id = op.put ? op.put[key] : op.del;
    const list = state[op.store];
    const at = list.findIndex((x) => x[key] === id);
    if (op.put) { if (at < 0) list.push(op.put); else list[at] = op.put; } else if (at >= 0) list.splice(at, 1);
  }
  touch(new Set(ops.map((o) => o.store)));
  return track(apply(db, ops)).then(() => {
    if (ops.some((o) => o.store === 'entries' && o.put)) dailyBackup();
    return true;
  }, async () => {
    toast('Não foi possível salvar no aparelho. A última alteração foi desfeita.');
    state = await readState(db);
    cache = {};
    render();
    return false;
  });
}

const lastBackupText = () => (state.lastBackup ? `Último: ${new Date(state.lastBackup).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Nenhum backup ainda.');

function saveBackup() {
  const at = new Date().toISOString();
  download(`fitnutri-${stamp()}.json`, JSON.stringify({ ...state, lastBackup: at }), 'application/json');
  commit([{ meta: 'lastBackup', value: at }]);
  // Atualiza só os avisos: redesenhar a tela apagaria um formulário ainda não salvo.
  $('[data-stale]')?.remove();
  if ($('[data-last]')) $('[data-last]').textContent = lastBackupText();
}

// Uma cópia por dia, no primeiro registro gravado. Um backup manual no mesmo dia também conta.
function dailyBackup() {
  if (!state.lastBackup || toISO(new Date(state.lastBackup)) !== today()) saveBackup();
}

function track(promise) {
  document.documentElement.dataset.pending = String(++pending);
  return promise.finally(() => { document.documentElement.dataset.pending = String(--pending); });
}

const snapshot = (food, g) => ({ ref: food.ref, name: food.brand ? `${food.name} (${food.brand})` : food.name, g, n: { ...food.n }, partial: [...food.partial] });
const makeEntry = (food, g, date, meal, portion) => ({ id: crypto.randomUUID(), date, meal, ...snapshot(food, g), portion, at: new Date().toISOString() });

function copyEntries(from, meal, to) {
  const now = Date.now();
  const list = entriesOn(from, meal).map((e, i) => ({ ...e, id: crypto.randomUUID(), date: to, at: new Date(now + i).toISOString() }));
  if (!list.length) { toast('Não há registros para copiar.'); return; }
  commit(list.map((put) => ({ store: 'entries', put })));
  toast(list.length === 1 ? '1 item copiado' : `${list.length} itens copiados`);
  render();
}

/* ---------- Peças de tela ---------- */

const portionText = (e) => (e.portion ? `${fmt(e.portion.qty, 2)} × ${esc(e.portion.label)} · ${fmt(e.g, 1)} g` : `${fmt(e.g, 1)} g`);
const kcalText = (n, g) => (n.kcal === null ? 'sem dado' : `${fmt((n.kcal * g) / 100)} kcal`);
const field = (name, label, value = '', attrs = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const numField = (name, label, value, attrs = '') => field(name, label, inputNum(value), `inputmode="decimal" autocomplete="off" ${attrs}`);
const options = (list, selected) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(selected) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const back = (href, label) => `<a class="back" href="${href}">${icon('left')}${label}</a>`;
const noFood = () => `<h1>Não encontrado</h1>${back('#/dia', 'Voltar ao dia')}`;

function nutrientTable(items) {
  const { total, partial } = sumItems(items);
  return `<table><tbody>${NUTRIENTS.map(({ id, label }) => `<tr><td>${label}</td><td class="num">${partial.has(id) && !total[id] ? 'sem dado' : `${amount(id, total[id])}${star(partial, id)}`}</td></tr>`).join('')}</tbody></table>${NUTRIENTS.some(({ id }) => partial.has(id) && total[id]) ? PARTIAL_NOTE : ''}`;
}

const foodLine = (f, href, extra = '') => `<li class="row"><a class="item grow" href="${href}"><span class="grow">${esc(f.name)}<small>${[f.brand && esc(f.brand), f.ref.startsWith('food:off-') ? 'Industrializado' : f.kind === 'food' ? 'Meu alimento' : f.kind === 'recipe' ? 'Receita' : esc(f.category)].filter(Boolean).join(' · ')}</small></span><span class="num">${f.n.kcal === null ? 'sem dado' : `${fmt(f.n.kcal)} kcal`}<small>por 100 g</small></span></a>${extra}</li>`;

/* ---------- Dia ---------- */

function dayView(date = today()) {
  if (!isDate(date)) return noFood();
  const list = entriesOn(date);
  const { total, partial } = sumItems(list);
  const goal = goalOn(state.goals, date);
  const left = goal?.kcal ? goal.kcal - total.kcal : null;
  const staleBackup = state.entries.length && (!state.lastBackup || Date.now() - Date.parse(state.lastBackup) > BACKUP_DAYS * 86400000);
  return `
    <div class="daynav">
      <a href="#/dia/${addDays(date, -1)}" aria-label="Dia anterior">${icon('left')}</a>
      <div><h1>${dayName(date)}</h1><small>${full(date)}</small></div>
      <a href="#/dia/${addDays(date, 1)}" aria-label="Próximo dia">${icon('right')}</a>
    </div>
    <section class="card" aria-label="Resumo do dia">
      <p class="hero"><strong class="num">${fmt(total.kcal)}</strong><span>${goal?.kcal ? `de ${fmt(goal.kcal)} ` : ''}kcal${star(partial, 'kcal')}</span>
      ${left === null ? '' : `<span class="left">${left >= 0 ? `faltam <b class="num">${fmt(left)}</b>` : `<b class="num">${fmt(-left)}</b> acima`}</span>`}</p>
      ${goal?.kcal ? progress('kcal', total.kcal, goal.kcal) : ''}
      <div class="macros">${MACROS.map((id) => `<div><p>${swatch(id)}${NUTRIENT[id].label}<b class="num">${fmt(total[id], 0)}${goal?.[id] ? ` / ${fmt(goal[id])}` : ''} g${star(partial, id)}</b></p>${goal?.[id] ? progress(id, total[id], goal[id]) : ''}</div>`).join('')}</div>
      <details><summary>Todos os nutrientes</summary>${nutrientTable(list)}</details>
      ${goal ? '' : '<p><a href="#/ajustes">Definir metas diárias</a></p>'}
    </section>
    ${staleBackup ? `<div class="note" data-stale><p>${state.lastBackup ? `Último backup em ${full(toISO(new Date(state.lastBackup)))}.` : 'Você ainda não fez backup.'} Os dados ficam só neste aparelho.</p><button data-a="backup">${icon('save')}Salvar backup</button></div>` : ''}
    ${meals().filter((m) => !m.hidden || entriesOn(date, m.id).length).map((m) => mealCard(date, m)).join('')}
    <p><a class="button" href="#/refeicoes">Incluir ou editar refeições</a></p>
    <details class="card"><summary>Copiar de outro dia</summary><form class="stack" data-form="copy" data-date="${date}">
      <div class="two">${field('from', 'Dia de origem', addDays(date, -1), 'type="date" required')}
      <label>Refeição<select name="meal">${options([['', 'Todas'], ...meals().map((m) => [m.id, m.label])], '')}</select></label></div>
      <button class="primary">${icon('copy')}Copiar para este dia</button></form></details>
    <label>Ir para a data<input type="date" data-go value="${date}"></label>`;
}

function mealCard(date, m) {
  const list = entriesOn(date, m.id);
  const { total, partial } = sumItems(list);
  const prev = addDays(date, -1);
  return `<section class="card meal"><header><h2>${esc(m.label)}</h2>${list.length ? `<span class="num"><b>${fmt(total.kcal)}</b> kcal${star(partial, 'kcal')}</span>` : ''}
    <a class="button icon-btn" href="#/buscar/d/${date}/${m.id}" aria-label="Adicionar em ${esc(m.label)}">${icon('plus')}</a></header>
    ${list.length ? `<p class="mealsum">${MACROS.map((id) => `<span class="num">${swatch(id)}${NUTRIENT[id].label} <b>${fmt(total[id])} g</b>${star(partial, id)}</span>`).join('')}</p>` : ''}
    ${list.length ? `<ul class="list">${list.map((e) => `<li><a class="item" href="#/registro/${e.id}"><span class="grow">${esc(e.name)}<small>${portionText(e)}</small></span><span class="num">${kcalText(e.n, e.g)}</span></a></li>`).join('')}</ul>`
    : entriesOn(prev, m.id).length ? `<button class="small" data-a="repeat" data-from="${prev}" data-meal="${m.id}" data-to="${date}">${icon('copy')}Repetir do dia anterior</button>` : ''}</section>`;
}

/* ---------- Buscar e adicionar ---------- */

// Destino do que for escolhido: um dia e refeição ("d") ou uma receita ("r").
function target(kind, a, b) {
  if (kind === 'd' && isDate(a) && mealOf(b)) return { path: `d/${a}/${b}`, home: `#/dia/${a}`, title: mealOf(b).label, sub: `${dayName(a)}, ${short(a)}`, date: a, meal: b };
  const recipe = kind === 'r' && state.recipes.find((r) => r.id === a);
  return recipe ? { path: `r/${a}`, home: `#/receita/${a}`, title: recipe.name, sub: 'Ingredientes', recipe } : null;
}

const usable = (f, t) => !(t.recipe && f.ref === `recipe:${t.recipe.id}`);

function results(t, query) {
  const href = (f) => `#/item/${t.path}/${f.ref}`;
  const line = (f) => foodLine(f, href(f));
  if (query.trim()) {
    const found = search(searchIndex(), query, usage()).filter((f) => usable(f, t));
    return found.length ? `<ul class="list card">${found.map(line).join('')}</ul>` : '<p class="card">Nada encontrado na TACO nem nos seus alimentos.</p>';
  }
  const favs = state.favorites.map((f) => byRef().get(f.ref)).filter((f) => f && usable(f, t));
  const recent = [...usage().entries()]
    .sort(([, a], [, b]) => Number(b.last.meal === t.meal) - Number(a.last.meal === t.meal) || (`${a.last.date}${a.last.at}` < `${b.last.date}${b.last.at}` ? 1 : -1))
    .map(([ref]) => byRef().get(ref)).filter((f) => f && usable(f, t) && !favs.includes(f)).slice(0, 20);
  return `${favs.length ? `<section class="card"><h2>Favoritos</h2><ul class="list">${favs.map(line).join('')}</ul></section>` : ''}
    ${recent.length ? `<section class="card"><h2>Recentes</h2><ul class="list">${recent.map(line).join('')}</ul></section>` : ''}
    ${favs.length || recent.length ? '' : '<p class="muted">Digite parte do nome, como “arroz cozido” ou “frango grelhado”.</p>'}`;
}

// Só números: código de barras. Qualquer outra coisa: descrição.
let searchTurn = 0; // Descarta respostas de buscas que já foram trocadas por outra.
function runSearch() {
  const q = $('#q');
  const t = target(...q.dataset.path.split('/'));
  const turn = ++searchTurn;
  const box = $('#results');
  const show = (html) => { if (turn === searchTurn && box.isConnected) box.innerHTML = html; };
  if (!looksLikeBarcode(q.value)) {
    show(results(t, q.value) + (q.value.trim().length > 2 ? `<button data-a="search-online">${icon('food')}Buscar em produtos industrializados</button>` : ''));
    return;
  }
  const code = parseBarcode(q.value);
  if (!code) { show('<p class="card">Código de barras incompleto ou com algum número errado.</p>'); return; }
  const own = state.foods.filter((f) => f.barcode === code).map(ownFood);
  if (own.length) { show(`<ul class="list card">${own.map((f) => foodLine(f, `#/item/${t.path}/${f.ref}`)).join('')}</ul>`); return; }
  show('<p class="card">Procurando o produto…</p>');
  // Espera a digitação parar: um código pela metade pode parecer completo.
  setTimeout(async () => {
    if (turn !== searchTurn || !box.isConnected) return;
    try {
      const food = await productByCode(code);
      if (food) online.set(`food:${food.id}`, food);
      show(food ? `<ul class="list card">${foodLine(ownFood(food), `#/item/${t.path}/food:${food.id}`)}</ul>`
        : `<div class="card"><p>O código ${code} não está no Open Food Facts. Cadastre com os dados do rótulo uma vez, e ele será reconhecido nas próximas.</p><a class="button" href="#/alimento/novo/ean:${code}">${icon('plus')}Cadastrar este produto</a></div>`);
    } catch (err) {
      show(`<div class="card"><p>${esc(err.message)}</p><button data-a="search-again">Tentar de novo</button></div>`);
    }
  }, 500);
}

async function searchOnline() {
  const q = $('#q');
  const turn = ++searchTurn;
  const box = $('#results');
  const local = results(target(...q.dataset.path.split('/')), q.value);
  const show = (html) => { if (turn === searchTurn && box.isConnected) box.innerHTML = html + local; };
  show('<p class="card">Procurando produtos…</p>');
  try {
    const found = await productsByName(q.value);
    show(found.length ? `<section class="card"><h2>Produtos industrializados</h2><ul class="list">${found.map((f) => {
      online.set(`food:${f.id}`, f);
      return `<li><button class="item plain" data-a="open-product" data-code="${f.barcode}"><span class="grow">${esc(f.name)}<small>${esc(f.brand)}</small></span><span class="num">${f.n.kcal === null ? 'sem dado' : `${fmt(f.n.kcal)} kcal`}<small>por 100 g ou ml</small></span></button></li>`;
    }).join('')}</ul><p class="muted"><small>Fonte: Open Food Facts</small></p></section>` : '<p class="card">Nenhum produto industrializado com esse nome. Tente o código de barras.</p>');
  } catch (err) {
    show(`<div class="card"><p>${esc(err.message)}</p><button data-a="search-online">Tentar de novo</button></div>`);
  }
}

/* ---------- Câmera ---------- */

const canScan = () => 'BarcodeDetector' in window && Boolean(navigator.mediaDevices?.getUserMedia);
let scan = null;

function stopScan() {
  scan?.stream?.getTracks().forEach((track) => track.stop());
  scan = null;
  $('#scan video').srcObject = null;
  if ($('#scan').open) $('#scan').close();
}

async function startScan() {
  if (scan) return;
  const mine = { stream: null };
  scan = mine;
  try {
    const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    mine.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
    if (scan !== mine) { mine.stream.getTracks().forEach((track) => track.stop()); return; }
    const video = $('#scan video');
    video.srcObject = mine.stream;
    $('#scan').showModal();
    await video.play();
    while (scan === mine) {
      const codes = await detector.detect(video);
      const code = codes.map((c) => parseBarcode(c.rawValue)).find(Boolean);
      if (code && scan === mine) {
        stopScan();
        if ($('#q')) { $('#q').value = code; runSearch(); }
        return;
      }
      await new Promise((resolve) => { setTimeout(resolve, 150); });
    }
  } catch (err) {
    if (scan !== mine) return;
    stopScan();
    toast(err.name === 'NotAllowedError' ? 'Permita o uso da câmera ou digite o código.' : 'Não foi possível usar a câmera. Digite o código.');
  }
}

function searchView(kind, a, b) {
  const t = target(kind, a, b);
  if (!t) return noFood();
  return `${back(t.home, t.date ? 'Dia' : 'Receita')}<h1>${esc(t.title)} <small>${t.sub}</small></h1>
    <div class="searchbar"><label class="grow">Nome ou código de barras<input type="search" id="q" data-path="${t.path}" autocomplete="off" enterkeyhint="search"></label>
    ${canScan() ? `<button class="icon-btn" data-a="scan" aria-label="Ler código de barras com a câmera">${icon('scan')}</button>` : ''}</div>
    <div id="results" class="stack" aria-live="polite">${results(t, '')}</div>
    <a class="button" href="#/alimento/novo">${icon('plus')}Cadastrar alimento</a>`;
}

const measures = (food) => [['g', 'gramas'], ...food.portions.map(([label, g], i) => [i, `${label} (${fmt(g, 1)} g)`])];

function quantityForm(food, { g, portion }, form, extra, button) {
  const at = portion ? food.portions.findIndex(([label]) => label === portion.label) : -1;
  // A medida pode ter mudado de peso desde o registro: nesse caso valem os gramas guardados.
  const same = at >= 0 && Math.abs(food.portions[at][1] * portion.qty - g) < 0.06;
  return `<form class="card stack" data-form="${form}" data-ref="${food.ref}"><div class="two">
      ${numField('qty', 'Quantidade', same ? portion.qty : g, 'required data-preview')}
      <label>Medida<select name="measure" data-preview>${options(measures(food), same ? at : 'g')}</select></label></div>
    ${extra}<div id="preview"></div><button class="primary">${button}</button></form>`;
}

function readQuantity(form, food) {
  const qty = parseNum(form.qty.value);
  if (!(qty > 0)) return null;
  const m = form.measure.value;
  if (m === 'g') return { g: qty, portion: null };
  const [label, grams] = food.portions[Number(m)];
  return { g: Number((grams * qty).toFixed(2)), portion: { label, qty } };
}

let previewFood = null;
function preview() {
  const form = view.querySelector('form:has([data-preview])');
  if (!form || !previewFood) return;
  const q = readQuantity(form, previewFood);
  $('#preview').innerHTML = q ? `<p class="hero"><strong class="num">${fmt((previewFood.n.kcal * q.g) / 100)}</strong> kcal <span class="left muted">${fmt(q.g, 1)} g</span></p>
    <div class="macros">${MACROS.map((id) => `<p>${swatch(id)}${NUTRIENT[id].label}<b class="num">${previewFood.n[id] === null ? 'sem dado' : amount(id, (previewFood.n[id] * q.g) / 100)}</b></p>`).join('')}</div>
    <details><summary>Todos os nutrientes</summary>${nutrientTable([{ ...previewFood, g: q.g }])}</details>` : '<p class="muted">Informe uma quantidade maior que zero.</p>';
}

function itemView(...args) {
  const ref = args.pop();
  const t = target(...args);
  const food = findFood(ref);
  if (!t || !food || !usable(food, t)) return noFood();
  const fav = state.favorites.some((f) => f.ref === ref);
  const head = `${back(`#/buscar/${t.path}`, 'Busca')}<div class="row"><h1 class="grow">${esc(food.name)} <small>${esc(food.brand ?? '')}</small></h1>
    <button class="icon-btn" data-a="favorite" data-ref="${ref}" aria-pressed="${fav}" aria-label="Favorito">${icon('star')}</button></div>`;
  if (food.n.kcal === null) {
    return `${head}<div class="note"><p>${food.kind === 'taco' ? 'A TACO não traz energia e macros deste alimento: as análises estavam em reavaliação quando a tabela foi publicada.' : 'O Open Food Facts não traz a energia deste produto.'} Cadastre-o com os dados do rótulo.</p>
      <a class="button" href="#/alimento/novo/${ref}">Cadastrar com o rótulo</a></div>`;
  }
  previewFood = food;
  const last = usage().get(ref)?.last;
  const start = last ?? (food.portions.length ? { g: food.portions[0][1], portion: { label: food.portions[0][0], qty: 1 } } : { g: 100, portion: null });
  return head + quantityForm(food, start, 'add', `<input type="hidden" name="path" value="${t.path}">`, `${icon('plus')}Adicionar`)
    + (ref.startsWith('food:off-') ? `<p class="${energyMismatch(food.n) ? 'note' : 'muted'}"><small>${energyMismatch(food.n) ? 'A energia não combina com os macros deste produto. ' : ''}Dados colaborativos do Open Food Facts: confira com o rótulo. Para corrigir, adicione e edite em Alimentos. Em líquidos, 1 ml conta como 1 g.</small></p>` : '');
}

function entryView(id) {
  const e = state.entries.find((x) => x.id === id);
  if (!e) return noFood();
  // Edita com os valores guardados no registro: mudar o cadastro não reescreve o passado.
  const food = { ...e, portions: byRef().get(e.ref)?.portions ?? [] };
  previewFood = food;
  return `${back(`#/dia/${e.date}`, 'Dia')}<h1>${esc(e.name)}</h1>
    ${quantityForm(food, e, 'entry', `<input type="hidden" name="id" value="${e.id}"><div class="two">${field('date', 'Dia', e.date, 'type="date" required')}
      <label>Refeição<select name="meal">${options(meals().filter((m) => !m.hidden || m.id === e.meal).map((m) => [m.id, m.label]), e.meal)}</select></label></div>`, 'Salvar')}
    <button class="danger" data-a="delete-entry" data-id="${e.id}">${icon('trash')}Excluir registro</button>`;
}

/* ---------- Alimentos e receitas ---------- */

function foodsView() {
  const sorted = (list) => [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return `<h1>Alimentos</h1>
    <section class="card"><h2>Minhas receitas</h2>
      <ul class="list">${sorted(state.recipes).map((r) => {
        const f = recipeFood(r);
        return `<li><a class="item" href="#/receita/${r.id}"><span class="grow">${esc(r.name)}<small>${r.items.length} ingrediente${r.items.length === 1 ? '' : 's'}</small></span><span class="num">${r.items.length ? `${fmt((f.n.kcal * f.portions[0][1]) / 100)} kcal<small>${esc(f.portions[0][0])}</small>` : 'vazia'}</span></a></li>`;
      }).join('')}</ul>
      <form class="stack" data-form="new-recipe">${field('name', 'Nova receita', '', 'required maxlength="120" placeholder="Ex.: Panqueca de banana"')}<button>${icon('plus')}Criar receita</button></form></section>
    <section class="card"><h2>Meus alimentos</h2><ul class="list">${sorted(state.foods).map((f) => foodLine(ownFood(f), `#/alimento/${f.id}`)).join('')}</ul>
      <a class="button" href="#/alimento/novo">${icon('plus')}Cadastrar alimento</a></section>
    <p class="muted"><small>Mais ${taco.length} alimentos da TACO aparecem na busca ao adicionar em uma refeição.</small></p>`;
}

function foodView(id, ref) {
  const own = state.foods.find((f) => f.id === id);
  if (id !== 'novo' && !own) return noFood();
  const base = own ?? (ref?.startsWith('ean:') ? { barcode: parseBarcode(ref.slice(4)) ?? '', portions: [] } : findFood(ref));
  // Da TACO vêm só nome e medidas: os valores dela são por 100 g e se misturariam aos do rótulo.
  const portions = [...(base?.portions ?? []), [], [], []].slice(0, Math.max(3, base?.portions.length ?? 0));
  return `${back('#/alimentos', 'Alimentos')}<h1>${own ? 'Editar alimento' : 'Novo alimento'}</h1>
    <form class="stack" data-form="food" data-id="${own?.id ?? ''}" data-steps="${own || !ref || ref.startsWith('ean:') ? 1 : 2}"><section class="card stack">
      ${field('name', 'Nome', base?.name, 'required maxlength="120"')}${field('brand', 'Marca (opcional)', base?.brand, 'maxlength="60"')}${field('barcode', 'Código de barras (opcional)', base?.barcode, 'inputmode="numeric" maxlength="20" autocomplete="off"')}</section>
    <section class="card stack"><h2>Tabela nutricional</h2>${numField('base', 'Valores do rótulo para quantos gramas (ou ml)?', 100, 'required')}
      <div class="two">${NUTRIENTS.map(({ id: n, label, unit }, i) => numField(`n-${n}`, `${label} (${unit})`, own?.n[n], i < 4 ? 'required' : '')).join('')}</div>
      <p class="muted"><small>Deixe em branco o que o rótulo não informa: será tratado como dado ausente, não como zero.</small></p></section>
    <section class="card stack"><h2>Medidas (opcional)</h2>${portions.map(([label, g], i) => `<div class="two">${field(`pl-${i}`, 'Medida', label, 'maxlength="40" placeholder="Ex.: fatia"')}${numField(`pg-${i}`, 'Peso (g)', g)}</div>`).join('')}</section>
    <button class="primary">Salvar alimento</button>
    ${own ? `<p class="muted"><small>As mudanças valem para os próximos registros. O histórico e as receitas já montadas não mudam.</small></p><button type="button" class="danger" data-a="delete-food" data-id="${own.id}">${icon('trash')}Excluir alimento</button>` : ''}</form>`;
}

function recipeView(id) {
  const r = state.recipes.find((x) => x.id === id);
  if (!r) return noFood();
  const raw = r.items.reduce((s, i) => s + i.g, 0);
  const f = recipeFood(r);
  return `${back('#/alimentos', 'Alimentos')}<h1>${esc(r.name)}</h1>
    <section class="card"><h2>Ingredientes</h2><ul class="list">${r.items.map((it, i) => `<li class="row"><span class="item grow"><span class="grow">${esc(it.name)}<small>${kcalText(it.n, it.g)}</small></span></span>
      <label class="num">Gramas<input inputmode="decimal" size="5" data-ingredient="${i}" data-id="${id}" value="${inputNum(it.g)}"></label>
      <button class="icon-btn" data-a="delete-ingredient" data-id="${id}" data-i="${i}" aria-label="Remover ${esc(it.name)}">${icon('trash')}</button></li>`).join('')}</ul>
      <a class="button" href="#/buscar/r/${id}">${icon('plus')}Adicionar ingrediente</a></section>
    <form class="card stack" data-form="recipe" data-id="${id}">${field('name', 'Nome', r.name, 'required maxlength="120"')}
      <div class="two">${numField('servings', 'Rende quantas porções', r.servings, 'required')}${numField('yieldG', 'Peso pronto (g)', r.yieldG || '', `placeholder="${fmt(raw)}"`)}</div>
      <p class="muted"><small>O peso pronto é opcional. Informe se o cozimento muda o peso; sem ele, vale a soma dos ingredientes (${fmt(raw)} g).</small></p>
      <button class="primary">Salvar receita</button></form>
    ${r.items.length ? `<section class="card"><h2>Por ${esc(f.portions[0][0])} (${fmt(f.portions[0][1], 1)} g)</h2>${nutrientTable([{ ...f, g: f.portions[0][1] }])}</section>` : ''}
    <button class="danger" data-a="delete-recipe" data-id="${id}">${icon('trash')}Excluir receita</button>`;
}

/* ---------- Histórico ---------- */

const hist = { preset: '30', from: '', to: '', nutrient: 'kcal', compare: false, cmpFrom: '', cmpTo: '' };
const PRESETS = [['7', '7 dias'], ['30', '30 dias'], ['90', '90 dias'], ['month', 'Este mês'], ['year', 'Este ano'], ['all', 'Tudo']];

function setPreset(preset) {
  const end = today();
  const first = days()[0]?.date;
  hist.preset = preset;
  hist.to = end;
  hist.from = preset === 'month' ? `${end.slice(0, 7)}-01` : preset === 'year' ? `${end.slice(0, 4)}-01-01`
    : preset === 'all' ? (first && first < end ? first : end) : addDays(end, 1 - Number(preset));
  resetCompare();
}
function resetCompare() {
  const p = previousPeriod(hist.from, hist.to);
  hist.cmpFrom = p.from;
  hist.cmpTo = p.to;
}

let chart = null;

function historyView() {
  if (!hist.from || (hist.preset && hist.to !== today())) setPreset(hist.preset);
  const { from, to, nutrient: id } = hist;
  const stats = periodStats(days(), from, to, today(), state.goals);
  const n = NUTRIENT[id];
  const controls = `<h1>Histórico</h1>
    <div class="chips" role="group" aria-label="Período">${PRESETS.map(([v, l]) => `<button data-a="preset" data-v="${v}" aria-pressed="${hist.preset === v}">${l}</button>`).join('')}</div>
    <div class="card two">${field('from', 'De', from, `type="date" data-hist="from"`)}${field('to', 'Até', to, `type="date" data-hist="to"`)}</div>`;
  if (!stats.used) return `${controls}<p class="card">Nenhum registro neste período.</p>`;

  chart = buckets(days(), from, to, id, state.goals);
  const energy = macroKcal(stats.avg);
  const parts = Object.fromEntries(MACROS.map((m) => [m, energy ? (stats.avg[m] * (m === 'fat' ? 9 : 4)) / energy : 0]));
  const avgText = chart.unit === 'day' ? '' : chart.unit === 'week' ? ', média diária por semana' : ', média diária por mês';
  const list = inRange(state.entries, from, to);
  const anyPartial = stats.partial.size > 0;
  return `${controls}
    <section class="card"><h2>Média por dia</h2>
      <p class="hero"><strong class="num">${fmt(stats.avg.kcal)}</strong><span>kcal${star(stats.partial, 'kcal')}</span>${stats.goal.kcal ? `<span class="left">meta <b class="num">${fmt(stats.goal.kcal)}</b></span>` : ''}</p>
      <p class="muted"><small>Dias com registro usados na média: ${stats.used}. Dias no período: ${stats.total}.${stats.skippedToday ? ' Hoje fica de fora por ainda estar em andamento.' : ''}</small></p>
      ${split(parts)}
      <div class="macros">${MACROS.map((m) => `<p>${swatch(m)}${NUTRIENT[m].label}<b class="num">${fmt(stats.avg[m])} g${star(stats.partial, m)}</b><small>${fmt(parts[m] * 100)}%${stats.goal[m] ? ` · meta ${fmt(stats.goal[m])} g` : ''}</small></p>`).join('')}</div></section>
    <section class="card"><label>Nutriente<select data-hist="nutrient">${options(NUTRIENTS.map((x) => [x.id, x.label]), id)}</select></label>
      <p><small>${n.label} (${n.unit})${avgText}${chart.list.some((b) => b.goal) ? '. Linha tracejada: meta' : ''}</small></p>
      ${bars(id, chart.list, { fmt: (v) => fmt(v, v < 10 ? 1 : 0), label: (b) => (chart.unit === 'month' ? fromISO(b.from).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }) : short(b.from)), title: `${n.label} por período. Os mesmos valores estão na tabela por dia.` })}
      <p class="readout muted" id="readout" aria-live="polite">Toque no gráfico para ver os valores.</p></section>
    <details class="card" data-compare ${hist.compare ? 'open' : ''}><summary>Comparar com outro período</summary>${compareBlock(stats)}</details>
    <section class="card"><h2>De onde vem: ${n.label.toLowerCase()}</h2><table><thead><tr><th>Alimento</th><th>Vezes</th><th>Parte</th></tr></thead><tbody>${topFoods(list, id).map((f) => `<tr><td>${esc(f.name)}</td><td class="num">${f.times}</td><td class="num">${fmt(f.share * 100)}%</td></tr>`).join('')}</tbody></table></section>
    <details class="card"><summary>Tabela por dia</summary><div class="scroll"><table><thead><tr><th>Dia</th><th>kcal</th><th>Prot.</th><th>Carb.</th><th>Gord.</th>${GOAL_KEYS.slice(0, 4).includes(id) ? '' : `<th>${n.label} (${n.unit})</th>`}</tr></thead>
      <tbody>${inRange(days(), from, to).reverse().map((d) => `<tr><td><a href="#/dia/${d.date}">${full(d.date)}</a></td>${['kcal', ...MACROS, ...(GOAL_KEYS.slice(0, 4).includes(id) ? [] : [id])].map((k) => `<td class="num">${fmt(d.total[k], k === 'kcal' ? 0 : 1)}${star(d.partial, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
    <section class="card stack"><h2>Exportar este período</h2>${exportButtons('period')}</section>
    ${anyPartial ? PARTIAL_NOTE : ''}`;
}

function compareBlock(stats) {
  const other = periodStats(days(), hist.cmpFrom, hist.cmpTo, today(), state.goals);
  const dates = `<div class="two">${field('cf', 'De', hist.cmpFrom, 'type="date" data-hist="cmpFrom"')}${field('ct', 'Até', hist.cmpTo, 'type="date" data-hist="cmpTo"')}</div>`;
  if (!other.used) return `${dates}<p>Nenhum registro nesse outro período.</p>`;
  return `${dates}<p class="muted"><small>Médias por dia. Atual: ${stats.used} dias com registro. Outro: ${other.used}.</small></p><table><thead><tr><th></th><th>Atual</th><th>Outro</th><th>Diferença</th></tr></thead><tbody>
    ${NUTRIENTS.map(({ id, label, unit, digits }) => {
      const diff = Number((stats.avg[id] - other.avg[id]).toFixed(digits));
      return `<tr><td>${label} (${unit})</td><td class="num">${fmt(stats.avg[id], digits)}${star(stats.partial, id)}</td><td class="num">${fmt(other.avg[id], digits)}${star(other.partial, id)}</td><td class="num">${diff > 0 ? '+' : ''}${fmt(diff, digits)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function readout(index) {
  const b = chart.list[index];
  const id = hist.nutrient;
  highlight($('#bars'), index);
  chart.at = index;
  $('#readout').innerHTML = `<b>${b.value === null ? 'Sem registro' : amount(id, b.value)}</b> · ${b.from === b.to ? full(b.from) : `${full(b.from)} a ${full(b.to)}`}${b.goal ? ` · meta ${amount(id, b.goal)}` : ''}${chart.unit !== 'day' && b.days ? ` · ${b.days} dias com registro` : ''}`;
}

/* ---------- Refeições ---------- */

const usedMeals = () => new Set(state.entries.map((e) => e.meal));
const saveMeals = (list, gone) => commit([...list.map((m, order) => ({ store: 'meals', put: { ...m, order } })), ...(gone ? [{ store: 'meals', del: gone }] : [])]);

function mealsView() {
  const used = usedMeals();
  const visible = shownMeals();
  const hidden = meals().filter((m) => m.hidden);
  return `${back('#/dia', 'Dia')}<h1>Refeições</h1>
    <section class="card"><ul class="list">${visible.map((m, i) => `<li class="row"><label class="grow">Nome<input data-meal-name="${m.id}" value="${esc(m.label)}" maxlength="40"></label>
      <button class="icon-btn" data-a="meal-move" data-id="${m.id}" data-by="-1" aria-label="Subir ${esc(m.label)}" ${i ? '' : 'disabled'}>${icon('up')}</button>
      <button class="icon-btn" data-a="meal-move" data-id="${m.id}" data-by="1" aria-label="Descer ${esc(m.label)}" ${i < visible.length - 1 ? '' : 'disabled'}>${icon('down')}</button>
      <button class="icon-btn" data-a="meal-remove" data-id="${m.id}" aria-label="${used.has(m.id) ? 'Ocultar' : 'Excluir'} ${esc(m.label)}" ${visible.length > 1 ? '' : 'disabled'}>${icon('trash')}</button></li>`).join('')}</ul>
      <p class="muted"><small>Mudar o nome vale também para os dias passados. Uma refeição com registros é ocultada, não apagada: ela continua aparecendo nos dias em que foi usada.</small></p></section>
    <form class="card stack" data-form="meal">${field('label', 'Nova refeição', '', 'required maxlength="40" placeholder="Ex.: Pré-treino"')}<button class="primary">${icon('plus')}Incluir refeição</button></form>
    ${hidden.length ? `<section class="card"><h2>Ocultas</h2><ul class="list">${hidden.map((m) => `<li class="row"><span class="item grow">${esc(m.label)}</span><button class="small" data-a="meal-show" data-id="${m.id}">Mostrar</button></li>`).join('')}</ul></section>` : ''}`;
}

const sameLabel = (label, except) => meals().some((m) => m.id !== except && m.label.trim().toLowerCase() === label.toLowerCase());

/* ---------- Corpo ---------- */

const bodyHist = { id: 'weight', preset: 'all', from: '', to: '' };
const BODY_PRESETS = [['30', '30 dias'], ['90', '90 dias'], ['365', '1 ano'], ['all', 'Tudo']];
const REFERENCES = {
  bmi: 'Referência da OMS para adultos: sobrepeso a partir de 25 e obesidade a partir de 30. O IMC não separa músculo de gordura.',
  whtr: 'Referência do NICE (Reino Unido): manter a cintura abaixo da metade da altura, ou seja, menos de 0,5. Vale para IMC abaixo de 35.',
  fatPct: 'Balanças de bioimpedância variam com hidratação e horário. Compare medições feitas nas mesmas condições.',
  restHr: 'Meça ao acordar, antes de levantar.',
};
const measure = (id, v) => `${fmt(v, INDICATOR[id].digits ?? 1)}${INDICATOR[id].unit ? ` ${INDICATOR[id].unit}` : ''}`;
// A diferença entre duas porcentagens é em pontos percentuais.
const signed = (id, v) => `${v > 0 ? '+' : ''}${measure(id, v).replace('%', 'p.p.')}`;
let trend = [];

function bodyRange() {
  if (!bodyHist.preset) return bodyHist;
  const first = state.body.map((m) => m.date).sort()[0] ?? today();
  return { from: bodyHist.preset === 'all' ? first : addDays(today(), 1 - Number(bodyHist.preset)), to: today() };
}

const profileFields = (p) => `<div class="two">${numField('height', 'Altura (cm)', p.height || '', 'placeholder="Ex.: 172"')}
  ${field('birthDate', 'Nascimento', p.birthDate, 'type="date"')}
  <label>Sexo (para a fórmula)<select name="sex">${options(SEXES, p.sex)}</select></label>
  <label>Atividade física<select name="activity">${options(ACTIVITIES, p.activity)}</select></label></div>`;

const measureForm = (m, old = '') => `<form class="stack" data-form="body" data-old="${old}">${field('date', 'Data', m.date, `type="date" required max="${today()}"`)}
  <div class="two">${MEASURES.map(({ id, label, unit }) => numField(id, `${label} (${unit})`, m[id])).join('')}</div>
  <p class="muted"><small>Preencha só o que mediu. Use fita métrica sem apertar, sempre nos mesmos pontos: peito na linha dos mamilos, cintura na altura do umbigo, quadril na parte mais larga, coxa e braço no meio.</small></p>
  <button class="primary">Salvar medidas</button></form>`;

function bodyView(date) {
  if (date) {
    const m = state.body.find((x) => x.date === date);
    return m ? `${back('#/corpo', 'Corpo')}<h1>Medidas de ${full(date)}</h1><section class="card">${measureForm(m, date)}</section>
      <button class="danger" data-a="delete-body" data-date="${date}">${icon('trash')}Excluir estas medidas</button>` : noFood();
  }
  const { from, to } = bodyRange();
  const height = state.profile.height;
  const list = inRange(state.body, from, to);
  const series = Object.fromEntries(INDICATORS.map(({ id }) => [id, bodySeries(list, id, height)]));
  const filled = INDICATORS.filter(({ id }) => series[id].length);
  const id = series[bodyHist.id].length ? bodyHist.id : filled[0]?.id;
  trend = id ? series[id] : [];
  trend.id = id;
  return `<h1>Corpo</h1>
    <details class="card" ${state.body.length ? '' : 'open'}><summary>Registrar medidas</summary>${measureForm({ date: today() })}</details>
    <details class="card" ${height ? '' : 'open'}><summary>Altura e perfil</summary><form class="stack" data-form="profile">${profileFields(state.profile)}<button>Salvar perfil</button></form></details>
    <a class="button" href="#/metas">Sugerir calorias e macros</a>
    ${state.body.length ? `<h2 class="gap">Evolução</h2><div class="chips" role="group" aria-label="Período">${BODY_PRESETS.map(([v, l]) => `<button data-a="body-preset" data-v="${v}" aria-pressed="${bodyHist.preset === v}">${l}</button>`).join('')}</div>
      <div class="card two">${field('bf', 'De', from, 'type="date" data-body="from"')}${field('bt', 'Até', to, 'type="date" data-body="to"')}</div>` : ''}
    ${id ? `<section class="card"><h2>${INDICATOR[id].label}</h2>
      ${line(trend, { fmt: (v) => fmt(v, 2), label: (p) => fromISO(p.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }), title: `${INDICATOR[id].label} ao longo do tempo. Os valores estão na lista de medições.` })}
      <p class="readout muted" id="readout" aria-live="polite">Toque no gráfico para ver os valores.</p>
      ${REFERENCES[id] ? `<p class="muted"><small>${REFERENCES[id]}</small></p>` : ''}</section>
      <div class="stats" role="group" aria-label="Indicador do gráfico">${filled.map((i) => {
        const s = series[i.id];
        return `<button data-a="body-pick" data-id="${i.id}" aria-pressed="${i.id === id}"><small>${i.label}</small><b class="num">${measure(i.id, s.at(-1).value)}</b><small>${s.length > 1 ? `${signed(i.id, Number((s.at(-1).value - s[0].value).toFixed(2)))} desde ${short(s[0].date)}` : `em ${short(s[0].date)}`}</small></button>`;
      }).join('')}</div>
      <details class="card gap"><summary>Todas as medições</summary><ul class="list">${[...list].sort((a, b) => (a.date < b.date ? 1 : -1)).map((m) => `<li><a class="item" href="#/corpo/${m.date}"><span class="grow">${full(m.date)}<small>${MEASURES.filter((x) => m[x.id]).map((x) => `${x.label} ${measure(x.id, m[x.id])}`).join(' · ')}</small></span>${icon('right')}</a></li>`).join('')}</ul></details>
      <section class="card stack"><h2>Exportar medidas do período</h2>${csvSelect()}<button data-a="export-body">${icon('save')}Medidas (CSV)</button></section>`
    : state.body.length ? '<p class="card">Nenhuma medição neste período.</p>' : ''}`;
}

function trendReadout(index) {
  const p = trend[index];
  trend.index = index;
  moveCursor($('#line'), trend, index);
  $('#readout').innerHTML = `<b>${measure(trend.id, p.value)}</b> · ${full(p.date)}${index ? ` · ${signed(trend.id, Number((p.value - trend[index - 1].value).toFixed(2)))} desde a medição anterior` : ''}`;
}

/* ---------- Sugestão de metas ---------- */

const STARTS = [['kcal', 'Calorias (kcal)'], ['protein', 'Proteína (g)'], ['carb', 'Carboidrato (g)'], ['fat', 'Gordura (g)']];
const METHODS = {
  share: () => 'Sem o peso, a energia foi dividida por uma proporção de referência. Informe o peso para calcular a proteína por quilo.',
  weight: (o) => `Proteína: ${fmt(o.perKg, 1)} g por kg de peso.`,
  lean: (o) => `Proteína: ${fmt(o.perLean, 1)} g por kg de massa livre de gordura.`,
  'fixed-energy': () => 'A proteína é a que você informou. As calorias vêm da estimativa do seu gasto.',
  'fixed-share': () => 'A proteína é a que você informou. Sem perfil e peso completos, as calorias vêm de uma proporção de referência.',
};
let suggestion = null;

function goalsView() {
  const weight = latest(state.body, 'weight');
  const fatPct = latest(state.body, 'fatPct');
  return `${back('#/ajustes', 'Ajustes')}<h1>Sugerir metas</h1>
    <form class="card stack" data-form="suggest">
      <label>Objetivo<select name="objective">${options(Object.entries(OBJECTIVES).map(([v, o]) => [v, o.label]), state.profile.objective)}</select></label>
      <div class="two">${numField('weight', 'Peso (kg)', weight?.value)}${numField('fatPct', 'Gordura corporal (%), opcional', fatPct?.value)}</div>
      ${weight ? `<p class="muted"><small>Último peso registrado: ${full(weight.date)}.</small></p>` : ''}
      <div id="energy"></div>
      <div class="two"><label>Começar por<select name="start">${options(STARTS, 'kcal')}</select></label>${numField('value', 'Valor por dia', '')}</div>
      <div id="suggestion" aria-live="polite"></div>
      <button class="primary" id="use-goals" disabled>Usar como minhas metas</button></form>
    <div class="note"><p><b>Ponto de partida para adultos saudáveis, não uma prescrição.</b> Não use em caso de gestação, amamentação, doença renal ou hepática, diabetes, transtorno alimentar ou uso de remédio que mexa com apetite ou glicose. Nesses casos, as metas precisam vir de um profissional.</p></div>
    <details class="card"><summary>Como o cálculo é feito e fontes</summary>
      <ul>${Object.values(OBJECTIVES).map((o) => `<li><b>${o.label}:</b> proteína de ${fmt(o.perKg, 1)} g/kg${o.perLean ? `, ou ${fmt(o.perLean, 1)} g por kg de massa livre de gordura se a gordura corporal for informada` : ''}; gordura em ${fmt(o.share.fat * 100)}% da energia; carboidrato com o restante. ${o.range}.</li>`).join('')}</ul>
      <p>Sem o peso, a divisão é ${Object.values(OBJECTIVES).map((o) => `${o.label.toLowerCase()}: ${MACROS.map((m) => fmt(o.share[m] * 100)).join('/')}`).join('; ')} (% de proteína/carboidrato/gordura).</p>
      <p>Gasto estimado: repouso por Mifflin-St Jeor vezes o nível de atividade. Para perder gordura, 500 kcal a menos, sem passar do mínimo de 1.200 (mulheres) ou 1.500 kcal (homens). Para ganhar massa, 10% a mais. A fórmula erra mais de 10% em parte das pessoas: acompanhe o peso e ajuste.</p>
      <p>Os estudos dão faixas. O valor escolhido dentro de cada faixa é uma decisão deste app.</p>
      <ul class="sources">${SOURCES.map(([what, who, url]) => `<li>${what}: <a href="${url}" target="_blank" rel="noopener">${who}</a></li>`).join('')}</ul></details>`;
}

function updateSuggestion() {
  const form = view.querySelector('[data-form=suggest]');
  if (!form) return;
  const weight = parseNum(form.weight.value) || null;
  const fatPct = parseNum(form.fatPct.value) || null;
  const objective = form.objective.value;
  const show = (html) => { $('#suggestion').innerHTML = html; };
  suggestion = null;
  $('#use-goals').disabled = true;
  const limits = Object.fromEntries(MEASURES.map((m) => [m.id, m]));
  const energy = estimateEnergy(state.profile, weight, objective, today());
  const age = ageOn(state.profile.birthDate, today());
  $('#energy').innerHTML = energy ? `<p>Gasto estimado: <b class="num">${fmt(energy.total)} kcal</b> por dia. Para o objetivo: <b class="num">${fmt(energy.target)} kcal</b>.</p><button type="button" data-a="use-energy" data-kcal="${energy.target}">Começar por ${fmt(energy.target)} kcal</button>`
    : age !== null && age < 18 ? '' : '<p class="muted"><small>Para estimar suas calorias, informe o peso aqui e complete <a href="#/corpo">altura, nascimento, sexo e atividade</a>.</small></p>';
  for (const [id, v] of [['weight', weight], ['fatPct', fatPct]]) {
    if ((form[id].value.trim() && v === null) || (v !== null && (v < limits[id].min || v > limits[id].max))) { show(`<p class="note">${limits[id].label}: confira o valor.</p>`); return; }
  }
  if (form.value.value.trim() && !(parseNum(form.value.value) > 0)) { show('<p class="note">Informe um valor maior que zero.</p>'); return; }
  const s = suggest({ objective, from: form.start.value, value: parseNum(form.value.value), weight, fatPct, profile: state.profile, today: today() });
  if (s.error !== undefined) { show(s.error ? `<p class="note">${s.error}</p>` : '<p class="muted">Informe um valor para ver a divisão.</p>'); return; }
  suggestion = s;
  $('#use-goals').disabled = false;
  show(`<p class="hero"><strong class="num">${fmt(s.kcal)}</strong> kcal por dia</p>${split(s.pct)}
    <div class="macros">${MACROS.map((id) => `<p>${swatch(id)}${NUTRIENT[id].label}<b class="num">${fmt(s[id])} g</b><small>${fmt(s.pct[id] * 100)}%${weight ? ` · ${fmt(s[id] / weight, 1)} g/kg` : ''}</small></p>`).join('')}</div>
    <p class="muted"><small>${METHODS[s.method](OBJECTIVES[objective])} Fibra: pelo menos ${s.fiber} g.</small></p>
    ${s.warnings.map((w) => `<p class="note">${w}</p>`).join('')}`);
}

/* ---------- Ajustes ---------- */

let csvFormat = 'br';
const csvSelect = () => `<label>Formato<select data-csv>${options([['br', 'Planilha em português (; e vírgula)'], ['intl', 'Internacional (, e ponto)']], csvFormat)}</select></label>`;
const exportButtons = (scope) => `${csvSelect()}
  <button data-a="export" data-kind="days" data-scope="${scope}">${icon('save')}Totais por dia (CSV)</button>
  <button data-a="export" data-kind="entries" data-scope="${scope}">${icon('save')}Cada alimento registrado (CSV)</button>`;

const restore = (label) => `<label class="button file">${label}<input type="file" accept=".json,application/json" data-restore></label>`;

function settingsView() {
  const goal = goalOn(state.goals, today());
  const past = [...state.goals].sort((a, b) => (a.from < b.from ? 1 : -1));
  return `<h1>Ajustes</h1>
    <form class="card stack" data-form="goals"><h2>Metas diárias</h2><a class="button" href="#/metas">Sugerir conforme meu objetivo</a>
      <div class="two">${GOAL_KEYS.map((id) => numField(id, `${NUTRIENT[id].label} (${NUTRIENT[id].unit})`, goal?.[id] || '')).join('')}${field('from', 'Valem a partir de', today(), 'type="date" required')}</div>
      <p class="muted"><small id="goal-sum"></small></p><button class="primary">Salvar metas</button>
      ${past.length ? `<details><summary>Histórico de metas</summary><ul class="list">${past.map((g) => `<li class="row"><span class="item grow">${full(g.from)}: ${GOAL_KEYS.filter((id) => g[id]).map((id) => `${NUTRIENT[id].label.toLowerCase()} ${amount(id, g[id])}`).join(', ') || 'sem metas'}</span><button type="button" class="icon-btn" data-a="delete-goal" data-from="${g.from}" aria-label="Excluir meta de ${full(g.from)}">${icon('trash')}</button></li>`).join('')}</ul></details>` : ''}</form>
    <a class="button" href="#/refeicoes">Incluir ou editar refeições</a><p></p>
    <section class="card stack"><h2>Backup</h2><p>Os dados ficam só neste aparelho. Limpar os dados do navegador apaga tudo, então guarde uma cópia fora dele.</p>
      <p>No primeiro registro de cada dia, o app salva sozinho uma cópia em Downloads.</p>
      <p class="muted" data-last>${lastBackupText()}</p>
      <button class="primary" data-a="backup">${icon('save')}Salvar backup (JSON)</button>${restore('Recuperar backup')}</section>
    <section class="card stack"><h2>Exportar tudo para planilha</h2>${exportButtons('all')}</section>
    <section class="card"><h2>Fontes dos dados</h2><p><small>Alimentos: Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição, NEPA/UNICAMP, 2011. Medidas caseiras: POF 2008-2009, IBGE. Produtos industrializados: <a href="https://world.openfoodfacts.org" rel="noopener" target="_blank">Open Food Facts</a>, licença ODbL; só o código ou o nome buscado é enviado a eles. Valores por 100 g de parte comestível.</small></p></section>
    ${noticeCard()}
    <button class="danger" data-a="wipe">${icon('trash')}Apagar todos os dados</button>`;
}

function goalSum() {
  const form = view.querySelector('[data-form=goals]');
  if (!form) return;
  const v = Object.fromEntries(MACROS.map((id) => [id, parseNum(form[id].value) ?? 0]));
  $('#goal-sum').textContent = macroKcal(v) ? `Os macros informados somam ${fmt(macroKcal(v))} kcal.` : 'Deixe em branco o que não quiser acompanhar.';
}

function errorView() {
  return `<h1>Não foi possível ler os dados</h1><p class="note">Nada foi apagado nem alterado. Feche outras abas do app e tente de novo.</p>
    <div class="stack"><button class="primary" data-a="reload">Tentar de novo</button>${db ? `<button data-a="raw">Baixar os dados como estão</button>${restore('Recuperar um backup')}` : ''}</div><p class="muted"><small>${esc(failed)}</small></p>`;
}

/* ---------- Navegação ---------- */

const ROUTES = {
  dia: dayView, buscar: searchView, item: itemView, registro: entryView, alimentos: foodsView, alimento: foodView, receita: recipeView, historico: historyView, ajustes: settingsView, refeicoes: mealsView, corpo: bodyView, metas: goalsView,
};
const TABS = [['dia', 'Dia', 'day'], ['alimentos', 'Alimentos', 'food'], ['historico', 'Histórico', 'chart'], ['corpo', 'Corpo', 'body'], ['ajustes', 'Ajustes', 'gear']];
const TAB_OF = { buscar: 'dia', item: 'dia', registro: 'dia', alimento: 'alimentos', receita: 'alimentos', refeicoes: 'dia', metas: 'ajustes' };

function render({ keepScroll = true } = {}) {
  const [name = 'dia', ...args] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const route = Object.hasOwn(ROUTES, name) ? name : 'dia';
  previewFood = null;
  view.innerHTML = failed ? errorView() : ROUTES[route](...(route === name ? args : []));
  const tab = TAB_OF[route] ?? route;
  $('#nav').innerHTML = TABS.map(([id, label, ic]) => `<a href="#/${id}"${id === tab ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('')
    + (failed ? '' : `<button type="button" data-a="backup" aria-label="Salvar backup">${icon('save')}<span>Backup</span></button>`);
  preview();
  goalSum();
  updateSuggestion();
  if (!keepScroll) scrollTo(0, 0);
  if (route === 'buscar') $('#q')?.focus();
}

/* ---------- Ações ---------- */

const remove = (msg, ops, hash) => {
  if (!confirm(msg)) return;
  commit(ops);
  if (hash) location.replace(hash); else render();
};

const stamp = () => `${today()}-${new Date().toTimeString().slice(0, 5).replace(':', '')}`;

const actions = {
  repeat: ({ from, meal, to }) => copyEntries(from, meal, to),
  'search-online': searchOnline,
  'search-again': runSearch,
  scan: startScan,
  'scan-stop': stopScan,
  // O resultado por nome não traz o peso da porção: completa pelo código e, se falhar, usa o que já veio.
  async 'open-product'({ code }, el) {
    const path = $('#q').dataset.path;
    const ref = `food:off-${code}`;
    el.disabled = true;
    if (!byRef().has(ref)) {
      const complete = await productByCode(code).catch(() => null);
      if (complete) online.set(ref, complete);
    }
    if (el.isConnected) location.hash = `#/item/${path}/${ref}`;
  },
  favorite({ ref }, el) {
    const on = state.favorites.some((f) => f.ref === ref);
    commit(on ? [{ store: 'favorites', del: ref }] : [...keepOnline(ref), { store: 'favorites', put: { ref } }]);
    el.setAttribute('aria-pressed', String(!on));
    toast(on ? 'Removido dos favoritos' : 'Adicionado aos favoritos');
  },
  'delete-entry'({ id }) {
    const e = state.entries.find((x) => x.id === id);
    remove(`Excluir "${e.name}" deste dia?`, [{ store: 'entries', del: id }], `#/dia/${e.date}`);
  },
  'delete-food': ({ id }) => remove('Excluir este alimento? Os registros já feitos continuam no histórico.', [{ store: 'foods', del: id }, { store: 'favorites', del: `food:${id}` }], '#/alimentos'),
  'delete-recipe': ({ id }) => remove('Excluir esta receita? Os registros já feitos continuam no histórico.', [{ store: 'recipes', del: id }, { store: 'favorites', del: `recipe:${id}` }], '#/alimentos'),
  'delete-ingredient'({ id, i }) {
    const r = state.recipes.find((x) => x.id === id);
    commit([{ store: 'recipes', put: { ...r, items: r.items.filter((_, k) => k !== Number(i)) } }]);
    render();
  },
  'delete-goal': ({ from }) => remove('Excluir esta meta?', [{ store: 'goals', del: from }]),
  preset({ v }) { setPreset(v); render(); },
  export({ kind, scope }) {
    const all = scope === 'all';
    const pick = (list) => (all ? list : inRange(list, hist.from, hist.to));
    const f = CSV_FORMATS[csvFormat];
    if (!pick(days()).length) { toast('Não há registros para exportar.'); return; }
    const text = kind === 'days' ? daysCsv(pick(days()), state.goals, f) : entriesCsv(pick(state.entries), meals(), f);
    download(`fitnutri-${kind === 'days' ? 'dias' : 'alimentos'}-${all ? `tudo-${today()}` : `${hist.from}-a-${hist.to}`}.csv`, text, 'text/csv');
  },
  'export-body'() {
    const { from, to } = bodyRange();
    download(`fitnutri-medidas-${from}-a-${to}.csv`, bodyCsv(inRange(state.body, from, to), state.profile.height, CSV_FORMATS[csvFormat]), 'text/csv');
  },
  'meal-move'({ id, by }) {
    const list = shownMeals();
    const at = list.findIndex((m) => m.id === id);
    const [m] = list.splice(at, 1);
    list.splice(at + Number(by), 0, m);
    saveMeals([...list, ...meals().filter((x) => x.hidden)]);
    render();
  },
  'meal-remove'({ id }) {
    const m = mealOf(id);
    const used = usedMeals().has(id);
    if (!confirm(used ? `Ocultar "${m.label}"? Os registros continuam nos dias em que foram feitos.` : `Excluir "${m.label}"?`)) return;
    if (used) saveMeals([...shownMeals().filter((x) => x.id !== id), ...meals().filter((x) => x.hidden), { ...m, hidden: true }]);
    else saveMeals(meals().filter((x) => x.id !== id), id);
    render();
  },
  'meal-show'({ id }) {
    saveMeals([...shownMeals(), { ...mealOf(id), hidden: false }, ...meals().filter((x) => x.hidden && x.id !== id)]);
    render();
  },
  'body-preset'({ v }) { bodyHist.preset = v; render(); },
  'body-pick'({ id }) { bodyHist.id = id; render(); $('#line').scrollIntoView({ block: 'center' }); },
  'delete-body': ({ date }) => remove('Excluir as medidas deste dia?', [{ store: 'body', del: date }], '#/corpo'),
  'use-energy'({ kcal }) {
    const form = view.querySelector('[data-form=suggest]');
    form.start.value = 'kcal';
    form.value.value = kcal;
    updateSuggestion();
  },
  backup() {
    saveBackup();
    toast('Backup enviado para Downloads');
  },
  async raw() { download(`fitnutri-dados-${stamp()}.json`, JSON.stringify(await readRaw(db)), 'application/json'); },
  reload: () => location.reload(),
  async wipe() {
    if (!confirm('Apagar todos os registros, alimentos, receitas, medidas e metas deste aparelho? Não dá para desfazer.')) return;
    await track(replaceAll(db, emptyState()));
    state = emptyState();
    cache = {};
    location.hash = '#/dia';
  },
  update() {
    applying = true;
    reg?.waiting?.postMessage('skipWaiting');
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (el) actions[el.dataset.a](el.dataset, el);
});

const forms = {
  copy: (f) => copyEntries(f.from.value, f.meal.value || null, f.dataset.date),
  add(f) {
    const food = findFood(f.dataset.ref);
    const keep = keepOnline(food.ref);
    const q = readQuantity(f, food);
    if (!q) return 'Informe uma quantidade maior que zero.';
    const t = target(...f.path.value.split('/'));
    if (t.recipe) commit([...keep, { store: 'recipes', put: { ...t.recipe, items: [...t.recipe.items, snapshot(food, q.g)] } }]);
    else commit([...keep, { store: 'entries', put: makeEntry(food, q.g, t.date, t.meal, q.portion) }]);
    toast(`${food.name}: adicionado`);
    location.replace(`#/buscar/${t.path}`);
    return null;
  },
  entry(f) {
    const e = state.entries.find((x) => x.id === f.id.value);
    const q = readQuantity(f, previewFood);
    if (!q) return 'Informe uma quantidade maior que zero.';
    commit([{ store: 'entries', put: { ...e, ...q, date: f.date.value, meal: f.meal.value } }]);
    location.replace(`#/dia/${f.date.value}`);
    return null;
  },
  'new-recipe'(f) {
    const name = f.elements.name.value.trim();
    if (!name) return 'Dê um nome à receita.';
    const id = crypto.randomUUID();
    commit([{ store: 'recipes', put: { id, name, yieldG: 0, servings: 1, items: [] } }]);
    location.hash = `#/receita/${id}`;
    return null;
  },
  recipe(f) {
    const r = state.recipes.find((x) => x.id === f.dataset.id);
    const name = f.elements.name.value.trim();
    const servings = parseNum(f.servings.value);
    const yieldG = f.yieldG.value.trim() ? parseNum(f.yieldG.value) : 0;
    if (!name) return 'Dê um nome à receita.';
    if (!(servings >= 1)) return 'O rendimento deve ser de pelo menos 1 porção.';
    if (yieldG === null) return 'O peso pronto não é um número válido.';
    commit([{ store: 'recipes', put: { ...r, name, servings, yieldG } }]);
    toast('Receita salva');
    render();
    return null;
  },
  food(f) {
    const name = f.elements.name.value.trim();
    const base = parseNum(f.base.value);
    if (!name) return 'Dê um nome ao alimento.';
    if (!(base > 0)) return 'Informe para quantos gramas valem os dados do rótulo.';
    const barcode = f.barcode.value.trim() ? parseBarcode(f.barcode.value) : '';
    if (barcode === null) return 'O código de barras tem algum número errado.';
    const values = {};
    for (const { id, label } of NUTRIENTS) {
      const raw = f[`n-${id}`].value.trim();
      values[id] = raw ? parseNum(raw) : null;
      if (raw && values[id] === null) return `${label}: número inválido.`;
    }
    const portions = [];
    for (let i = 0; f[`pl-${i}`]; i++) {
      const label = f[`pl-${i}`].value.trim();
      const g = parseNum(f[`pg-${i}`].value);
      if (!label && !f[`pg-${i}`].value.trim()) continue;
      if (!label || !(g > 0)) return 'Cada medida precisa de nome e peso.';
      portions.push([label, g]);
    }
    const n = per100(values, base);
    if (MACROS.some((id) => n[id] > 101) || n.kcal > 910) return 'Os valores passam do possível para 100 g. Confira o rótulo e a quantidade de referência.';
    if (energyMismatch(n) && !confirm(`A energia informada não combina com os macros, que somam ${fmt((macroKcal(values)))} kcal. Salvar mesmo assim?`)) return null;
    commit([{ store: 'foods', put: { id: f.dataset.id || crypto.randomUUID(), name, brand: f.brand.value.trim(), barcode, n, portions } }]);
    toast('Alimento salvo');
    // Vindo de um alimento sem dados da TACO, volta direto para a busca.
    if (history.length > Number(f.dataset.steps)) history.go(-Number(f.dataset.steps)); else location.hash = '#/alimentos';
    return null;
  },
  meal(f) {
    const label = f.elements.label.value.trim();
    if (!label) return 'Dê um nome à refeição.';
    if (sameLabel(label)) return 'Já existe uma refeição com esse nome.';
    saveMeals([...shownMeals(), { id: crypto.randomUUID(), label, hidden: false }, ...meals().filter((m) => m.hidden)]);
    toast('Refeição incluída');
    render();
    return null;
  },
  profile(f) {
    const height = f.height.value.trim() ? parseNum(f.height.value) : 0;
    if (height === null || (height && (height < 100 || height > 250))) return 'Informe a altura em centímetros, entre 100 e 250.';
    if (f.birthDate.value && (f.birthDate.value > today() || f.birthDate.value < '1900-01-01')) return 'Confira a data de nascimento.';
    commit([{ meta: 'profile', value: { ...state.profile, height, birthDate: f.birthDate.value, sex: f.sex.value, activity: f.activity.value } }]);
    toast('Perfil salvo');
    render();
    return null;
  },
  body(f) {
    const date = f.date.value;
    const { old } = f.dataset;
    if (!isDate(date) || date > today()) return 'Confira a data.';
    const values = {};
    for (const { id, label, unit, min, max } of MEASURES) {
      const raw = f[id].value.trim();
      if (!raw) continue;
      const v = parseNum(raw);
      if (v === null || v < min || v > max) return `${label}: informe um valor entre ${min} e ${max} ${unit}.`;
      values[id] = v;
    }
    if (!Object.keys(values).length) return 'Preencha pelo menos uma medida.';
    const there = state.body.find((m) => m.date === date);
    if (old && old !== date && there) return 'Já existem medidas nessa data. Edite aquelas ou escolha outra.';
    // Um registro novo no mesmo dia completa o que já existe.
    commit([...(old && old !== date ? [{ store: 'body', del: old }] : []), { store: 'body', put: { ...(old ? {} : there), date, ...values } }]);
    toast('Medidas salvas');
    if (old) location.replace('#/corpo'); else render();
    return null;
  },
  suggest(f) {
    if (!suggestion) return 'Informe um valor para calcular.';
    const { kcal, protein, carb, fat, fiber } = suggestion;
    commit([{ store: 'goals', put: { from: today(), kcal, protein, carb, fat, fiber } }, { meta: 'profile', value: { ...state.profile, objective: f.objective.value } }]);
    toast('Metas salvas, valendo a partir de hoje');
    location.hash = '#/dia';
    return null;
  },
  goals(f) {
    const goal = { from: f.from.value };
    for (const id of GOAL_KEYS) {
      goal[id] = f[id].value.trim() ? parseNum(f[id].value) : 0;
      if (goal[id] === null) return `${NUTRIENT[id].label}: número inválido.`;
    }
    commit([{ store: 'goals', put: goal }]);
    toast('Metas salvas');
    render();
    return null;
  },
};

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const error = forms[e.target.dataset.form]?.(e.target);
  if (error) toast(error);
  else if (state.entries.length) navigator.storage?.persist?.().catch(() => {}); // Pede ao navegador para não descartar os dados.
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'q') runSearch();
  else if (el.matches('[data-preview]')) preview();
  else if (el.closest('[data-form=goals]')) goalSum();
  else if (el.closest('[data-form=suggest]')) updateSuggestion();
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.matches('[data-go]') && isDate(el.value)) location.hash = `#/dia/${el.value}`;
  else if (el.matches('[data-csv]')) csvFormat = el.value;
  else if (el.matches('[data-meal-name]')) {
    const id = el.dataset.mealName;
    const label = el.value.trim();
    if (!label) toast('A refeição precisa de um nome.');
    else if (sameLabel(label, id)) toast('Já existe uma refeição com esse nome.');
    else { saveMeals(meals().map((m) => (m.id === id ? { ...m, label } : m))); toast('Nome salvo'); return; }
    render();
  } else if (el.matches('[data-body]')) {
    if (isDate(el.value)) {
      Object.assign(bodyHist, bodyRange(), { preset: '', [el.dataset.body]: el.value });
      if (bodyHist.from > bodyHist.to) [bodyHist.from, bodyHist.to] = [bodyHist.to, bodyHist.from];
    }
    render();
  }
  else if (el.matches('[data-ingredient]')) {
    const r = state.recipes.find((x) => x.id === el.dataset.id);
    const g = parseNum(el.value);
    if (g > 0) commit([{ store: 'recipes', put: { ...r, items: r.items.map((it, i) => (i === Number(el.dataset.ingredient) ? { ...it, g } : it)) } }]);
    else toast('Informe um peso maior que zero.');
    render();
  } else if (el.matches('[data-hist]')) changeHistory(el.dataset.hist, el.value);
  else if (el.matches('[data-restore]')) await restoreFile(el);
});

function changeHistory(key, value) {
  if (key !== 'nutrient' && !isDate(value)) { render(); return; }
  hist[key] = value;
  if (key === 'from' || key === 'to') {
    hist.preset = '';
    if (hist.from > hist.to) [hist.from, hist.to] = [hist.to, hist.from];
    resetCompare();
  }
  if (hist.cmpFrom > hist.cmpTo) [hist.cmpFrom, hist.cmpTo] = [hist.cmpTo, hist.cmpFrom];
  render();
}

async function restoreFile(el) {
  const [file] = el.files;
  el.value = '';
  if (!file) return;
  try {
    const next = parseBackup(await file.text());
    if (!confirm(`Este backup tem ${next.entries.length} registros e substitui os dados atuais (${state.entries.length} registros). Continuar?`)) return;
    await track(replaceAll(db, next));
    state = next;
    cache = {};
    failed = null;
    toast('Backup recuperado');
    render();
  } catch (err) {
    toast(err.message || 'Não foi possível ler o arquivo');
  }
}

document.addEventListener('toggle', (e) => { if (e.target.matches?.('[data-compare]')) hist.compare = e.target.open; }, true);
for (const type of ['pointerdown', 'pointermove']) {
  document.addEventListener(type, (e) => {
    const svg = e.target.closest?.('#bars');
    if (svg) readout(barAt(svg, e.clientX, chart.list.length));
    const lineSvg = e.target.closest?.('#line');
    if (lineSvg) trendReadout(pointAt(lineSvg, e.clientX, trend));
  });
}
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'q' && e.key === 'Enter') { // "Buscar" no teclado do celular.
    if (looksLikeBarcode(e.target.value)) e.target.blur();
    else if (e.target.value.trim().length > 2) { e.target.blur(); searchOnline(); }
    return;
  }
  if (!['bars', 'line'].includes(e.target.id) || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  if (e.target.id === 'line') {
    trendReadout(Math.max(0, Math.min(trend.length - 1, (trend.index ?? (e.key === 'ArrowLeft' ? trend.length : -1)) + (e.key === 'ArrowLeft' ? -1 : 1))));
    return;
  }
  const at = chart.at ?? (e.key === 'ArrowLeft' ? chart.list.length : -1);
  readout(Math.max(0, Math.min(chart.list.length - 1, at + (e.key === 'ArrowLeft' ? -1 : 1))));
});

window.addEventListener('hashchange', () => { stopScan(); render({ keepScroll: false }); });
$('#scan').addEventListener('close', stopScan);

/* ---------- Abertura e atualização ---------- */

let reg = null;
let applying = false;
let openedOn = today();

// No Android o app volta do fundo sem recarregar: o dia pode ter mudado e pode haver versão nova.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { stopScan(); return; }
  reg?.update().catch(() => {});
  if (openedOn === today()) return;
  openedOn = today();
  if (/^(#\/dia)?$/.test(location.hash)) render();
});

async function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const show = () => { $('#update').hidden = !(reg.waiting && navigator.serviceWorker.controller); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (applying) location.reload(); });
  try {
    reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  } catch {
    return; // Sem service worker o app funciona, só não abre offline.
  }
  reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', show));
  show();
}

async function boot() {
  try {
    const response = await fetch('./taco.json');
    if (!response.ok) throw new Error(`Tabela de alimentos: erro ${response.status}`);
    taco = parseTaco(await response.json());
    db = await openDb();
    state = await readState(db);
  } catch (err) {
    failed = String(err?.message || err);
  }
  render();
  document.documentElement.dataset.ready = '1';
  setupUpdates();
}

boot();
