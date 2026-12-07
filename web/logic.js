// Regras puras: sem tela, sem banco e sem rede.
import { ACTIVITIES, INDICATORS, MEASURES, OBJECTIVES, SEXES, emptyProfile, valueOf } from './body.js';

export const NUTRIENTS = [
  { id: 'kcal', label: 'Energia', unit: 'kcal', digits: 0 },
  { id: 'protein', label: 'Proteína', unit: 'g', digits: 1 },
  { id: 'carb', label: 'Carboidrato', unit: 'g', digits: 1 },
  { id: 'fat', label: 'Gordura', unit: 'g', digits: 1 },
  { id: 'fiber', label: 'Fibra', unit: 'g', digits: 1 },
  { id: 'satfat', label: 'Gordura saturada', unit: 'g', digits: 1 },
  { id: 'sodium', label: 'Sódio', unit: 'mg', digits: 0 },
  { id: 'chol', label: 'Colesterol', unit: 'mg', digits: 0 },
  { id: 'calcium', label: 'Cálcio', unit: 'mg', digits: 0 },
  { id: 'iron', label: 'Ferro', unit: 'mg', digits: 1 },
  { id: 'potassium', label: 'Potássio', unit: 'mg', digits: 0 },
  { id: 'magnesium', label: 'Magnésio', unit: 'mg', digits: 0 },
  { id: 'zinc', label: 'Zinco', unit: 'mg', digits: 1 },
  { id: 'vitc', label: 'Vitamina C', unit: 'mg', digits: 1 },
];
export const NUTRIENT = Object.fromEntries(NUTRIENTS.map((n) => [n.id, n]));
export const MACROS = ['protein', 'carb', 'fat'];
export const GOAL_KEYS = ['kcal', 'protein', 'carb', 'fat', 'fiber'];
export const DEFAULT_MEALS = [
  { id: 'cafe', label: 'Café da manhã' },
  { id: 'almoco', label: 'Almoço' },
  { id: 'lanche', label: 'Lanche' },
  { id: 'jantar', label: 'Jantar' },
  { id: 'ceia', label: 'Ceia' },
];

// Refeições em ordem, com as padrão enquanto a pessoa não personaliza. Uma refeição ocultada ou
// desconhecida que tenha registros continua na lista: nenhum registro some da tela.
export function mealList(saved, entries = []) {
  const list = (saved.length ? [...saved].sort((a, b) => a.order - b.order) : DEFAULT_MEALS.map((m, order) => ({ ...m, order, hidden: false })));
  const known = new Set(list.map((m) => m.id));
  for (const { meal } of entries) {
    if (known.has(meal)) continue;
    known.add(meal);
    list.push({ ...(DEFAULT_MEALS.find((m) => m.id === meal) ?? { id: meal, label: 'Outra refeição' }), order: list.length, hidden: true });
  }
  return list;
}

/* ---------- Datas ---------- */

const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
export const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && toISO(fromISO(v)) === v;
export function addDays(iso, n) {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export const daysBetween = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);

/* ---------- Números ---------- */

// Aceita "12,5", "12.5" e "1.234,5". Devolve null quando não é um número válido e positivo.
export function parseNum(text) {
  let t = String(text ?? '').trim();
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return null;
  return Number(t);
}
const round = (v, digits) => Number(v.toFixed(digits));

/* ---------- Alimentos ---------- */

export function parseTaco(raw) {
  return raw.foods.map(([id, name, category, values]) => ({
    ref: `taco:${id}`,
    kind: 'taco',
    name,
    category: raw.categories[category],
    n: Object.fromEntries(raw.nutrients.map((key, i) => [key, values[i]])),
    partial: [],
    portions: raw.measures[id] ?? [],
    alias: raw.aliases[id] ?? '',
  }));
}

export const ownFood = (f) => ({
  ref: `food:${f.id}`, kind: 'food', name: f.name, brand: f.brand, barcode: f.barcode, n: f.n, partial: [], portions: f.portions,
});

// Soma itens { g, n (por 100 g), partial }. Dado ausente não vira zero em silêncio: o nutriente sai em "partial".
export function sumItems(items) {
  const total = Object.fromEntries(NUTRIENTS.map(({ id }) => [id, 0]));
  const partial = new Set();
  for (const item of items) {
    for (const { id } of NUTRIENTS) {
      const v = item.n[id];
      if (v === null || v === undefined) partial.add(id);
      else total[id] += (v * item.g) / 100;
    }
    for (const id of item.partial ?? []) partial.add(id);
  }
  return { total, partial };
}

