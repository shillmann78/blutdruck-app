import {
  classify, reason, diagnosis, distribution, AMPEL, pulseNote, pulsePressure, meanArterialPressure, sevenDay, assessmentText,
  inRange, mean, partOfDay, shareInTarget, seriesMean, validate, parseTs, toTs,
} from './bp.js';
import { importCSV, mergeReadings, exportCSV } from './csv.js';
import { sealWithPassword, openWithPassword } from './crypto.js';
import { Vault, hasVault, wipe, requestPersistence, EMPTY_DATA } from './store.js';
import { chartSVG } from './chart.js';

const VERSION = '1.1.2';
const root = document.getElementById('app');
const printRoot = document.getElementById('print-root');

const TAGS = ['Linker Arm', 'Rechter Arm', 'Sitzend', 'Liegend', 'Stehend', 'Vor Tablette', 'Nach Tablette', 'Kaffee', 'Sport', 'Stress', 'Schlecht geschlafen'];
const SYMPTOMS = ['Kopfschmerz', 'Schwindel', 'Herzklopfen', 'Nasenbluten', 'Übelkeit', 'Sehstörung'];
const ICON = {
  logo: '<path d="M12 20.5s-7.6-4.6-9.6-9.6A5.2 5.2 0 0 1 12 6.6a5.2 5.2 0 0 1 9.6 4.3c-2 5-9.6 9.6-9.6 9.6z"/><path d="M5 12.5h3.2l1.6-2.6 2.6 5 1.8-3.2H19"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  add: '<path d="M12 4v16M4 12h16"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  more: '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
};
const icon = (name, size = 24, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICON[name]}</svg>`;

const escapeHTML = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtWhen = (ts) => {
  const d = parseTs(ts);
  return `${d.getDate()}.${d.getMonth() + 1}.${String(d.getFullYear()).slice(2)} · ${ts.slice(11, 16)}`;
};
const fmtDate = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
const emptyDraft = (lastTags = ['Linker Arm', 'Sitzend']) => ({
  ts: toTs(new Date()),
  m: [{ sys: '', dia: '', pulse: '' }, { sys: '', dia: '', pulse: '' }],
  tags: lastTags, symptoms: [], irregular: false, weight: '', note: '',
});

const state = {
  screen: hasVault() ? 'lock' : 'setup',
  tab: 'home',
  range: 30,
  vault: null,
  data: null,
  draft: null,
  sheet: null,
  toast: '',
  failed: 0,
  lockUntil: 0,
  busy: false,
  hiddenAt: 0,
};

// ---------- Hilfen ----------

const readings = () => state.data.readings;
const target = () => state.data.settings.target;
const sorted = () => [...readings()].sort((a, b) => b.ts.localeCompare(a.ts));

async function persist() {
  await state.vault.save(state.data);
}

let toastTimer;
function toast(msg) {
  state.toast = msg;
  const el = document.getElementById('toast');
  if (el) { el.textContent = msg; el.hidden = !msg; }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { state.toast = ''; const t = document.getElementById('toast'); if (t) t.hidden = true; }, 4000);
}

function lastTags() {
  const last = sorted()[0];
  if (!last) return ['Linker Arm', 'Sitzend'];
  return (last.tags || []).filter((t) => ['Linker Arm', 'Rechter Arm', 'Sitzend', 'Liegend', 'Stehend'].includes(t));
}

function download(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

async function shareOrDownload(name, content, type) {
  const file = new File([content], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'aborted';
    }
  }
  download(name, content, type);
  return 'downloaded';
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

// ---------- Rendering ----------

function render() {
  if (state.screen === 'setup') root.innerHTML = viewSetup();
  else if (state.screen === 'lock') root.innerHTML = viewLock();
  else root.innerHTML = viewApp();
  const focus = root.querySelector('[data-autofocus]');
  if (focus) focus.focus();
}

function viewSetup() {
  return `<main class="center dark">
  <div class="logo-big">${icon('logo', 56)}</div>
  <h1>Mein Blutdruck</h1>
  <p class="muted-dark">Lege eine PIN fest. Mit ihr werden deine Werte auf diesem Gerät verschlüsselt.</p>
  <form id="setup-form" class="stack" autocomplete="off">
    <label class="field-dark">PIN (4 bis 8 Ziffern)
      <input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" required data-autofocus>
    </label>
    <label class="field-dark">PIN wiederholen
      <input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" required>
    </label>
    <p class="hint-dark">Wichtig: Ohne PIN lassen sich die Daten nicht öffnen, auch nicht von mir oder einem Support. Merk sie dir gut.</p>
    <button class="btn btn-light" type="submit">App einrichten</button>
  </form>
  <button class="link-dark" data-action="restore-backup">Daten aus einem Backup wiederherstellen</button>
  <p id="form-error" class="error-dark" role="alert"></p>
  ${state.sheet ? viewSheet() : ''}
</main>`;
}

function viewLock() {
  const waiting = state.lockUntil > Date.now();
  return `<main class="center dark">
  <div class="logo-big">${icon('logo', 56)}</div>
  <h1>Mein Blutdruck</h1>
  <p class="muted-dark">Deine Werte sind verschlüsselt. Gib deine PIN ein.</p>
  <form id="unlock-form" class="stack" autocomplete="off">
    <label class="field-dark">PIN
      <input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" required data-autofocus ${waiting ? 'disabled' : ''}>
    </label>
    <button class="btn btn-light" type="submit" ${waiting || state.busy ? 'disabled' : ''}>${state.busy ? 'Entsperre …' : 'Entsperren'}</button>
  </form>
  <p id="form-error" class="error-dark" role="alert">${waiting ? 'Zu viele Versuche. Bitte warte 30 Sekunden.' : state.failed ? 'PIN falsch.' : ''}</p>
  <button class="link-dark" data-action="forgot">PIN vergessen?</button>
  ${state.sheet ? viewSheet() : ''}
