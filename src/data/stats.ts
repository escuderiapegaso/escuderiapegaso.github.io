/**
 * Cifras calculadas a partir de los resultados guardados:
 *  - la temporada de un piloto, carrera a carrera;
 *  - la clasificación del campeonato (pilotos y constructores);
 *  - las cifras de toda su carrera (las anteriores a la web + las calculadas).
 */
import { getCollection, getEntry } from 'astro:content';
import type { Race } from './calendar';
import { season } from './team';
import {
  getGrid,
  getSeasonResults,
  qualifyingRows,
  raceRows,
  type GridDriver,
  type LoadedGrid,
  type Row,
  type Team,
} from './races';

/* ---------- Temporada en curso ---------- */

export interface SeasonRace {
  race: Race;
  quali: Row[];
  result: Row[];
}

export interface SeasonData {
  grid: LoadedGrid;
  /** Carreras con resultados de carrera, en el orden del calendario. */
  raced: SeasonRace[];
}

/** Carga una temporada; las carreras sin resultados de carrera se dejan fuera. */
export async function getSeasonData(seasonNumber: number = season.number): Promise<SeasonData> {
  const grid = await getGrid(seasonNumber);
  const raced: SeasonRace[] = [];
  for (const { race, results } of await getSeasonResults(seasonNumber)) {
    if (!results) continue;
    const where = `src/data/results/${seasonNumber}/${race.circuit}.yml`;
    const result = raceRows(results, grid, where);
    if (!result.length) continue;
    raced.push({ race, quali: qualifyingRows(results, grid, where), result });
  }
  return { grid, raced };
}

export interface DriverRace {
  race: Race;
  quali?: Row;
  result?: Row;
  points: number;
  /** Puntos acumulados tras esta carrera. */
  total: number;
}

export interface Tally {
  starts: number;
  wins: number;
  podiums: number;
  poles: number;
  fastestLaps: number;
  points: number;
  /** Mejor posición en carrera (undefined si no ha terminado ninguna). */
  best?: number;
}

const emptyTally = (): Tally => ({ starts: 0, wins: 0, podiums: 0, poles: 0, fastestLaps: 0, points: 0 });

function add(t: Tally, quali: Row | undefined, result: Row | undefined) {
  if (quali?.pos === 1) t.poles++;
  if (!result) return;
  t.starts++;
  t.points += result.points ?? 0;
  if (result.fastestLap) t.fastestLaps++;
  if (result.pos) {
    if (result.pos === 1) t.wins++;
    if (result.pos <= 3) t.podiums++;
    t.best = t.best === undefined ? result.pos : Math.min(t.best, result.pos);
  }
}

/** La temporada de un piloto: cada carrera disputada y las cifras totales. */
export function driverSeason(data: SeasonData, driverId: string): { races: DriverRace[]; tally: Tally } {
  const tally = emptyTally();
  let total = 0;
  const list = data.raced.map(({ race, quali, result }) => {
    const q = quali.find((r) => r.driver.id === driverId);
    const r = result.find((x) => x.driver.id === driverId);
    add(tally, q, r);
    const points = r?.points ?? 0;
    total += points;
    return { race, quali: q, result: r, points, total };
  });
  return { races: list, tally };
}

/* ---------- Clasificación del campeonato ---------- */

export interface DriverStanding {
  pos: number;
  driver: GridDriver;
  team: Team;
  points: number;
  wins: number;
  podiums: number;
}

export interface TeamStanding {
  pos: number;
  team: Team;
  points: number;
  wins: number;
}

/**
 * Desempate (como en la F1): más victorias, luego más segundos puestos,
 * luego más terceros… Si sigue el empate, por orden alfabético.
 */
function byCountback<T extends { points: number; finishes: number[]; name: string }>(a: T, b: T): number {
  if (b.points !== a.points) return b.points - a.points;
  const n = Math.max(a.finishes.length, b.finishes.length);
  for (let i = 0; i < n; i++) {
    const d = (b.finishes[i] ?? 0) - (a.finishes[i] ?? 0);
    if (d) return d;
  }
  return a.name.localeCompare(b.name);
}

