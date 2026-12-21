/**
 * Datos de la temporada en curso. Actualiza este archivo al empezar cada temporada.
 */
import type { ImageMetadata } from 'astro';
import { load } from 'js-yaml';
import type { RouteKey } from '../i18n/routes';

/**
 * Retratos: se cargan solos desde `src/assets/drivers/`. El archivo debe
 * llamarse como el `id` de la persona, p. ej. `john-cannon.png`.
 */
const portraitFiles = import.meta.glob<ImageMetadata>('../assets/drivers/*.{png,jpg,jpeg,webp}', {
  eager: true,
  import: 'default',
});

function findPortrait(id: string): ImageMetadata | undefined {
  const match = Object.entries(portraitFiles).find(([file]) => file.split('/').pop()!.replace(/\.\w+$/, '') === id);
  return match?.[1];
}

export const season = {
  number: 68,
  car: {
    model: 'Pegaso 268',
    chassis: 'Pegaso 268/3',
  },
  powerUnit: 'Comet 007/1',
};

export interface Person {
  id: string;
  name: string;
  /** Código ISO de país (ES, CA, BE...). Opcional. */
  country?: string;
  /** Dorsal, solo pilotos. */
  number?: number;
  role: 'driver' | 'teamPrincipal';
  page: RouteKey;
  /**
   * Retrato (PNG con fondo transparente, de cintura para arriba). Se rellena
   * solo si existe `src/assets/drivers/<id>.png`. Sin retrato se muestra el dorsal.
   */
  portrait?: ImageMetadata;
}

/**
 * Dorsal y país salen de la parrilla de la temporada en curso
 * (`src/data/grids/<temporada>.yml`, editable en el panel), para que cada
 * dato se cambie en un solo sitio.
 */
const gridFiles = import.meta.glob<string>('./grids/*.yml', { query: '?raw', import: 'default', eager: true });
const currentGrid = (load(gridFiles[`./grids/${season.number}.yml`] ?? '') ?? {}) as {
  drivers?: { id: string; country?: string | null; number?: number | null }[];
};

function fromGrid(id: string) {
  const d = currentGrid.drivers?.find((x) => x.id === id);
  return { country: d?.country ?? undefined, number: d?.number ?? undefined };
}

export const drivers: Person[] = [
  { id: 'john-cannon', name: 'John Cannon', page: 'team/john-cannon' },
  { id: 'remco-raveel', name: 'Remco Raveel', page: 'team/remco-raveel' },
].map((d) => ({
  ...d,
  ...fromGrid(d.id),
  role: 'driver' as const,
  page: d.page as RouteKey,
  portrait: findPortrait(d.id),
}));

export const teamPrincipal: Person = {
  id: 'nicorz',
  name: 'Nicolás Carrasco',
  role: 'teamPrincipal',
  page: 'team/nicorz',
};

/** Entradas del submenú «Equipo», en orden. */
export const teamMenu: { key: RouteKey; label?: string }[] = [
  { key: 'team' }, // Visión general (texto traducido en ui.ts)
  { key: 'team/john-cannon', label: 'John Cannon' },
  { key: 'team/remco-raveel', label: 'Remco Raveel' },
  { key: 'team/nicorz', label: 'nicorz' },
];