export function recipeFood(r) {
  const raw = r.items.reduce((s, i) => s + i.g, 0);
  const weight = r.yieldG || raw;
  const { total, partial } = sumItems(r.items);
  const n = Object.fromEntries(NUTRIENTS.map(({ id }) => [id, weight ? round((total[id] * 100) / weight, 4) : null]));
  const portions = weight ? [[r.servings > 1 ? 'porção' : 'receita inteira', round(weight / (r.servings || 1), 1)]] : [];
  return { ref: `recipe:${r.id}`, kind: 'recipe', name: r.name, n, partial: [...partial], portions, weight };
}

// Converte os valores do rótulo (por porção) para 100 g.
export const per100 = (values, base) => Object.fromEntries(
  NUTRIENTS.map(({ id }) => [id, values[id] === null || values[id] === undefined ? null : round((values[id] * 100) / base, 4)]),
);

// Diferença grande entre a energia e a soma dos macros costuma ser erro de digitação.
export function energyMismatch(n) {
  if ([n.kcal, n.protein, n.carb, n.fat].some((v) => v === null || v === undefined)) return false; // Sem todos os dados não há o que comparar.
  const est = 4 * n.protein + 4 * n.carb + 9 * n.fat;
  return Math.abs(est - n.kcal) > Math.max(30, 0.3 * Math.max(est, n.kcal));
}

/* ---------- Código de barras e Open Food Facts ---------- */

// Devolve o código em formato único (EAN-8 ou EAN-13/14) ou null se o dígito verificador não bater.
export function parseBarcode(text) {
  const t = String(text).replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12,14})$/.test(t)) return null;
  const sum = [...t.slice(0, -1)].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0);
  if ((10 - (sum % 10)) % 10 !== Number(t.at(-1)) || /^0+$/.test(t)) return null;
  if (t.length === 12) return `0${t}`;
  return t.length === 14 && t[0] === '0' ? t.slice(1) : t;
}
export const looksLikeBarcode = (text) => /^\d[\d\s-]*$/.test(text.trim()) && text.replace(/\D/g, '').length >= 6;

const OFF_KEYS = {
  protein: 'proteins', carb: 'carbohydrates', fat: 'fat', fiber: 'fiber', satfat: 'saturated-fat', sodium: 'sodium', chol: 'cholesterol',
  calcium: 'calcium', iron: 'iron', potassium: 'potassium', magnesium: 'magnesium', zinc: 'zinc', vitc: 'vitamin-c',
};

// Dados colaborativos: confere tudo, e o que for impossível vira dado ausente.
export function parseProduct(p) {
  const code = parseBarcode(p?.code ?? '');
  const name = String(p?.product_name_pt || p?.product_name || '').trim().slice(0, 120);
  if (!code || !name) return null;
  const value = (key) => {
    const raw = p.nutriments?.[`${key}_100g`];
    const v = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
    return Number.isFinite(v) && v >= 0 ? v : null;
  };
  const n = Object.fromEntries(NUTRIENTS.map(({ id }) => [id, null])); // Mesma ordem dos outros alimentos.
  for (const [id, key] of Object.entries(OFF_KEYS)) {
    let v = value(key);
    if (id === 'sodium' && v === null && value('salt') !== null) v = value('salt') / 2.5;
    if (v !== null && v > 100) v = null; // Nada passa de 100 g em 100 g.
    n[id] = v === null ? null : round(NUTRIENT[id].unit === 'mg' ? v * 1000 : v, 4); // Lá tudo vem em gramas.
  }
  const kj = value('energy');
  const kcal = value('energy-kcal') ?? (kj === null ? null : kj / 4.184);
  n.kcal = kcal === null || kcal > 910 ? null : round(kcal, 2);
  const portions = [['porção', p.serving_quantity, p.serving_quantity_unit], ['embalagem', p.product_quantity, p.product_quantity_unit]]
    .filter(([, q, unit]) => Number(q) > 0 && Number(q) <= 5000 && ['g', 'ml', undefined, null, ''].includes(unit)).map(([label, q]) => [label, round(Number(q), 2)]);
  const brands = (Array.isArray(p.brands) ? p.brands : String(p.brands ?? '').split(','))
    .map((b) => String(b).replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').trim()).filter(Boolean);
  const brand = brands.length ? (brands[0][0].toUpperCase() + brands[0].slice(1)).slice(0, 60) : '';
  return { id: `off-${code}`, name, brand, barcode: code, n, portions };
}

/* ---------- Busca ---------- */

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'em', 'e', 'a', 'o']);
export const normalize = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s) => normalize(s).split(/[^a-z0-9%]+/).filter(Boolean);
// Iguala plural e gênero: "ovos" e "ovo", "grelhado" e "grelhada".
const stem = (w) => (w.length > 3 ? w.replace(/(os|as|es|s|o|a)$/, '') : w);

