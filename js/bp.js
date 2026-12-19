// Fachlogik: Einstufung, Mittelwerte, 7-Tage-Auswertung.
// Reine Funktionen ohne DOM, damit sie sich testen lassen.

// Heimgrenzwerte, angelehnt an die ESC-Leitlinie 2024.
// Ober- und Unterwert werden getrennt geprüft; der schlechtere Wert entscheidet.
export const CATEGORIES = {
  crisis: { key: 'crisis', label: 'Sehr hoch', color: 'var(--st-crisis)' },
  high: { key: 'high', label: 'Hoch', color: 'var(--st-high)' },
  elevated: { key: 'elevated', label: 'Erhöht', color: 'var(--st-elevated)' },
  normal: { key: 'normal', label: 'Normal', color: 'var(--st-normal)' },
  low: { key: 'low', label: 'Niedrig', color: 'var(--st-low)' },
};

export const DEFAULT_TARGET = { sys: 135, dia: 85 };

export function classify(sys, dia) {
  if (sys >= 180 || dia >= 110) return CATEGORIES.crisis;
  if (sys >= 135 || dia >= 85) return CATEGORIES.high;
  if (sys < 90 || (dia < 60 && sys < 120)) return CATEGORIES.low;
  if (sys >= 120 || dia >= 70) return CATEGORIES.elevated;
  return CATEGORIES.normal;
}

// Ausführliche Einschätzung einer Einzelmessung mit Ampel.
// Ampel und Grenzen: ESC 2024, Heimmessung (normal < 120/70, erhöht bis 134/84, Hypertonie ab 135/85).
// Typ (isoliert systolisch / isoliert diastolisch) und Grad: ESH 2023, Grad 2 ab 160/100, Grad 3 ab 180/110.
// Grad 1 beginnt zu Hause schon bei 135/85 statt 140/90 in der Praxis.
export const AMPEL = { red: 'rot', yellow: 'gelb', green: 'grün', blue: 'blau' };

export function diagnosis(sys, dia) {
  const cat = classify(sys, dia);
  if (cat.key === 'low') return { cat, ampel: 'blue', title: 'Niedriger Blutdruck', detail: 'Nur bei Schwindel oder Schwäche relevant.' };
  if (cat.key === 'normal') return { cat, ampel: 'green', title: 'Normal', detail: 'Unter 120/70, nicht erhöht.' };
  if (cat.key === 'elevated') {
    const which = sys >= 120 && dia >= 70 ? 'Ober- und Unterwert' : sys >= 120 ? 'Oberwert' : 'Unterwert';
    return { cat, ampel: 'yellow', title: 'Erhöhter Blutdruck', detail: `${which} über dem Idealbereich, aber unter 135/85.` };
  }
  const sysH = sys >= 135;
  const diaH = dia >= 85;
  const type = sysH && diaH ? 'Hypertonie' : sysH ? 'Isolierte systolische Hypertonie' : 'Isolierte diastolische Hypertonie';
  const grade = (sysH && sys >= 180) || (diaH && dia >= 110) ? 3 : (sysH && sys >= 160) || (diaH && dia >= 100) ? 2 : 1;
  const why = [sysH && `Oberwert ${sys} ab 135`, diaH && `Unterwert ${dia} ab 85`].filter(Boolean).join(', ');
  const detail = grade === 3
    ? 'Nach 5 Minuten Ruhe nachmessen. Bei Brustschmerz, Atemnot, Sehstörung oder Lähmung sofort 112 anrufen.'
    : `${why}${!sysH ? ', Oberwert unauffällig' : ''}${!diaH ? ', Unterwert unauffällig' : ''}.`;
  return { cat, ampel: 'red', grade, title: `${type} Grad ${grade}`, type, detail };
}

// Anteil der Ampelfarben in Prozent.
export function distribution(readings) {
  const out = { green: 0, yellow: 0, red: 0, blue: 0, n: readings.length };
  if (!readings.length) return out;
  for (const r of readings) out[diagnosis(r.sys, r.dia).ampel]++;
  for (const k of ['green', 'yellow', 'red', 'blue']) out[k] = Math.round((out[k] / readings.length) * 100);
  return out;
}

export function reason(sys, dia) {
  if (sys >= 180 || dia >= 110) {
    return 'Nach 5 Minuten Ruhe nachmessen. Bei Brustschmerz, Atemnot, Sehstörung oder Lähmung sofort 112 anrufen.';
  }
  const parts = [];
  if (sys >= 135) parts.push('Oberwert ab 135');
  if (dia >= 85) parts.push('Unterwert ab 85');
  if (parts.length) return parts.join(' und ');
  if (sys < 90 || (dia < 60 && sys < 120)) return 'Niedrig. Nur bei Schwindel oder Schwäche relevant.';
  if (sys >= 120 || dia >= 70) return 'Über dem Idealbereich von unter 120/70';
  return 'Im Idealbereich';
}

export function pulseNote(pulse) {
  if (!pulse) return '';
  if (pulse < 50) return 'Puls unter 50';
  if (pulse > 100) return 'Puls über 100';
  return '';
}

