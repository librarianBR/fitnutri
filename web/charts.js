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

export function barAt(svg, clientX, count) {
  const box = svg.getBoundingClientRect();
  const x = ((clientX - box.left) / box.width) * W;
  return Math.max(0, Math.min(count - 1, Math.floor(((x - BOX.left) / (W - BOX.left - BOX.right)) * count)));
}

export function highlight(svg, index) {
  for (const mark of svg.querySelectorAll('[data-i]')) mark.classList.toggle('dim', index !== null && Number(mark.dataset.i) !== index);
}