export const indexFoods = (foods) => foods.map((food) => {
  const name = words(`${food.name} ${food.brand ?? ''}`);
  return { food, name, all: [...name, ...words(food.alias ?? '')] };
});

// Todas as palavras precisam aparecer, em qualquer ordem. "usage" põe na frente o que a pessoa mais come.
export function search(index, query, usage = new Map(), limit = 40) {
  let terms = words(query);
  const strong = terms.filter((t) => !STOP.has(t));
  if (strong.length) terms = strong;
  if (!terms.length) return [];
  const found = [];
  for (const { food, name, all } of index) {
    let score = 0;
    let ok = true;
    for (const term of terms) {
      const s = stem(term);
      const at = all.findIndex((w) => w.startsWith(s));
      if (at < 0) { ok = false; break; }
      score += 10 - Math.min(at, 8);
      if (stem(all[at]) === s) score += 4;
    }
    if (!ok) continue;
    score -= name.length * 0.3;
    if (food.kind !== 'taco') score += 3;
    score += Math.min(usage.get(food.ref)?.count ?? 0, 10) * 1.5;
    found.push({ food, score });
  }
  return found.sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name, 'pt-BR')).slice(0, limit).map((f) => f.food);
}

/* ---------- Metas ---------- */

// Cada meta vale a partir de uma data, então mudar a meta não altera a leitura do passado.
export function goalOn(goals, date) {
  let best = null;
  for (const g of goals) if (g.from <= date && (!best || g.from > best.from)) best = g;
  return best;
}
export const macroKcal = (n) => 4 * (n.protein ?? 0) + 4 * (n.carb ?? 0) + 9 * (n.fat ?? 0);

/* ---------- Histórico ---------- */

export function dailyTotals(entries) {
  const byDate = new Map();
  for (const e of entries) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  return [...byDate].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, list]) => ({ date, count: list.length, ...sumItems(list) }));
}

export const inRange = (list, from, to) => list.filter((x) => x.date >= from && x.date <= to);

// Média por dia com registro. Dias sem registro não contam como zero, e o dia em andamento fica de fora.
export function periodStats(days, from, to, today, goals = []) {
  const logged = inRange(days, from, to);
  const closed = logged.filter((d) => d.date !== today);
  const used = closed.length ? closed : logged;
  const avg = {};
  const partial = new Set();
  for (const { id } of NUTRIENTS) {
    avg[id] = used.length ? used.reduce((s, d) => s + d.total[id], 0) / used.length : null;
    if (used.some((d) => d.partial.has(id))) partial.add(id);
  }
  const goal = {};
  for (const id of GOAL_KEYS) {
    const list = used.map((d) => goalOn(goals, d.date)?.[id]).filter((v) => v > 0);
    goal[id] = list.length ? list.reduce((s, v) => s + v, 0) / list.length : null;
  }
  return {
    avg, partial, goal, used: used.length, total: daysBetween(from, to) + 1, skippedToday: used !== logged && closed.length < logged.length,
  };
}

export const previousPeriod = (from, to) => ({ from: addDays(from, -(daysBetween(from, to) + 1)), to: addDays(from, -1) });

