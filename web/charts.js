// Gráficos em SVG, sem biblioteca e sem estilo embutido (a política de segurança da página não permite).
import { MACROS, niceMax } from './logic.js';

const cls = (id) => (id === 'kcal' || MACROS.includes(id) ? `f-${id}` : 'f-other');

export function progress(id, value, goal) {
  const w = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return `<svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="track" width="100" height="8"/><rect class="${cls(id)}" width="${w.toFixed(1)}" height="8"/></svg>`;
}

// Participação de cada macro na energia. "parts" soma 1.
export function split(parts) {
  let x = 0;
  const rects = MACROS.map((id) => {
    const w = parts[id] * 300;
    const r = `<rect class="${cls(id)}" x="${x.toFixed(1)}" width="${Math.max(0, w - 2).toFixed(1)}" height="14"/>`;
    x += w;
    return r;
  }).join('');
  return `<svg class="chart" viewBox="0 0 300 14" aria-hidden="true">${rects}</svg>`;
}

const W = 340;
const H = 190;
const BOX = { left: 40, right: 4, top: 10, bottom: 24 };

// list: [{ value|null, goal|null }]. Barra ausente significa período sem registro.
export function bars(id, list, { fmt, label, title }) {
  const innerW = W - BOX.left - BOX.right;
  const innerH = H - BOX.top - BOX.bottom;
  const max = niceMax(Math.max(0, ...list.map((b) => Math.max(b.value ?? 0, b.goal ?? 0))));
  const y = (v) => BOX.top + innerH * (1 - v / max);
  const step = innerW / list.length;
  const gap = step > 6 ? 2 : step * 0.2;
  const w = Math.min(24, step - gap);
  const base = y(0);
  const grid = [0, 0.5, 1].map((k) => `<line class="grid" x1="${BOX.left}" x2="${W - BOX.right}" y1="${y(max * k)}" y2="${y(max * k)}"/><text x="${BOX.left - 5}" y="${y(max * k) + 4}" text-anchor="end">${fmt(max * k)}</text>`).join('');
  const marks = list.map((b, i) => {
    if (!b.value) return '';
    const x = BOX.left + step * i + (step - w) / 2;
    const top = y(b.value);
    const r = Math.min(4, w / 2, base - top);
    return `<path class="${cls(id)}" data-i="${i}" d="M${x.toFixed(1)} ${base}V${(top + r).toFixed(1)}q0 ${-r} ${r} ${-r}h${(w - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${base}z"/>`;
  }).join('');
  let goal = '';
  let pen = false;
  list.forEach((b, i) => {
    if (!b.goal) { pen = false; return; }
    const x1 = (BOX.left + step * i).toFixed(1);
    goal += `${pen ? 'L' : 'M'}${x1} ${y(b.goal).toFixed(1)}H${(BOX.left + step * (i + 1)).toFixed(1)}`;
    pen = true;
  });
  const ticks = [...new Set([0, Math.floor((list.length - 1) / 2), list.length - 1])]
    .map((i, k, all) => {
      const anchor = all.length === 1 ? 'middle' : k === 0 ? 'start' : k === all.length - 1 ? 'end' : 'middle';
      const x = anchor === 'start' ? BOX.left : anchor === 'end' ? W - BOX.right : BOX.left + step * (i + 0.5);
      return `<text x="${x}" y="${H - 6}" text-anchor="${anchor}">${label(list[i])}</text>`;
    }).join('');
  return `<svg class="chart" id="bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}" tabindex="0">${grid}${marks}${goal ? `<path class="goal" d="${goal}"/>` : ''}${ticks}</svg>`;
}

// Evolução de uma medida. O eixo não começa em zero: numa linha o que importa é a variação.
export function line(points, { fmt, label, title }) {
  const values = points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const raw = Math.max((hi - lo) / 3, hi * 0.005, 0.01);
  const p10 = 10 ** Math.floor(Math.log10(raw));
  const tick = [1, 2, 5, 10].map((m) => m * p10).find((s) => s >= raw * 0.999);
  const min = Math.max(0, Math.floor(lo / tick) * tick);
  const max = Math.max(min + tick, Math.ceil(hi / tick) * tick);
  const y = (v) => BOX.top + (H - BOX.top - BOX.bottom) * (1 - (v - min) / (max - min));
  const grid = Array.from({ length: Math.round((max - min) / tick) + 1 }, (_, i) => min + i * tick)
    .map((v) => `<line class="grid" x1="${BOX.left}" x2="${W - BOX.right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${BOX.left - 5}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${fmt(v)}</text>`).join('');
  const at = points.map((p) => [lineX(points, p), y(p.value)].map((v) => v.toFixed(1)));
  const dots = at.map(([x, cy], i) => (points.length <= 40 || i === points.length - 1 ? `<circle data-i="${i}" class="dot" cx="${x}" cy="${cy}" r="4"/>` : '')).join('');
  const ends = points.length === 1 ? `<text x="${at[0][0]}" y="${H - 6}" text-anchor="middle">${label(points[0])}</text>`
    : `<text x="${BOX.left}" y="${H - 6}">${label(points[0])}</text><text x="${W - BOX.right}" y="${H - 6}" text-anchor="end">${label(points.at(-1))}</text>`;
  return `<svg class="chart" id="line" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}" tabindex="0">${grid}<path class="trend" d="M${at.map((a) => a.join(' ')).join('L')}"/>${dots}<line id="cursor" class="cursor" y1="${BOX.top}" y2="${H - BOX.bottom}" visibility="hidden"/>${ends}</svg>`;
}

// A distância entre os pontos respeita o tempo entre as medições.
export function lineX(points, p) {
  const t = (d) => Date.parse(`${d}T12:00:00Z`);
  const from = t(points[0].date);
  const span = t(points.at(-1).date) - from;
  const inner = W - BOX.left - BOX.right - 12;
  return BOX.left + 6 + (span ? ((t(p.date) - from) / span) * inner : inner / 2);
}

export function pointAt(svg, clientX, points) {
  const box = svg.getBoundingClientRect();
  const x = ((clientX - box.left) / box.width) * W;
  const dist = points.map((p) => Math.abs(lineX(points, p) - x));
  return dist.indexOf(Math.min(...dist));
}

export function moveCursor(svg, points, index) {
  const cursor = svg.querySelector('#cursor');
  const x = lineX(points, points[index]).toFixed(1);
  cursor.setAttribute('x1', x);
  cursor.setAttribute('x2', x);
  cursor.setAttribute('visibility', 'visible');
}

export function barAt(svg, clientX, count) {
  const box = svg.getBoundingClientRect();
  const x = ((clientX - box.left) / box.width) * W;
  return Math.max(0, Math.min(count - 1, Math.floor(((x - BOX.left) / (W - BOX.left - BOX.right)) * count)));
}

export function highlight(svg, index) {
  for (const mark of svg.querySelectorAll('[data-i]')) mark.classList.toggle('dim', index !== null && Number(mark.dataset.i) !== index);
}