export const pulsePressure = (sys, dia) => sys - dia;
export const meanArterialPressure = (sys, dia) => Math.round(dia + (sys - dia) / 3);

export function parseTs(ts) {
  // ts: 'YYYY-MM-DDTHH:MM' in lokaler Zeit
  const [d, t = '00:00'] = ts.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm] = t.split(':').map(Number);
  return new Date(y, m - 1, day, hh, mm);
}

export function toTs(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

// Morgens = 4:00 bis 11:59 Uhr, sonst abends.
export function partOfDay(ts) {
  const h = parseTs(ts).getHours();
  return h >= 4 && h < 12 ? 'am' : 'pm';
}

export function mean(readings) {
  if (!readings.length) return null;
  const sum = (k) => readings.reduce((a, r) => a + (r[k] || 0), 0);
  const withPulse = readings.filter((r) => r.pulse);
  return {
    sys: Math.round(sum('sys') / readings.length),
    dia: Math.round(sum('dia') / readings.length),
    pulse: withPulse.length ? Math.round(withPulse.reduce((a, r) => a + r.pulse, 0) / withPulse.length) : null,
    n: readings.length,
  };
}

export function inRange(readings, days, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  return readings.filter((r) => {
    const d = parseTs(r.ts);
    return d >= start && d <= now;
  });
}

const dayKey = (ts) => ts.slice(0, 10);

// 7-Tage-Auswertung nach Messprotokoll: Bei mindestens 4 Messtagen
// wird der erste Tag verworfen (Gewöhnungseffekt).
export function sevenDay(readings, now = new Date()) {
  const last7 = inRange(readings, 7, now);
  const days = [...new Set(last7.map((r) => dayKey(r.ts)))].sort();
  let used = last7;
  let droppedFirstDay = false;
  if (days.length >= 4) {
    used = last7.filter((r) => dayKey(r.ts) !== days[0]);
    droppedFirstDay = true;
  }
  const all = mean(used);
  return {
    all,
    am: mean(used.filter((r) => partOfDay(r.ts) === 'am')),
    pm: mean(used.filter((r) => partOfDay(r.ts) === 'pm')),
    days: days.length,
    droppedFirstDay,
    category: all ? classify(all.sys, all.dia) : null,
  };
}

export function assessmentText(m, target = DEFAULT_TARGET) {
  if (!m) return 'In den letzten 7 Tagen gibt es noch keine Messungen.';
  const sysHigh = m.sys >= target.sys;
  const diaHigh = m.dia >= target.dia;
  if (m.sys >= 180 || m.dia >= 110) {
    return 'Dein Mittel liegt im sehr hohen Bereich. Sprich bitte zeitnah mit deiner Ärztin oder deinem Arzt.';
  }
  if (sysHigh && diaHigh) return `Ober- und Unterwert liegen im Schnitt über deinem Zielwert von ${target.sys}/${target.dia}. Sprich das beim nächsten Arzttermin an.`;
  if (diaHigh) return `Dein Oberwert ist unauffällig, aber der Unterwert liegt im Schnitt bei ${target.dia} oder darüber. Sprich das beim nächsten Arzttermin an.`;
  if (sysHigh) return `Dein Unterwert ist unauffällig, aber der Oberwert liegt im Schnitt bei ${target.sys} oder darüber. Sprich das beim nächsten Arzttermin an.`;
  if (m.sys < 90 || m.dia < 60) return 'Dein Mittel ist niedrig. Das ist nur relevant, wenn du dich schwindelig oder schwach fühlst.';
  return `Dein Mittel liegt unter deinem Zielwert von ${target.sys}/${target.dia}.`;
}

export function shareInTarget(readings, target = DEFAULT_TARGET) {
  if (!readings.length) return null;
  const ok = readings.filter((r) => r.sys < target.sys && r.dia < target.dia).length;
  return Math.round((ok / readings.length) * 100);
}

// Mittelwert einer Messserie; leere oder unvollständige Messungen werden ignoriert.
export function seriesMean(measurements) {
  const valid = measurements.filter((m) => m.sys > 0 && m.dia > 0);
  if (!valid.length) return null;
  const pulses = valid.filter((m) => m.pulse > 0);
  return {
    sys: Math.round(valid.reduce((a, m) => a + m.sys, 0) / valid.length),
    dia: Math.round(valid.reduce((a, m) => a + m.dia, 0) / valid.length),
    pulse: pulses.length ? Math.round(pulses.reduce((a, m) => a + m.pulse, 0) / pulses.length) : null,
    n: valid.length,
  };
}

// Plausibilitätsprüfung für Eingaben.
export function validate(sys, dia, pulse) {
  const errors = [];
  if (!(sys >= 60 && sys <= 260)) errors.push('Oberwert zwischen 60 und 260');
  if (!(dia >= 30 && dia <= 160)) errors.push('Unterwert zwischen 30 und 160');
  if (sys && dia && dia >= sys) errors.push('Unterwert muss kleiner als der Oberwert sein');
  if (pulse && !(pulse >= 25 && pulse <= 220)) errors.push('Puls zwischen 25 und 220');
  return errors;
}