</main>`;
}

function viewApp() {
  const tabs = [['home', 'Übersicht'], ['add', 'Erfassen'], ['trend', 'Verlauf'], ['more', 'Daten']];
  const body = { home: viewHome, add: viewAdd, trend: viewTrend, more: viewMore }[state.tab]();
  return `<div class="shell">
  <main class="content" id="content">${body}</main>
  <nav class="tabbar" aria-label="Hauptnavigation">
    ${tabs.map(([k, l]) => `<button data-tab="${k}" ${state.tab === k ? 'aria-current="page"' : ''}>${icon(k)}<span>${l}</span></button>`).join('')}
  </nav>
  <div id="toast" class="toast" role="status" ${state.toast ? '' : 'hidden'}>${escapeHTML(state.toast)}</div>
  ${state.sheet ? viewSheet() : ''}
</div>`;
}

// Hält „Hypertonie Grad 1“ beim Umbruch zusammen.
const nb = (t) => t.replace(/Hypertonie Grad (\d)/, 'Hypertonie\u00a0Grad\u00a0$1');

function pill(cat) {
  return `<span class="pill" style="--c:${cat.color}">${cat.label}</span>`;
}

function viewHome() {
  const all = readings();
  const header = `<header class="page-head"><span class="logo-small">${icon('logo', 24)}</span><h1>Übersicht</h1></header>`;
  if (!all.length) {
    return `${header}
    <section class="card">
      <h2>Willkommen</h2>
      <p>Erfasse deine erste Messung oder übernimm die Daten aus deiner bisherigen App über <strong>Daten → CSV importieren</strong>.</p>
      <button class="btn" data-tab="add">${icon('add', 20)} Messung erfassen</button>
    </section>`;
  }
  const w = sevenDay(all);
  const last = sorted()[0];
  const lc = classify(last.sys, last.dia);
  const month = inRange(all, 30);
  const share = shareInTarget(month, target());
  const lb = state.data.settings.lastBackup;
  const backupDue = !lb || Date.now() - lb > 7 * 864e5;
  const crisis = lc.key === 'crisis' ? `<div class="alert" role="alert"><strong>Letzte Messung sehr hoch.</strong> ${reason(last.sys, last.dia)}</div>` : '';
  return `${header}${crisis}
  <section class="hero">
    <div class="eyebrow">Mittel der letzten 7 Tage</div>
    ${w.all ? `<div class="big num">${w.all.sys}/${w.all.dia}<span class="unit">mmHg</span></div>
    <div class="row">${pill(w.category)}<span class="hero-sub">${w.all.n} Messungen an ${w.days} Tagen</span></div>` : '<div class="big num">–</div>'}
    <p>${assessmentText(w.all, target())}</p>
    ${w.droppedFirstDay ? '<p class="hero-sub">Der erste Messtag ist nicht eingerechnet, wie es das Messprotokoll vorsieht.</p>' : ''}
  </section>
  <div class="grid2">
    <section class="tile tint"><div class="eyebrow">Ø morgens</div><div class="num tile-val">${w.am ? `${w.am.sys}/${w.am.dia}` : '–'}</div></section>
    <section class="tile tint"><div class="eyebrow">Ø abends</div><div class="num tile-val">${w.pm ? `${w.pm.sys}/${w.pm.dia}` : '–'}</div></section>
    <section class="tile tint-a"><div class="eyebrow">Im Ziel · 30 Tage</div><div class="num tile-val">${share == null ? '–' : share + ' %'}</div></section>
    <section class="tile tint-a"><div class="eyebrow">Messungen</div><div class="num tile-val">${all.length}</div></section>
  </div>
  <button class="card last" data-open="${last.id}" style="--c:${lc.color}">
    <span class="last-head"><span class="eyebrow">Letzte Messung</span><span class="last-when">${fmtWhen(last.ts)}</span></span>
    <span class="last-row"><span class="num last-val">${last.sys}/${last.dia}</span>${last.pulse ? `<span class="last-pulse">Puls ${last.pulse}</span>` : ''}<span class="last-chev" aria-hidden="true">›</span></span>
    <span class="last-dg"><span class="dot"></span>${nb(diagnosis(last.sys, last.dia).title)}</span>
  </button>
  <button class="btn" data-tab="add">${icon('add', 20)} Messung erfassen</button>
  ${backupDue ? `<button class="card notice" data-action="backup"><strong>Backup fällig.</strong> ${lb ? 'Dein letztes Backup ist älter als 7 Tage.' : 'Du hast noch kein Backup.'} Jetzt sichern</button>` : ''}
  <p class="fine">Einschätzung nach ESC-Leitlinie 2024 mit Heimgrenzwerten. Ober- und Unterwert zählen jeweils für sich. Kein Ersatz für ärztlichen Rat.</p>`;
}

function draftMean() {
  const toNum = (v) => (v === '' ? 0 : Number(v));
  return seriesMean(state.draft.m.map((x) => ({ sys: toNum(x.sys), dia: toNum(x.dia), pulse: toNum(x.pulse) })));
}

function viewPreview() {
  const m = draftMean();
  if (!m) return '';
  const errs = validate(m.sys, m.dia, m.pulse);
  if (errs.length) return `<div class="preview warn">${errs.map(escapeHTML).join('<br>')}</div>`;
  const dg = diagnosis(m.sys, m.dia);
  const c = dg.cat;
  const pn = pulseNote(m.pulse);
  return `<div class="preview" style="--c:${c.color}">
    <div><div class="eyebrow">${m.n > 1 ? `Mittel aus ${m.n}` : 'Wird gespeichert'}</div><div class="num prev-val">${m.sys}/${m.dia}${m.pulse ? ` <small>Puls ${m.pulse}</small>` : ''}</div></div>
    <div class="prev-cat"><strong>${dg.title}</strong><span>${reason(m.sys, m.dia)}${pn ? `. ${pn}` : ''}</span></div>
  </div>`;
}

function chip(group, label, on) {
  return `<button type="button" class="chip" data-chip="${group}" data-value="${escapeHTML(label)}" aria-pressed="${on}">${escapeHTML(label)}</button>`;
}

function viewAdd() {
  if (!state.draft) state.draft = emptyDraft(lastTags());
  const d = state.draft;
  const row = (m, i) => `<fieldset class="card measure">
    <legend>Messung ${i + 1}${i > 0 ? ' (optional)' : ''}</legend>
    <div class="grid3">
      <label>Oberwert<input inputmode="numeric" pattern="[0-9]*" maxlength="3" data-m="${i}" data-k="sys" value="${m.sys}" placeholder="120"></label>
      <label>Unterwert<input inputmode="numeric" pattern="[0-9]*" maxlength="3" data-m="${i}" data-k="dia" value="${m.dia}" placeholder="80"></label>
      <label>Puls<input inputmode="numeric" pattern="[0-9]*" maxlength="3" data-m="${i}" data-k="pulse" value="${m.pulse}" placeholder="70"></label>
    </div>
  </fieldset>`;
  return `<header class="page-head"><h1>Messserie</h1></header>
  <p class="muted">5 Minuten ruhig sitzen, dann zweimal im Abstand von 1 Minute messen. Die App speichert den Mittelwert.</p>
  <form id="add-form" class="stack" autocomplete="off">
    ${d.m.map(row).join('')}
    ${d.m.length < 3 ? '<button type="button" class="link" data-action="add-measure">Dritte Messung hinzufügen</button>' : ''}
    <div id="preview">${viewPreview()}</div>
    <label class="field">Zeitpunkt<input type="datetime-local" name="ts" value="${d.ts}"></label>
    <div><div class="label">Umstände</div><div class="chips">${TAGS.map((t) => chip('tags', t, d.tags.includes(t))).join('')}</div></div>
    <div><div class="label">Beschwerden</div><div class="chips">${SYMPTOMS.map((t) => chip('symptoms', t, d.symptoms.includes(t))).join('')}</div></div>
    <label class="check"><input type="checkbox" name="irregular" ${d.irregular ? 'checked' : ''}> Gerät zeigt unregelmäßigen Herzschlag</label>
    <div class="grid2">
      <label class="field">Gewicht (kg, optional)<input name="weight" inputmode="decimal" value="${escapeHTML(d.weight)}" placeholder="z. B. 106,5"></label>
    </div>
    <label class="field">Notiz<textarea name="note" rows="2" maxlength="500">${escapeHTML(d.note)}</textarea></label>
    <button class="btn" type="submit">Speichern</button>
  </form>`;
}

function viewTrend() {
  const ranges = [7, 30, 90, 365];
  const list = inRange(readings(), state.range);
  const m = mean(list);
  const am = mean(list.filter((r) => partOfDay(r.ts) === 'am'));
  const pm = mean(list.filter((r) => partOfDay(r.ts) === 'pm'));
  const share = shareInTarget(list, target());
  const rows = [...list].sort((a, b) => b.ts.localeCompare(a.ts)).map((r) => {
    const dg = diagnosis(r.sys, r.dia);
    return `<li><button class="list-row" data-open="${r.id}">
      <span class="dot" style="--c:${dg.cat.color}" aria-label="Ampel ${AMPEL[dg.ampel]}"></span>
      <span class="lr-main"><span class="num lr-val">${r.sys}/${r.dia}${r.pulse ? ` <small>Puls ${r.pulse}</small>` : ''}</span>
      <span class="lr-dg" style="color:${dg.cat.color}">${nb(dg.title)}</span></span>
      <span class="lr-when">${fmtWhen(r.ts).replace(' · ', '<br>')}${r.irregular ? ' <span class="badge" title="Unregelmäßiger Herzschlag">UH</span>' : ''}</span>
    </button></li>`;
  }).join('');
  return `<header class="page-head"><h1>Verlauf</h1></header>
  <div class="seg" role="group" aria-label="Zeitraum">
    ${ranges.map((r) => `<button data-range="${r}" aria-pressed="${state.range === r}">${r === 365 ? '1 Jahr' : r + ' Tage'}</button>`).join('')}
  </div>
  <section class="card chart">
    ${chartSVG(list, { days: state.range, target: target() })}
    <div class="legend"><span><i class="lg-sys"></i>Oberwert</span><span><i class="lg-dia"></i>Unterwert</span><span><i class="lg-target"></i>Ziel ${target().sys}/${target().dia}</span></div>
  </section>
  ${list.length ? viewAmpel(list) : ''}
  <div class="grid2">
    <section class="tile tint"><div class="eyebrow">Ø Zeitraum</div><div class="num tile-val">${m ? `${m.sys}/${m.dia}` : '–'}</div></section>
    <section class="tile tint-a"><div class="eyebrow">Unter ${target().sys}/${target().dia}</div><div class="num tile-val">${share == null ? '–' : share + ' %'}</div></section>
    <section class="tile tint"><div class="eyebrow">Ø morgens</div><div class="num tile-val">${am ? `${am.sys}/${am.dia}` : '–'}</div></section>
    <section class="tile tint"><div class="eyebrow">Ø abends</div><div class="num tile-val">${pm ? `${pm.sys}/${pm.dia}` : '–'}</div></section>
  </div>
  <section class="card flush">${rows ? `<ul class="list">${rows}</ul>` : '<p class="pad muted">Keine Messungen in diesem Zeitraum.</p>'}</section>`;
}

const AMPEL_ORDER = [
  ['green', 'Normal', 'var(--st-normal)'],
  ['yellow', 'Erhöht', 'var(--st-elevated)'],
  ['red', 'Hypertonie', 'var(--st-high)'],
  ['blue', 'Niedrig', 'var(--st-low)'],
];

function viewAmpel(list) {
  const d = distribution(list);
  const shown = AMPEL_ORDER.filter(([k]) => d[k] > 0 || k !== 'blue');
  const bar = AMPEL_ORDER.filter(([k]) => d[k] > 0).map(([k, , c]) => `<span style="flex:${d[k]};background:${c}"></span>`).join('');
  const types = {};
  for (const r of list) { const g = diagnosis(r.sys, r.dia); if (g.ampel === 'red') types[g.type] = (types[g.type] || 0) + 1; }
  const typeLine = Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}: ${n}×`).join(' · ');
  return `<section class="card ampel">
    <div class="eyebrow">Ampel · ${d.n} Messungen</div>
    <div class="ampel-bar" role="img" aria-label="${shown.map(([k, l]) => `${l} ${d[k]} Prozent`).join(', ')}">${bar}</div>
    <div class="ampel-legend">${shown.map(([k, l, c]) => `<span><i style="background:${c}"></i>${l} <strong class="num">${d[k]} %</strong></span>`).join('')}</div>
    ${typeLine ? `<p class="fine">${typeLine}</p>` : ''}
    <details class="explain"><summary>So wird eingestuft</summary>
      <table class="grades"><tbody>
        <tr><td><span class="g"><i style="background:var(--st-normal)"></i>Normal</span></td><td class="num">unter 120 und unter 70</td></tr>
        <tr><td><span class="g"><i style="background:var(--st-elevated)"></i>Erhöht</span></td><td class="num">120–134 oder 70–84</td></tr>
        <tr><td><span class="g"><i style="background:var(--st-high)"></i>Hypertonie Grad 1</span></td><td class="num">ab 135 oder ab 85</td></tr>
        <tr><td><span class="g"><i style="background:var(--st-high)"></i>Grad 2</span></td><td class="num">ab 160 oder ab 100</td></tr>
        <tr><td><span class="g"><i style="background:var(--st-crisis)"></i>Grad 3</span></td><td class="num">ab 180 oder ab 110</td></tr>
        <tr><td><span class="g"><i style="background:var(--st-low)"></i>Niedrig</span></td><td class="num">unter 90 oder unter 60 bei Oberwert unter 120</td></tr>
      </tbody></table>
      <p>„Isoliert systolisch“ heißt: nur der Oberwert liegt ab 135. „Isoliert diastolisch“ heißt: nur der Unterwert liegt ab 85. Der höhere Wert bestimmt den Grad.</p>
      <p>Grenzen für Messungen zu Hause nach ESC-Leitlinie 2024. Sie liegen 5 mmHg unter den Praxiswerten (140/90). Die Grade stammen aus der ESH-Leitlinie 2023. Eine einzelne Messung ist keine Diagnose. Aussagekräftig ist das Mittel über mehrere Tage.</p>
    </details>
  </section>`;
}