export function standings(data: SeasonData): { drivers: DriverStanding[]; teams: TeamStanding[] } {
  type Acc = { points: number; finishes: number[]; name: string; podiums: number };
  const driverAcc = new Map<string, Acc>();
  const teamAcc = new Map<string, Acc>();
  const get = (map: Map<string, Acc>, id: string, name: string) => {
    let a = map.get(id);
    if (!a) map.set(id, (a = { points: 0, finishes: [], name, podiums: 0 }));
    return a;
  };

  // Todos los pilotos y equipos de la parrilla, aunque aún no hayan puntuado
  for (const d of data.grid.drivers.values()) get(driverAcc, d.id, d.name);
  for (const t of data.grid.teams.values()) get(teamAcc, t.id, t.name);

  for (const { result } of data.raced) {
    for (const r of result) {
      for (const a of [get(driverAcc, r.driver.id, r.driver.name), get(teamAcc, r.team.id, r.team.name)]) {
        a.points += r.points ?? 0;
        if (r.pos) {
          a.finishes[r.pos - 1] = (a.finishes[r.pos - 1] ?? 0) + 1;
          if (r.pos <= 3) a.podiums++;
        }
      }
    }
  }

  const drivers = [...driverAcc.entries()]
    .sort(([, a], [, b]) => byCountback(a, b))
    .map(([id, a], i) => {
      const driver = data.grid.drivers.get(id)!;
      return {
        pos: i + 1,
        driver,
        team: data.grid.teams.get(driver.team)!,
        points: a.points,
        wins: a.finishes[0] ?? 0,
        podiums: a.podiums,
      };
    });

  const teams = [...teamAcc.entries()]
    .sort(([, a], [, b]) => byCountback(a, b))
    .map(([id, a], i) => ({ pos: i + 1, team: data.grid.teams.get(id)!, points: a.points, wins: a.finishes[0] ?? 0 }));

  return { drivers, teams };
}

/* ---------- Toda la carrera deportiva ---------- */

export interface CareerStats extends Tally {
  titles: number;
  /** Hasta qué temporada llegan las cifras escritas a mano (si las hay). */
  manualUntil?: number;
  /** Primera temporada calculada a partir de los resultados. */
  computedFrom?: number;
}

type Before = {
  season?: number;
  starts?: number;
  wins?: number;
  podiums?: number;
  poles?: number;
  fastestLaps?: number;
  points?: number;
  titles?: number;
};

/**
 * Suma las cifras escritas en la ficha del piloto (hasta `before.season`) y
 * las calculadas de todas las temporadas posteriores que tengan resultados.
 */
export async function careerStats(driverId: string, before?: Before): Promise<CareerStats> {
  const keys = ['starts', 'wins', 'podiums', 'poles', 'fastestLaps', 'points', 'titles'] as const;
  const hasManual = !!before && keys.some((k) => before[k] !== undefined);
  const until = hasManual ? (before!.season ?? season.number - 1) : undefined;

  const total: CareerStats = { ...emptyTally(), titles: 0, manualUntil: until };
  if (hasManual) for (const k of keys) total[k] += before![k] ?? 0;

  // Temporadas con resultados guardados (carpetas de src/data/results)
  const all = await getCollection('results');
  const seasons = [...new Set(all.map((e) => Number(e.id.split('/')[0])))]
    .filter((s) => Number.isFinite(s) && (until === undefined || s > until))
    .sort((a, b) => a - b);

  for (const s of seasons) {
    if (!(await getEntry('grids', String(s)))) continue;
    const grid = await getGrid(s);
    if (!grid.drivers.has(driverId)) continue;
    for (const entry of all.filter((e) => e.id.startsWith(`${s}/`))) {
      const where = `src/data/results/${entry.id}.yml`;
      const result = raceRows(entry.data, grid, where).find((r) => r.driver.id === driverId);
      const quali = qualifyingRows(entry.data, grid, where).find((r) => r.driver.id === driverId);
      if (result || quali) total.computedFrom ??= s;
      add(total, quali, result);
    }
  }
  return total;
}

/** Número de la ronda tras la última carrera disputada (o 0). */
export function lastRound(data: SeasonData): number {
  return data.raced.at(-1)?.race.round ?? 0;
}
