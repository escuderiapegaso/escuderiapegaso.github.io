/**
 * Lector de resultados copiados de My Racing Career (MRC).
 *
 * Al seleccionar la tabla «Resultats» de MRC y copiarla, cada piloto ocupa
 * un bloque de líneas:
 *
 *     8
 *     Canadà J. Cannon The best driver in the country
 *     01:23.239
 *     +00.187 (+0.012)
 *
 *  - posición
 *  - país + nombre abreviado (+ distinciones de MRC, que se ignoran)
 *  - tiempo
 *  - diferencia (se ignora: MRC la da por grupos; la web la calcula)
 *
 * En carrera, el tiempo es el total («01:31:13.238») o un estado:
 *
 *     19                        26
 *     Brasil B. Reckziegell     Estats Units d'Amèrica M. Clara
 *     LAPPED                    DNF
 *     +1 laps                   +20 laps
 *
 * Este archivo no depende del navegador, así que también se puede probar con Node.
 */

/** Distinciones que MRC añade tras el nombre del piloto. */
export const BADGES = ['The best driver in the country'];

/**
 * Erratas de MRC que se corrigen al leer: [como sale en MRC, como debe quedar].
 * Se sustituyen palabras completas, sin distinguir mayúsculas.
 */
export const CORRECTIONS = [['Reckziegell', 'Reckziegel']];

/** Aplica las correcciones de CORRECTIONS a una línea de MRC. */
export function applyCorrections(line) {
  let out = line;
  for (const [from, to] of CORRECTIONS) {
    const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'giu'), to);
  }
  return out;
}