// Agrupa os dias para o gráfico: diário até 92 dias, semanal até 2 anos, mensal depois disso.
export function buckets(days, from, to, id, goals = []) {
  const span = daysBetween(from, to) + 1;
  const unit = span <= 92 ? 'day' : span <= 731 ? 'week' : 'month';
  const byDate = new Map(days.map((d) => [d.date, d]));
  const out = [];
  for (let start = from; start <= to;) {
    let end = start;
    if (unit === 'week') end = addDays(start, 6 - ((fromISO(start).getDay() + 6) % 7));
    if (unit === 'month') {
      const d = fromISO(start);
      end = toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
    }
    if (end > to) end = to;
    let sum = 0;
    let count = 0;
    let goalSum = 0;
    let goalCount = 0;
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const day = byDate.get(d);
      if (day) { sum += day.total[id]; count++; }
      const g = goalOn(goals, d)?.[id];
      if (g > 0) { goalSum += g; goalCount++; }
    }
    out.push({ from: start, to: end, value: count ? sum / count : null, days: count, goal: goalCount ? goalSum / goalCount : null });
    start = addDays(end, 1);
  }
  return { unit, list: out };
}

export function topFoods(entries, id, limit = 10) {
  const map = new Map();
  let total = 0;
  for (const e of entries) {
    const v = ((e.n[id] ?? 0) * e.g) / 100;
    total += v;
    const cur = map.get(e.ref) ?? { name: e.name, value: 0, times: 0 };
    cur.name = e.name;
    cur.value += v;
    cur.times++;
    map.set(e.ref, cur);
  }
  return [...map.values()].filter((f) => f.value > 0).sort((a, b) => b.value - a.value).slice(0, limit)
    .map((f) => ({ ...f, share: f.value / total }));
}

// Escala "redonda" para o eixo do gráfico.
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((m) => m * p).find((m) => m >= v * 0.9999);
}

/* ---------- CSV ---------- */

export const CSV_FORMATS = { br: { sep: ';', dec: ',' }, intl: { sep: ',', dec: '.' } };

function csv(rows, { sep, dec }) {
  const cell = (v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(round(v, 3)).replace('.', dec);
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // Impede que a planilha execute o texto como fórmula.
    return s.includes(sep) || /["\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // A marca no início faz o Excel reconhecer os acentos.
  return `﻿${rows.map((r) => r.map(cell).join(sep)).join('\r\n')}\r\n`;
}

const heads = NUTRIENTS.map((n) => `${n.label} (${n.unit})`);
const SOURCES = { taco: 'TACO', food: 'Alimento próprio', recipe: 'Receita' };

export function entriesCsv(entries, meals, format) {
  const order = new Map(meals.map((m, i) => [m.id, i]));
  const label = new Map(meals.map((m) => [m.id, m.label]));
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : order.get(a.meal) - order.get(b.meal) || (a.at < b.at ? -1 : 1)));
  return csv([
    ['Data', 'Refeição', 'Alimento', 'Origem', 'Quantidade (g)', ...heads, 'Dados incompletos'],
    ...sorted.map((e) => [
      e.date, label.get(e.meal), e.name, SOURCES[e.ref.split(':')[0]], e.g,
      ...NUTRIENTS.map(({ id }) => (typeof e.n[id] === 'number' ? (e.n[id] * e.g) / 100 : null)),
      (e.partial ?? []).map((id) => NUTRIENT[id].label).join(', '),
    ]),
  ], format);
}

export function daysCsv(days, goals, format) {
  return csv([
    ['Data', 'Registros', ...heads, ...GOAL_KEYS.map((id) => `Meta: ${NUTRIENT[id].label} (${NUTRIENT[id].unit})`), 'Dados incompletos'],
    ...days.map((d) => {
      const goal = goalOn(goals, d.date);
      return [
        d.date, d.count, ...NUTRIENTS.map(({ id }) => d.total[id]), ...GOAL_KEYS.map((id) => goal?.[id] ?? null),
        [...d.partial].map((id) => NUTRIENT[id].label).join(', '),
      ];
    }),
  ], format);
}

export function bodyCsv(body, height, format) {
  return csv([
    ['Data', ...INDICATORS.map((i) => (i.unit ? `${i.label} (${i.unit})` : i.label))],
    ...[...body].sort((a, b) => (a.date < b.date ? -1 : 1)).map((m) => [m.date, ...INDICATORS.map((i) => valueOf(i.id, m, height))]),
  ], format);
}

/* ---------- Estado e backup ---------- */

export const emptyState = () => ({ app: 'fitnutri', version: 2, lastBackup: null, profile: emptyProfile(), goals: [], foods: [], recipes: [], favorites: [], entries: [], meals: [], body: [] });

