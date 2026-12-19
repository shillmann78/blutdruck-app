// Verlaufsdiagramm als SVG-Text. Farben kommen aus CSS-Variablen,
// damit es im Hell- und Dunkelmodus und im Druck passt.

import { parseTs } from './bp.js';

const fmtDay = (d) => `${d.getDate()}.${d.getMonth() + 1}.`;

export function chartSVG(readings, { days, target, width = 340, height = 210, now = new Date() } = {}) {
  const padL = 34, padR = 10, padT = 12, padB = 26;
  const w = width - padL - padR;
  const h = height - padT - padB;
  const end = new Date(now);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const span = Math.max(end - start, 1);
  const pts = [...readings].sort((a, b) => a.ts.localeCompare(b.ts));

  const values = pts.flatMap((r) => [r.sys, r.dia]).concat([target.sys, target.dia]);
  let lo = Math.floor((Math.min(...values) - 10) / 20) * 20;
  let hi = Math.ceil((Math.max(...values) + 10) / 20) * 20;
  lo = Math.max(lo, 40);
  hi = Math.min(Math.max(hi, lo + 60), 220);
  const x = (r) => padL + ((parseTs(r.ts) - start) / span) * w;
  const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * h;

  const grid = [];
  for (let v = lo; v <= hi; v += 20) {
    grid.push(`<line x1="${padL}" x2="${padL + w}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="c-grid"/>`);
    grid.push(`<text x="${padL - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="c-label">${v}</text>`);
  }
  const ticks = [start, new Date(start.getTime() + span / 2), end].map((d, i) => {
    const tx = padL + (i / 2) * w;
    const anchor = i === 0 ? 'start' : i === 2 ? 'end' : 'middle';
    return `<text x="${tx.toFixed(1)}" y="${height - 6}" text-anchor="${anchor}" class="c-label">${fmtDay(d)}</text>`;
  });
  const targetLines = [
    `<line x1="${padL}" x2="${padL + w}" y1="${y(target.sys).toFixed(1)}" y2="${y(target.sys).toFixed(1)}" class="c-target"/>`,
    `<line x1="${padL}" x2="${padL + w}" y1="${y(target.dia).toFixed(1)}" y2="${y(target.dia).toFixed(1)}" class="c-target"/>`,
  ];
  const line = (k, cls) => pts.length > 1
    ? `<polyline points="${pts.map((r) => `${x(r).toFixed(1)},${y(r[k]).toFixed(1)}`).join(' ')}" class="${cls}"/>`
    : '';
  const r = pts.length > 60 ? 1.8 : 3;
  const dots = (k, cls) => pts.map((p) => `<circle cx="${x(p).toFixed(1)}" cy="${y(p[k]).toFixed(1)}" r="${r}" class="${cls}"/>`).join('');
  const empty = pts.length ? '' : `<text x="${padL + w / 2}" y="${padT + h / 2}" text-anchor="middle" class="c-label">Keine Messungen in diesem Zeitraum</text>`;

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Verlauf von Ober- und Unterwert, ${pts.length} Messungen, Zielwerte ${target.sys} und ${target.dia}">
${grid.join('')}${targetLines.join('')}${ticks.join('')}
${line('sys', 'c-sys')}${line('dia', 'c-dia')}${dots('sys', 'c-sys-dot')}${dots('dia', 'c-dia-dot')}${empty}
</svg>`;
}
