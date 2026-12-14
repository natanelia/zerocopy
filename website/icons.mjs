import { siGithub } from 'simple-icons';

// A 24px stroke grid for the navigation, guide sections and diagram controls.
const paths = {
  right: 'M4 12h16m-7-7 7 7-7 7',
  left: 'M20 12H4m7 7-7-7 7-7',
  external: 'M6 18 18 6M6 6h12v12',
  down: 'm6 9 6 6 6-6',
  search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5L21 21',
  copy: 'M9 9h11v12H9zM5 15H3V3h11v2',
  check: 'm4 12 5 5 11-11',
  menu: 'M3 7h18M3 17h18',
  close: 'M5 5l14 14M19 5 5 19',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.5 4.5 6 6m12 12 1.5 1.5m0-15L18 6M6 18l-1.5 1.5',
  moon: 'M21 14a9.5 9.5 0 0 1-11-11A9.5 9.5 0 1 0 21 14Z',
  pause: 'M8.5 5v14m7-14v14',
  play: 'm6 4 13 8-13 8Z',
  book: 'M3 4h5a4 4 0 0 1 4 4v13a4 4 0 0 0-4-4H3zm18 0h-5a4 4 0 0 0-4 4v13a4 4 0 0 1 4-4h5z',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  terminal: 'm4 5 7 7-7 7m9 0h7',
  layers: 'M2 7 12 2l10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  cube: 'M3 7 12 2l9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10',
  branch: 'M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm14 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm-7 14a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 8v1q0 3 3 3h8q3 0 3-3V8m-7 4v4',
  browser: 'M2 4h20v16H2zM2 9h20M6 6.5h.1m2.9 0h.1M8 16l3-3m2 3 3-3',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  graph: 'M4 20v-7m5 7V5m5 15V9m5 11V2',
  compare: 'M3 7h18l-4-4m4 14H3l4 4',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  file: 'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h4',
  download: 'M12 2v12m-5-5 5 5 5-5M4 15v5h16v-5',
  refresh: 'M21 6v6h-6m-12 6v-6h6M4 8a9 9 0 0 1 17 4M3 12a9 9 0 0 0 17 4',
};

export function logo({ path }, size = 22) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="${path}"/></svg>`;
}
export function icon(name, size = 18) {
  if (name === 'github') return logo(siGithub, size);
  if (!paths[name]) throw new Error('Unknown icon ' + name);
  return `<svg class="icon icon-${name}" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="${paths[name]}"/></svg>`;
}