function viewMore() {
  const s = state.data.settings;
  const lb = s.lastBackup ? fmtDate(new Date(s.lastBackup)) : 'noch nie';
  return `<header class="page-head"><h1>Daten</h1></header>
  <section class="card stack">
    <h2>Bericht für den Arzt</h2>
    <p class="muted">Diagramm, Mittelwerte und alle Messungen als druckbare Seite. Auf dem iPhone über „Drucken“ als PDF sichern oder teilen.</p>
    <div class="row wrap">
      <button class="btn" data-action="report" data-days="30">30 Tage</button>
      <button class="btn btn-ghost" data-action="report" data-days="90">90 Tage</button>
    </div>
  </section>
  <section class="card stack">
    <h2>Sicherung</h2>
    <p class="muted">Letztes Backup: ${lb}. Die Backup-Datei wird mit einem eigenen Passwort verschlüsselt. Speichere sie über das Teilen-Menü in der Google-Drive-App.</p>
    <button class="btn" data-action="backup">Backup erstellen</button>
    <button class="btn btn-ghost" data-action="restore-backup">Backup wiederherstellen</button>
  </section>
  <section class="card stack">
    <h2>Import und Export</h2>
    <button class="btn btn-ghost" data-action="import-csv">CSV importieren</button>
    <button class="btn btn-ghost" data-action="export-csv">CSV exportieren</button>
    <p class="fine">Der CSV-Export ist nicht verschlüsselt. Teile ihn bewusst.</p>
  </section>
  <section class="card stack">
    <h2>Persönlicher Zielwert</h2>
    <p class="muted">Standard ist die Heimgrenze von 135/85. Hat dir deine Ärztin oder dein Arzt einen anderen Zielwert genannt, trag ihn hier ein.</p>
    <form id="target-form" class="grid2">
      <label class="field">Oberwert unter<input name="sys" inputmode="numeric" value="${s.target.sys}"></label>
      <label class="field">Unterwert unter<input name="dia" inputmode="numeric" value="${s.target.dia}"></label>
      <button class="btn btn-ghost span2" type="submit">Zielwert speichern</button>
    </form>
  </section>
  <section class="card stack">
    <h2>Sicherheit</h2>
    <label class="field">Automatisch sperren nach
      <select id="autolock">
        ${[[0, 'sofort'], [60, '1 Minute'], [300, '5 Minuten']].map(([v, l]) => `<option value="${v}" ${s.autoLockSeconds === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </label>
    <button class="btn btn-ghost" data-action="change-pin">PIN ändern</button>
    <button class="btn btn-ghost" data-action="lock">${icon('lock', 20)} App jetzt sperren</button>
    <button class="btn btn-danger" data-action="wipe">Alle Daten löschen</button>
  </section>
  <p class="fine">Mein Blutdruck ${VERSION}. Ein persönliches Tagebuch, kein Medizinprodukt. Alle Daten bleiben verschlüsselt auf diesem Gerät.</p>`;
}

// ---------- Sheets (Dialoge) ----------

function viewSheet() {
  const s = state.sheet;
  let inner = '';
  if (s.type === 'detail') {
    const r = readings().find((x) => x.id === s.id);
    if (!r) return '';
    const dg = diagnosis(r.sys, r.dia);
    const c = dg.cat;
    const pn = pulseNote(r.pulse);
    inner = `<h2>${fmtWhen(r.ts)}</h2>
      <div class="num big-dark" style="color:${c.color}">${r.sys}/${r.dia}</div>
      <p class="dg-line"><span class="dot" style="--c:${c.color}"></span><strong style="color:${c.color}">${dg.title}</strong></p>
      <p class="muted">${dg.detail}</p>
      <dl class="facts">
        ${r.pulse ? `<dt>Puls</dt><dd>${r.pulse}/min${pn ? ` (${pn})` : ''}</dd>` : ''}
        <dt>Pulsdruck</dt><dd>${pulsePressure(r.sys, r.dia)} mmHg</dd>
        <dt>Mittlerer Druck</dt><dd>${meanArterialPressure(r.sys, r.dia)} mmHg</dd>
        ${r.n > 1 ? `<dt>Messserie</dt><dd>Mittel aus ${r.n} Messungen</dd>` : ''}
        ${r.weight ? `<dt>Gewicht</dt><dd>${String(r.weight).replace('.', ',')} kg</dd>` : ''}
        ${r.irregular ? '<dt>Herzschlag</dt><dd>Unregelmäßig laut Gerät</dd>' : ''}
        ${r.tags?.length ? `<dt>Umstände</dt><dd>${r.tags.map(escapeHTML).join(', ')}</dd>` : ''}
        ${r.symptoms?.length ? `<dt>Beschwerden</dt><dd>${r.symptoms.map(escapeHTML).join(', ')}</dd>` : ''}
        ${r.note ? `<dt>Notiz</dt><dd>${escapeHTML(r.note)}</dd>` : ''}
      </dl>
      ${s.confirmDelete
        ? `<p><strong>Diese Messung wirklich löschen?</strong></p><div class="row"><button class="btn btn-danger" data-action="delete-confirmed" data-id="${r.id}">Ja, löschen</button><button class="btn btn-ghost" data-action="close-sheet">Abbrechen</button></div>`
        : `<button class="btn btn-ghost" data-action="delete" data-id="${r.id}">Messung löschen</button>`}`;
  } else if (s.type === 'backup') {
    inner = `<h2>Backup erstellen</h2>
      <p class="muted">Wähle ein Passwort für die Backup-Datei. Ohne dieses Passwort lässt sich das Backup nicht öffnen.</p>
      <form id="backup-form" class="stack" autocomplete="off">
        <label class="field">Backup-Passwort (mind. 8 Zeichen)<input name="pw" type="password" minlength="8" required data-autofocus></label>
        <label class="field">Passwort wiederholen<input name="pw2" type="password" minlength="8" required></label>
        <button class="btn" type="submit">Backup erstellen und teilen</button>
      </form>
      <p class="form-error" role="alert"></p>`;
  } else if (s.type === 'backup-ready') {
    inner = `<h2>Backup ist bereit</h2>
      <p class="muted">Die Datei <strong>${escapeHTML(s.name)}</strong> ist verschlüsselt. Tippe auf „Teilen“ und wähle im Menü <strong>Drive</strong>. Siehst du Drive nicht, wische in der App-Reihe nach rechts auf „Mehr“, oder wähle „In Dateien sichern“ und dort Google Drive.</p>
      <button class="btn" data-action="share-backup">${icon('share', 20)} Teilen, z. B. in Google Drive</button>
      <button class="btn btn-ghost" data-action="file-backup">Stattdessen als Datei speichern</button>
      <p class="fine">Drive erscheint nur, wenn die Google-Drive-App auf dem iPhone installiert ist.</p>`;
  } else if (s.type === 'restore') {
    inner = `<h2>Backup wiederherstellen</h2>
      <p class="muted">Datei: ${escapeHTML(s.fileName)}. Die Messungen werden zu den vorhandenen hinzugefügt, doppelte übersprungen.</p>
      <form id="restore-form" class="stack" autocomplete="off">
        <label class="field">Backup-Passwort<input name="pw" type="password" required data-autofocus></label>
        ${state.screen === 'setup' ? '<label class="field">Neue PIN für diese App (4 bis 8 Ziffern)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" required></label>' : ''}
        <button class="btn" type="submit">Wiederherstellen</button>
      </form>
      <p class="form-error" role="alert"></p>`;
  } else if (s.type === 'change-pin') {
    inner = `<h2>PIN ändern</h2>
      <form id="pin-form" class="stack" autocomplete="off">
        <label class="field">Neue PIN (4 bis 8 Ziffern)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" required data-autofocus></label>
        <label class="field">Neue PIN wiederholen<input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" required></label>
        <button class="btn" type="submit">PIN speichern</button>
      </form>
      <p class="form-error" role="alert"></p>`;
  } else if (s.type === 'wipe' || s.type === 'forgot') {
    inner = `<h2>${s.type === 'forgot' ? 'PIN vergessen' : 'Alle Daten löschen'}</h2>
      <p>${s.type === 'forgot' ? 'Ohne PIN lassen sich die Daten nicht entschlüsseln. Du kannst die App zurücksetzen und danach ein Backup wiederherstellen.' : 'Alle Messungen auf diesem Gerät werden gelöscht. Backups bleiben erhalten.'}</p>
      <p><strong>Das lässt sich nicht rückgängig machen.</strong> Tippe zur Bestätigung LÖSCHEN ein.</p>
      <form id="wipe-form" class="stack" autocomplete="off">
        <label class="field">Bestätigung<input name="confirm" autocapitalize="characters" required data-autofocus></label>
        <button class="btn btn-danger" type="submit">Endgültig löschen</button>
      </form>`;
  }
  return `<div class="sheet-backdrop" data-action="close-sheet"></div>
  <div class="sheet" role="dialog" aria-modal="true">
    <button class="sheet-close" data-action="close-sheet" aria-label="Schließen">${icon('close', 22)}</button>
    ${inner}
  </div>`;
}

function formError(form, msg) {
  const el = form.parentElement.querySelector('.form-error') || document.getElementById('form-error');
  if (el) el.textContent = msg;
}

// ---------- Bericht ----------

function buildReport(days) {
  const list = inRange(readings(), days).sort((a, b) => a.ts.localeCompare(b.ts));
  const m = mean(list);
  const am = mean(list.filter((r) => partOfDay(r.ts) === 'am'));
  const pm = mean(list.filter((r) => partOfDay(r.ts) === 'pm'));
  const w = sevenDay(readings());
  const t = target();
  const hi = [...list].sort((a, b) => b.sys - a.sys)[0];
  const diaHigh = list.filter((r) => r.dia >= t.dia).length;
  const sysHigh = list.filter((r) => r.sys >= t.sys).length;
  const from = new Date(); from.setDate(from.getDate() - (days - 1));
  const rows = [...list].reverse().map((r) => {
    const dg = diagnosis(r.sys, r.dia);
    return `<tr><td>${fmtWhen(r.ts)}</td><td class="r">${r.sys}</td><td class="r">${r.dia}</td><td class="r">${r.pulse ?? ''}</td><td><span class="rdot" style="background:${dg.cat.color}"></span>${dg.title}${r.irregular ? ', UH' : ''}</td><td>${escapeHTML([...(r.tags || []), ...(r.symptoms || []), r.note].filter(Boolean).join(', '))}</td></tr>`;
  }).join('');
  printRoot.innerHTML = `<article class="report">
    <header><h1>Blutdruck-Bericht</h1><p>Zeitraum ${fmtDate(from)} bis ${fmtDate(new Date())} · ${list.length} Messungen · Heimmessung</p></header>
    <table class="summary"><tbody>
      <tr><th>Mittelwert</th><td>${m ? `${m.sys}/${m.dia} mmHg${m.pulse ? `, Puls ${m.pulse}` : ''}` : '–'}</td></tr>
      <tr><th>Ø morgens / abends</th><td>${am ? `${am.sys}/${am.dia}` : '–'} / ${pm ? `${pm.sys}/${pm.dia}` : '–'}</td></tr>
      <tr><th>7-Tage-Mittel (Protokoll)</th><td>${w.all ? `${w.all.sys}/${w.all.dia} mmHg, ${w.all.n} Messungen` : '–'}</td></tr>
      <tr><th>Höchster Oberwert</th><td>${hi ? `${hi.sys}/${hi.dia} am ${fmtWhen(hi.ts)}` : '–'}</td></tr>
      <tr><th>Oberwert ab ${t.sys}</th><td>${sysHigh} von ${list.length}</td></tr>
      <tr><th>Unterwert ab ${t.dia}</th><td>${diaHigh} von ${list.length}</td></tr>
    </tbody></table>
    <div class="report-chart">${chartSVG(list, { days, target: t, width: 680, height: 240 })}</div>
    <table class="readings"><thead><tr><th>Zeitpunkt</th><th class="r">Ober</th><th class="r">Unter</th><th class="r">Puls</th><th>Einstufung</th><th>Umstände, Notiz</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="fine">Einstufung für Heimmessung nach ESC-Leitlinie 2024 (Hypertonie ab 135/85), Typ und Grad nach ESH-Leitlinie 2023 (Grad 2 ab 160/100, Grad 3 ab 180/110). UH = Gerät zeigte unregelmäßigen Herzschlag. Erstellt mit „Mein Blutdruck“ ${VERSION}, einem persönlichen Tagebuch ohne Medizinprodukt-Zulassung.</p>
  </article>`;
  window.print();
}

// ---------- Aktionen ----------

async function unlock(pin) {
  state.busy = true; render();
  try {
    const { vault, data } = await Vault.open(pin);
    state.vault = vault;
    state.data = { ...EMPTY_DATA(), ...data, settings: { ...EMPTY_DATA().settings, ...data.settings } };
    state.failed = 0;
    state.screen = 'app';
    state.tab = 'home';
    requestPersistence();
  } catch (_) {
    state.failed++;
    if (state.failed >= 5) { state.lockUntil = Date.now() + 30000; state.failed = 0; setTimeout(render, 30500); }
  }
  state.busy = false;
  render();
}

function lock() {
  state.vault = null;
  state.data = null;
  state.draft = null;
  state.sheet = null;
  state.screen = hasVault() ? 'lock' : 'setup';
  printRoot.innerHTML = '';
  render();
}

async function saveDraft(form) {
  const m = draftMean();
  if (!m) { toast('Bitte mindestens Ober- und Unterwert eintragen.'); return; }
  const errs = validate(m.sys, m.dia, m.pulse);
  if (errs.length) { toast(errs[0]); return; }
  const d = state.draft;
  const ts = form.ts.value || toTs(new Date());
  const weight = parseFloat(String(d.weight).replace(',', '.'));
  const r = {
    id: newId(), ts, sys: m.sys, dia: m.dia, pulse: m.pulse, n: m.n,
    weight: Number.isFinite(weight) ? weight : null,
    tags: d.tags, symptoms: d.symptoms, irregular: d.irregular, note: d.note.trim(),
  };
  state.data.readings.push(r);
  await persist();
  state.draft = null;
  state.tab = 'home';
  const c = classify(r.sys, r.dia);
  render();
  toast(`Gespeichert: ${r.sys}/${r.dia}, ${diagnosis(r.sys, r.dia).title}.`);
}

async function doImportCSV() {
  const file = await pickFile('.csv,text/csv,text/plain');
  if (!file) return;
  const { readings: incoming, skipped, format } = importCSV(await file.text());
  if (!incoming.length) { toast('In der Datei wurden keine Messungen erkannt.'); return; }
  const { merged, added, duplicates } = mergeReadings(readings(), incoming.map((r) => ({ id: newId(), ...r })));
  state.data.readings = merged;
  await persist();
  render();
  toast(`${added} Messungen importiert (${format})${duplicates ? `, ${duplicates} doppelte übersprungen` : ''}${skipped ? `, ${skipped} Zeilen unlesbar` : ''}.`);
}

async function doBackup(pw) {
  const sealed = await sealWithPassword(pw, { readings: readings(), settings: state.data.settings }, {
    app: 'mein-blutdruck', type: 'backup', v: 1, created: new Date().toISOString(),
  });
  const name = `blutdruck-backup-${toTs(new Date()).slice(0, 10)}.json`;
  // Das Verschlüsseln dauert etwas. iOS erlaubt das Teilen-Menü aber nur direkt nach
  // einem Tippen. Deshalb gibt es einen zweiten Schritt mit eigenem Knopf.
  state.sheet = { type: 'backup-ready', name, content: JSON.stringify(sealed) };
  render();
}

async function finishBackup(how) {
  const { name, content } = state.sheet;
  let res;
  if (how === 'file') { download(name, content, 'application/json'); res = 'downloaded'; }
  else res = await shareOrDownload(name, content, 'application/json');
  if (res === 'aborted') { toast('Teilen abgebrochen. Du kannst es erneut versuchen.'); return; }
  state.data.settings.lastBackup = Date.now();
  await persist();
  state.sheet = null;
  render();
  toast(res === 'shared' ? 'Backup geteilt.' : 'Backup-Datei gespeichert.');
}

async function startRestore() {
  const file = await pickFile('.json,application/json');
  if (!file) return;
  let sealed;
  try {
    sealed = JSON.parse(await file.text());
    if (sealed.app !== 'mein-blutdruck') throw new Error('fremd');
  } catch (_) { toast('Das ist keine Backup-Datei dieser App.'); return; }
  state.sheet = { type: 'restore', fileName: file.name, sealed };
  render();
}

async function doRestore(form) {
  const { sealed } = state.sheet;
  let content;
  try {
    content = await openWithPassword(form.pw.value, sealed);
  } catch (_) { formError(form, 'Backup-Passwort falsch.'); return; }
  if (state.screen === 'setup') {
    const pin = form.pin.value;
    if (!/^\d{4,8}$/.test(pin)) { formError(form, 'Die PIN muss aus 4 bis 8 Ziffern bestehen.'); return; }
    const data = { ...EMPTY_DATA(), ...content, settings: { ...EMPTY_DATA().settings, ...content.settings } };
    state.vault = await Vault.create(pin, data);
    state.data = data;
    state.screen = 'app';
    state.sheet = null;
    render();
    toast(`${data.readings.length} Messungen wiederhergestellt.`);
    return;
  }
  const { merged, added } = mergeReadings(readings(), content.readings || []);
  state.data.readings = merged;
  await persist();
  state.sheet = null;
  render();
  toast(`${added} Messungen wiederhergestellt.`);
}

// ---------- Ereignisse ----------

root.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-tab],[data-action],[data-open],[data-range],[data-chip]');
  if (!t) return;
  if (t.dataset.tab) {
    state.tab = t.dataset.tab;
    state.sheet = null;
    render();
    document.getElementById('content')?.scrollTo(0, 0);
    return;
  }
  if (t.dataset.open) { state.sheet = { type: 'detail', id: t.dataset.open }; state.toast = ''; render(); return; }
  if (t.dataset.range) { state.range = Number(t.dataset.range); render(); return; }
  if (t.dataset.chip) {
    const list = state.draft[t.dataset.chip];
    const v = t.dataset.value;
    const i = list.indexOf(v);
    if (i >= 0) list.splice(i, 1); else list.push(v);
    t.setAttribute('aria-pressed', String(i < 0));
    return;
  }
  const a = t.dataset.action;
  if (a === 'close-sheet') { state.sheet = null; render(); }
  else if (a === 'add-measure') { state.draft.m.push({ sys: '', dia: '', pulse: '' }); render(); }
  else if (a === 'delete') { state.sheet = { ...state.sheet, confirmDelete: true }; render(); }
  else if (a === 'delete-confirmed') {
    state.data.readings = readings().filter((r) => r.id !== t.dataset.id);
    await persist();
    state.sheet = null; render(); toast('Messung gelöscht.');
  }
  else if (a === 'report') buildReport(Number(t.dataset.days));
  else if (a === 'backup') { state.sheet = { type: 'backup' }; render(); }
  else if (a === 'share-backup') finishBackup('share');
  else if (a === 'file-backup') finishBackup('file');
  else if (a === 'restore-backup') startRestore();
  else if (a === 'import-csv') doImportCSV();
  else if (a === 'export-csv') {
    const res = await shareOrDownload(`blutdruck-${toTs(new Date()).slice(0, 10)}.csv`, exportCSV(readings()), 'text/csv');
    if (res !== 'aborted') toast('CSV erstellt.');
  }
  else if (a === 'change-pin') { state.sheet = { type: 'change-pin' }; render(); }
  else if (a === 'lock') lock();
  else if (a === 'wipe') { state.sheet = { type: 'wipe' }; render(); }
  else if (a === 'forgot') { state.sheet = { type: 'forgot' }; render(); }
});

root.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.m !== undefined && state.draft) {
    el.value = el.value.replace(/[^0-9]/g, '').slice(0, 3);
    state.draft.m[Number(el.dataset.m)][el.dataset.k] = el.value;
    const p = document.getElementById('preview');
    if (p) p.innerHTML = viewPreview();
    return;
  }
  if (el.form && el.form.id === 'add-form' && state.draft) {
    if (el.name === 'weight') state.draft.weight = el.value;
    if (el.name === 'note') state.draft.note = el.value;
    if (el.name === 'ts') state.draft.ts = el.value;
    if (el.name === 'irregular') state.draft.irregular = el.checked;
  }
});

root.addEventListener('change', async (e) => {
  if (e.target.name === 'irregular' && state.draft) state.draft.irregular = e.target.checked;
  if (e.target.id === 'autolock') {
    state.data.settings.autoLockSeconds = Number(e.target.value);
    await persist();
    toast('Gespeichert.');
  }
});

root.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'setup-form') {
    if (!/^\d{4,8}$/.test(f.pin.value)) { formError(f, 'Die PIN muss aus 4 bis 8 Ziffern bestehen.'); return; }
    if (f.pin.value !== f.pin2.value) { formError(f, 'Die beiden PINs stimmen nicht überein.'); return; }
    state.data = EMPTY_DATA();
    state.vault = await Vault.create(f.pin.value, state.data);
    state.screen = 'app';
    requestPersistence();
    render();
  } else if (f.id === 'unlock-form') {
    unlock(f.pin.value);
  } else if (f.id === 'add-form') {
    saveDraft(f);
  } else if (f.id === 'target-form') {
    const sys = Number(f.sys.value); const dia = Number(f.dia.value);
    if (!(sys >= 100 && sys <= 180 && dia >= 60 && dia <= 110 && dia < sys)) { toast('Bitte plausible Zielwerte eingeben, z. B. 135 und 85.'); return; }
    state.data.settings.target = { sys, dia };
    await persist(); toast('Zielwert gespeichert.');
  } else if (f.id === 'backup-form') {
    if (f.pw.value.length < 8) { formError(f, 'Mindestens 8 Zeichen.'); return; }
    if (f.pw.value !== f.pw2.value) { formError(f, 'Die Passwörter stimmen nicht überein.'); return; }
    doBackup(f.pw.value);
  } else if (f.id === 'restore-form') {
    doRestore(f);
  } else if (f.id === 'pin-form') {
    if (!/^\d{4,8}$/.test(f.pin.value)) { formError(f, 'Die PIN muss aus 4 bis 8 Ziffern bestehen.'); return; }
    if (f.pin.value !== f.pin2.value) { formError(f, 'Die beiden PINs stimmen nicht überein.'); return; }
    await state.vault.changePin(f.pin.value, state.data);
    state.sheet = null; render(); toast('PIN geändert.');
  } else if (f.id === 'wipe-form') {
    if (f.confirm.value.trim().toUpperCase() !== 'LÖSCHEN') return;
    wipe();
    state.failed = 0;
    lock();
  }
});

// Sperre beim Verlassen der App und Sichtschutz in der App-Übersicht.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    document.body.classList.add('privacy');
    state.hiddenAt = Date.now();
    if (state.screen === 'app' && state.data && state.data.settings.autoLockSeconds === 0) lock();
  } else {
    document.body.classList.remove('privacy');
    if (state.screen === 'app' && state.data) {
      const limit = state.data.settings.autoLockSeconds * 1000;
      if (Date.now() - state.hiddenAt > limit) lock();
    }
  }
});
window.addEventListener('pagehide', () => document.body.classList.add('privacy'));
window.addEventListener('pageshow', () => document.body.classList.remove('privacy'));
window.addEventListener('afterprint', () => { printRoot.innerHTML = ''; });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js');
}

render();