/** Letras que no se descomponen con NFD (ł, ø…). */
const SPECIAL = { ł: 'l', Ł: 'l', ø: 'o', Ø: 'o', đ: 'd', Đ: 'd', ß: 'ss', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', ı: 'i' };

/** Texto en minúsculas, sin acentos y con espacios simples, para comparar nombres. */
export function normalize(text) {
  return String(text ?? '')
    .replace(/[łŁøØđĐßæÆœŒı]/g, (c) => SPECIAL[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Identificador a partir de un nombre: «Mitja Prevodnik» → «mitja-prevodnik». */
export function slugify(text) {
  return normalize(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Quita las distinciones de MRC del final de la línea del piloto. */
export function stripBadges(line) {
  let out = line.trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const badge of BADGES) {
      if (normalize(out).endsWith(normalize(badge))) {
        out = out.slice(0, out.length - badge.length).trim();
        changed = true;
      }
    }
  }
  return out;
}

/**
 * Separa país y nombre: «Estats Units d'Amèrica M. Clara» → { country, name }.
 * MRC escribe el nombre como «Inicial. Apellido».
 */
export function splitCountryName(line) {
  const clean = stripBadges(line);
  const m = clean.match(/^(.*?)\s*(\p{Lu}\.\s*\S.*)$/u);
  if (!m) return { country: '', name: clean };
  return { country: m[1].trim(), name: m[2].trim() };
}

/** Formas en que MRC puede escribir a un piloto de la parrilla. */
export function nameKeys(driver) {
  const keys = new Set();
  if (driver.mrc) keys.add(normalize(driver.mrc));
  if (driver.name) {
    keys.add(normalize(driver.name));
    const words = driver.name.trim().split(/\s+/);
    if (words.length > 1) {
      const initial = `${words[0][0]}.`;
      // «Clecio Osvaldo Pinto» → «C. Osvaldo Pinto», «C. Pinto»
      for (let i = 1; i < words.length; i++) {
        const rest = words.slice(i);
        if (rest.length === 1 && /^[IVX]+$/.test(rest[0])) continue; // solo «III»
        keys.add(normalize(`${initial} ${rest.join(' ')}`));
      }
    }
  }
  return [...keys].filter(Boolean);
}

/**
 * Busca el piloto de la parrilla que corresponde a una línea de MRC.
 * Devuelve { driver } si hay uno claro, { ambiguous: [...] } si hay empate,
 * o {} si no se reconoce.
 */
export function matchDriver(line, drivers) {
  const text = ` ${normalize(stripBadges(line))} `;
  let best = [];
  let bestLen = 0;
  for (const d of drivers) {
    for (const key of nameKeys(d)) {
      if (!text.includes(` ${key} `)) continue;
      if (key.length > bestLen) {
        best = [d];
        bestLen = key.length;
      } else if (key.length === bestLen && !best.includes(d)) {
        best.push(d);
      }
    }
  }
  if (best.length === 1) return { driver: best[0] };
  if (best.length > 1) return { ambiguous: best };
  return {};
}

/** Tiempo de MRC a formato de la web: «01:23.052» → «1:23.052». */
export function normalizeTime(text) {
  const t = text.trim().replace(',', '.');
  if (!/^(\d{1,2}:){0,2}\d{1,2}\.\d{1,3}$/.test(t)) return undefined;
  return t.replace(/^0+(\d)/, '$1');
}

/**
 * Separa el texto pegado en un bloque por posición:
 * [{ pos, line, country, name, rest: [líneas siguientes] }].
 */
function readBlocks(text) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean);

  const blocks = [];
  let cur = null;
  for (const line of lines) {
    if (/^\d{1,2}$/.test(line)) {
      cur = { pos: Number(line), line: '', country: '', name: '', rest: [] };
      blocks.push(cur);
      continue;
    }
    if (!cur) continue; // cabecera («Resultats»…)
    if (!cur.line) {
      cur.line = applyCorrections(line);
      Object.assign(cur, splitCountryName(cur.line));
      continue;
    }
    cur.rest.push(line);
  }
  return blocks;
}

/** Avisos comunes a las dos sesiones. */
function blockWarnings(rows) {
  const warnings = [];
  rows.forEach((r, i) => {
    if (r.pos !== i + 1) warnings.push(`Se esperaba la posición ${i + 1} y aparece la ${r.pos}.`);
    if (!r.line) warnings.push(`La posición ${r.pos} no tiene piloto.`);
    if (r.extra.length) warnings.push(`Posición ${r.pos}: no entiendo «${r.extra.join(' · ')}».`);
  });
  if (!rows.length) warnings.push('No he encontrado ninguna posición. ¿Has copiado la tabla «Resultats»?');
  return warnings;
}

/**
 * Lee el texto pegado de una clasificación.
 * Devuelve { rows: [{ pos, line, country, name, time, extra }], warnings: [] }.
 */
export function parseQualifying(text) {
  const rows = readBlocks(text).map(({ rest, ...b }) => {
    let time;
    const extra = [];
    for (const l of rest) {
      if (l.startsWith('+')) continue; // diferencia de MRC
      const t = time ? undefined : normalizeTime(l);
      if (t) time = t;
      else extra.push(l);
    }
    return { ...b, time, status: 'finished', extra };
  });
  return { rows, warnings: blockWarnings(rows) };
}

/**
 * Lee el texto pegado de una carrera.
 * Cada fila: { pos, line, country, name, time, status, lapsDown, extra }
 *  - status «finished»: terminó en la vuelta del líder (con su tiempo total)
 *  - status «lapped»:   terminó doblado («LAPPED», lapsDown = vueltas perdidas)
 *  - status «dnf»:      abandono («DNF», lapsDown = vueltas que le faltaron)
 */
export function parseRace(text) {
  const rows = readBlocks(text).map(({ rest, ...b }) => {
    let time;
    let status = 'finished';
    let lapsDown;
    const extra = [];
    for (const l of rest) {
      const laps = l.match(/^\+\s*(\d+)\s*(laps?|voltes?|vueltas?)$/i);
      if (laps) {
        lapsDown = Number(laps[1]);
        continue;
      }
      if (l.startsWith('+')) continue; // diferencia de tiempo con el ganador
      if (/^lapped$/i.test(l)) {
        status = 'lapped';
        continue;
      }
      if (/^(dnf|ret|retired)$/i.test(l)) {
        status = 'dnf';
        continue;
      }
      const t = time ? undefined : normalizeTime(l);
      if (t) time = t;
      else extra.push(l);
    }
    if (status === 'finished' && lapsDown) status = 'lapped';
    return { ...b, time, status, lapsDown, extra };
  });

  const warnings = blockWarnings(rows);
  rows.forEach((r, i) => {
    if (r.status === 'finished' && !r.time) warnings.push(`Posición ${r.pos}: terminó pero no tiene tiempo.`);
    if (r.status === 'lapped' && r.lapsDown === undefined) warnings.push(`Posición ${r.pos}: está doblado, pero no sé por cuántas vueltas.`);
    if (r.status !== 'dnf' && rows.slice(0, i).some((p) => p.status === 'dnf'))
      warnings.push(`Posición ${r.pos}: aparece después de un abandono.`);
  });
  if (rows[0] && rows[0].status !== 'finished') warnings.push('El primero no tiene tiempo total. ¿Es una carrera completa?');
  return { rows, warnings };
}

/** ¿El texto pegado parece una carrera? (tiempo total h:mm:ss, doblados o abandonos) */
export function looksLikeRace(text) {
  return /^\s*(\d{1,2}:\d{2}:\d{2}\.\d+|LAPPED|DNF)\s*$/im.test(String(text ?? ''));
}

/** Código de país a partir del nombre que da MRC (en catalán, castellano o inglés). */
export function countryCode(name, map) {
  return map[normalize(name)] ?? '';
}
