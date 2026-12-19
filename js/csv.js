// CSV lesen und schreiben. Unterstützt das Exportformat der bisherigen App
// und das eigene Exportformat dieser App.

export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else { quoted = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',' || ch === ';') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

const TAG_MAP = {
  'before breakfast': 'Vor dem Frühstück',
  'after breakfast': 'Nach dem Frühstück',
  'before lunch': 'Vor dem Mittagessen',
  'after lunch': 'Nach dem Mittagessen',
  'before dinner': 'Vor dem Abendessen',
  'after dinner': 'Nach dem Abendessen',
  'left arm': 'Linker Arm',
  'right arm': 'Rechter Arm',
  'seated': 'Sitzend',
  'sitting': 'Sitzend',
  'standing': 'Stehend',
  'lying': 'Liegend',
  'lying down': 'Liegend',
};

const translateTag = (t) => TAG_MAP[t.trim().toLowerCase()] || t.trim();

// Die alte App schreibt Textbausteine in die Notizen. Die werden verworfen.
function cleanLegacyNote(note) {
  return note
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(tags|hinweise|ort der messung|platz der messung)\s*:/i.test(l))
    .join(' ')
    .trim();
}

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

function normalizeTs(dateStr, timeStr) {
  // akzeptiert 'YYYY-MM-DD HH:MM', 'YYYY-MM-DDTHH:MM' oder 'DD.MM.YYYY' + 'HH:MM'
  let s = String(dateStr || '').trim();
  let t = String(timeStr || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2, '0')}:${m[5]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m && /^\d{1,2}:\d{2}$/.test(t)) return `${m[1]}-${m[2]}-${m[3]}T${t.padStart(5, '0')}`;
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m && /^\d{1,2}:\d{2}$/.test(t)) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${t.padStart(5, '0')}`;
  return null;
}

export function importCSV(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { readings: [], skipped: 0, format: 'unbekannt' };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (...names) => header.findIndex((h) => names.some((n) => h.startsWith(n)));

  let format;
  let col;
  if (idx('systolic') >= 0) {
    format = 'Bisherige App';
    col = {
      date: idx('date'), time: -1, sys: idx('systolic'), dia: idx('diastolic'), pulse: idx('pulse'),
      weight: idx('weight'), note: idx('notes'), tags: idx('tags'), site: idx('site'), position: idx('position'),
      irregular: -1, n: -1, symptoms: -1,
    };
  } else if (idx('oberwert') >= 0) {
    format = 'Blutdruck-App';
    col = {
      date: idx('datum'), time: idx('uhrzeit'), sys: idx('oberwert'), dia: idx('unterwert'), pulse: idx('puls'),
      weight: idx('gewicht'), note: idx('notiz'), tags: idx('tags'), site: -1, position: -1,
      irregular: idx('unregelm'), n: idx('messungen'), symptoms: idx('symptome'),
    };
  } else {
    return { readings: [], skipped: rows.length - 1, format: 'unbekannt' };
  }

  const readings = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const get = (i) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const ts = normalizeTs(get(col.date), get(col.time));
    const sys = num(get(col.sys));
    const dia = num(get(col.dia));
    if (!ts || !sys || !dia) { skipped++; continue; }
    const split = (v) => v.split(/[|,]/).map((x) => x.trim()).filter(Boolean);
    const tags = [
      ...split(get(col.tags)).map(translateTag),
      ...[get(col.site), get(col.position)].filter(Boolean).map(translateTag),
    ];
    const rawNote = get(col.note);
    readings.push({
      ts,
      sys: Math.round(sys),
      dia: Math.round(dia),
      pulse: num(get(col.pulse)) ? Math.round(num(get(col.pulse))) : null,
      weight: num(get(col.weight)),
      n: num(get(col.n)) || 1,
      tags: [...new Set(tags)],
      symptoms: col.symptoms >= 0 ? split(get(col.symptoms)) : [],
      note: format === 'Bisherige App' ? cleanLegacyNote(rawNote) : rawNote,
      irregular: /^(ja|yes|true|1)$/i.test(get(col.irregular)),
    });
  }
  return { readings, skipped, format };
}

// Doppelte Einträge (gleiche Zeit und gleiche Werte) beim Import weglassen.
export function mergeReadings(existing, incoming) {
  const key = (r) => `${r.ts}|${r.sys}|${r.dia}`;
  const seen = new Set(existing.map(key));
  const added = incoming.filter((r) => !seen.has(key(r)));
  return { merged: [...existing, ...added], added: added.length, duplicates: incoming.length - added.length };
}

const esc = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function exportCSV(readings) {
  const head = ['Datum', 'Uhrzeit', 'Oberwert (mmHg)', 'Unterwert (mmHg)', 'Puls (/min)', 'Gewicht (kg)', 'Messungen', 'Unregelmäßiger Herzschlag', 'Tags', 'Symptome', 'Notiz'];
  const lines = [head.join(',')];
  for (const r of [...readings].sort((a, b) => a.ts.localeCompare(b.ts))) {
    const [d, t] = r.ts.split('T');
    lines.push([
      d, t, r.sys, r.dia, r.pulse ?? '', r.weight ?? '', r.n ?? 1, r.irregular ? 'ja' : 'nein',
      (r.tags || []).join('|'), (r.symptoms || []).join('|'), r.note || '',
    ].map(esc).join(','));
  }
  return lines.join('\n') + '\n';
}