const bad = () => { throw new Error('Arquivo de backup inválido'); };
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v, max = 200) => (typeof v === 'string' && v.length <= max ? v : bad());
const filled = (v) => (text(v).trim() ? v : bad());
const num = (v, min = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= min ? v : bad());
const grams = (v) => (num(v) > 0 ? v : bad());
const idOf = (v) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : bad());
const refOf = (v) => (typeof v === 'string' && /^(taco|food|recipe):[\w-]{1,64}$/.test(v) ? v : bad());
const dateOf = (v) => (isDate(v) ? v : bad());
const arr = (v) => (Array.isArray(v) ? v : bad());
const obj = (v) => (isObj(v) ? v : bad());
const nutrients = (v) => Object.fromEntries(NUTRIENTS.map(({ id }) => [id, obj(v)[id] === null || v[id] === undefined ? null : num(v[id])]));
const partialOf = (v) => arr(v ?? []).filter((id) => Object.hasOwn(NUTRIENT, id));

// Cada função copia só os campos conhecidos: um backup é dado externo.
export const clean = {
  goals: (g) => ({ from: dateOf(obj(g).from), ...Object.fromEntries(GOAL_KEYS.map((id) => [id, num(g[id] ?? 0)])) }),
  foods: (f) => ({
    id: idOf(obj(f).id), name: filled(f.name), brand: text(f.brand ?? ''), barcode: f.barcode ? parseBarcode(text(f.barcode)) ?? bad() : '', n: nutrients(f.n),
    portions: arr(f.portions ?? []).map((p) => [filled(arr(p)[0]), grams(p[1])]),
  }),
  recipes: (r) => ({
    id: idOf(obj(r).id), name: filled(r.name), yieldG: num(r.yieldG ?? 0), servings: num(r.servings ?? 1, 1),
    items: arr(r.items).map((i) => ({ ref: refOf(obj(i).ref), name: filled(i.name), g: grams(i.g), n: nutrients(i.n), partial: partialOf(i.partial) })),
  }),
  favorites: (f) => ({ ref: refOf(obj(f).ref) }),
  entries: (e) => ({
    id: idOf(obj(e).id), date: dateOf(e.date), meal: idOf(e.meal), ref: refOf(e.ref), name: filled(e.name),
    g: grams(e.g), n: nutrients(e.n), partial: partialOf(e.partial),
    portion: isObj(e.portion) ? { label: filled(e.portion.label), qty: grams(e.portion.qty) } : null,
    at: text(e.at ?? '', 40),
  }),
  meals: (m) => ({ id: idOf(obj(m).id), label: filled(text(m.label, 40)), order: num(m.order), hidden: m.hidden === true }),
  body: (m) => {
    const out = { date: dateOf(obj(m).date) };
    for (const { id, min, max } of MEASURES) if (m[id] !== undefined && m[id] !== null) out[id] = num(m[id], min) <= max ? m[id] : bad();
    return Object.keys(out).length > 1 ? out : bad();
  },
};
const oneOf = (v, list) => (list.includes(v) ? v : bad());
export const cleanProfile = (p) => (p === undefined || p === null ? emptyProfile() : {
  sex: oneOf(obj(p).sex, SEXES.map(([v]) => v)), birthDate: p.birthDate === '' ? '' : dateOf(p.birthDate), height: num(p.height) <= 250 ? p.height : bad(),
  activity: oneOf(p.activity, ACTIVITIES.map(([v]) => v)), objective: oneOf(p.objective, Object.keys(OBJECTIVES)),
});
export const KEY = { goals: 'from', foods: 'id', recipes: 'id', favorites: 'ref', entries: 'id', meals: 'id', body: 'date' };
export const LISTS = Object.keys(KEY);

export function parseBackup(raw) {
  let o;
  try { o = JSON.parse(raw); } catch { bad(); }
  if (!isObj(o) || o.app !== 'fitnutri') bad();
  if (![1, 2].includes(o.version)) throw new Error('Este backup foi feito por outra versão do app');
  const state = emptyState();
  if (typeof o.lastBackup === 'string') state.lastBackup = o.lastBackup;
  state.profile = cleanProfile(o.profile);
  for (const list of LISTS) {
    // A versão 1 não tinha refeições próprias nem medidas.
    state[list] = arr(o.version === 1 && ['meals', 'body'].includes(list) ? [] : o[list]).map(clean[list]);
    if (new Set(state[list].map((x) => x[KEY[list]])).size !== state[list].length) bad();
  }
  return state;
}
