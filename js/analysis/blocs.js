// Voting blocs, shared by the blocs page (which shows them) and the bias page (which uses them).
//
// The blocs depend on two settings on the blocs page: the year range and the minimum strength.
// The blocs page saves those settings in the browser (localStorage); the bias page reads them and
// finds the same blocs again with the same code. Only the settings are stored, not the blocs,
// so the two pages can never disagree about who is in a bloc.
/* global d3, topojson */

import { pairAverages, pairKey, FIRST_YEAR, LAST_YEAR } from '../shared/data.js';
import { clusterBySimilarity } from './cluster.js';

// ---------- settings shared between the pages

export const BLOC_DEFAULTS = { from: FIRST_YEAR, to: LAST_YEAR, threshold: 2.5 };
export const STRENGTH = { min: 1.5, max: 6, step: 0.5 };   // the slider on the blocs page
const STORE_KEY = 'eurovision-dataviz:blocs';

/** The settings last used on the blocs page, or the defaults. Anything odd falls back to the default. */
export function loadBlocSettings() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { /* no storage, or bad JSON */ }
  const year = v => Number.isInteger(v) && v >= FIRST_YEAR && v <= LAST_YEAR;
  const s = { ...BLOC_DEFAULTS };
  if (saved && year(saved.from) && year(saved.to) && saved.from <= saved.to) {
    s.from = saved.from;
    s.to = saved.to;
  }
  const t = saved?.threshold;
  if (typeof t === 'number' && t >= STRENGTH.min && t <= STRENGTH.max) s.threshold = Math.round(t / STRENGTH.step) * STRENGTH.step;
  return s;
}

export function saveBlocSettings({ from, to, threshold }) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ from, to, threshold })); } catch { /* storage blocked: the bias page uses the defaults */ }
}

// ---------- finding the blocs

/** Pairs of countries that share a border on the map, used to keep bloc colours apart. */
export function countryBorders(topology) {
  const geometries = topology.objects.c.geometries;
  return topojson.neighbors(geometries).flatMap((neighbours, i) => {
    const id = geometries[i].properties.c;
    return neighbours.filter(j => j > i && id && geometries[j].properties.c)
      .map(j => [id, geometries[j].properties.c]);
  });
}

/** The clustering for a year range. Reading it at another strength needs no new clustering. */
export function analyseVotes(votes, from, to) {
  const averages = pairAverages(votes, from, to);
  const fav = (giver, receiver) => averages.get(pairKey(giver, receiver));
  // how much two countries favour each other: the mean of the two directions
  const mutual = (a, b) => {
    const there = fav(a, b), back = fav(b, a);
    return there && back ? (there.fav + back.fav) / 2 : null;
  };

  // Drop countries that met too few of the others. Dropping one can push another
  // below the line, so repeat until nothing changes.
  let ids = [...new Set([...averages.keys()].flatMap(key => key.split('>')))].sort();
  for (;;) {
    const enough = Math.max(8, ids.length / 2);
    const kept = ids.filter(a => ids.filter(b => b !== a && mutual(a, b) != null).length >= enough);
    if (kept.length === ids.length) break;
    ids = kept;
  }

  const tree = clusterBySimilarity(ids, mutual);
  return { ids, fav, mutual, tree, included: new Set(ids) };
}

// Paul Tol's Muted palette: https://sronpersonalpages.nl/~pault/
const PALETTE = ['#44AA99', '#DDCC77', '#332288', '#117733', '#CC6677', '#882255', '#88CCEE', '#999933', '#AA4499'];
const REGION_COLOUR = { Nordic: 0, Balkan: 1, 'Ex-Soviet': 2, Southern: 3, Western: 4, Central: 5 };
export const MAX_BLOCS = 8;
const DARK_INK = new Set([0, 1, 4, 6, 7]);

// Keep these easily confused pairs apart, including teal/rose for red-green colour vision.
const SIMILAR_COLOURS = [[0, 3], [0, 4], [0, 6], [1, 7], [2, 5], [2, 8],
  [3, 4], [3, 7], [4, 8], [5, 8]];
const similar = (a, b) => SIMILAR_COLOURS.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

function assignBlocColours(blocs, borders) {
  const ordered = d3.sort(blocs, bloc => -bloc.members.length);
  const blocByCountry = new Map(ordered.flatMap((bloc, i) => bloc.members.map(id => [id, i])));
  const neighbours = ordered.map(() => new Set());
  for (const [a, b] of borders) {
    const first = blocByCountry.get(a), second = blocByCountry.get(b);
    if (first == null || second == null || first === second) continue;
    neighbours[Math.max(first, second)].add(Math.min(first, second));
  }

  const choices = ordered.map(bloc => [...new Set([
    ...bloc.regions.map(([region]) => REGION_COLOUR[region]).filter(index => index != null),
    ...PALETTE.keys(),
  ])]);
  const assigned = [];
  let best = [], fewestConflicts = Infinity;

  // Try regional preferences first. Backtrack if they put similar colours across a border.
  function search(i, conflicts, used) {
    if (conflicts >= fewestConflicts) return;
    if (i === ordered.length) {
      best = [...assigned];
      fewestConflicts = conflicts;
      return;
    }
    for (const index of choices[i]) {
      const bit = 1 << index;
      if (used & bit) continue;
      let total = conflicts;
      for (const neighbour of neighbours[i]) {
        if (similar(index, assigned[neighbour])) total++;
      }
      assigned[i] = index;
      search(i + 1, total, used | bit);
      if (fewestConflicts === 0) return;
    }
  }

  search(0, 0, 0);
  ordered.forEach((bloc, i) => {
    bloc.colour = PALETTE[best[i]];
    bloc.ink = DARK_INK.has(best[i]) ? '#15151b' : '#ffffff';
  });
}

/**
 * The blocs at a strength threshold, with their colour, letter and name ("Group A").
 * Most countries end up in none, which is fine: they vote differently from year to year.
 * If more blocs clear the threshold than there are colours, the strongest ones are kept.
 * @returns {{blocs: object[], hidden: number}} hidden: blocs left out because of MAX_BLOCS
 */
export function describeBlocs(model, threshold, regionOf, borders) {
  const { tree, fav } = model;
  const all = tree.strongGroups(threshold).map(members => {
    const regions = d3.rollups(members, group => group.length, regionOf).sort((a, b) => b[1] - a[1]);
    const inside = d3.mean(d3.cross(members, members).filter(([a, b]) => a !== b && fav(a, b)), ([a, b]) => fav(a, b).fav);
    // what a member gets from the rest of its bloc in one final: bigger blocs and closer blocs both count
    return { members, regions, inside, pull: inside * (members.length - 1), set: new Set(members) };
  });
  const kept = new Set(d3.sort(all, b => -b.pull).slice(0, MAX_BLOCS));
  const blocs = all.filter(b => kept.has(b));

  assignBlocColours(blocs, borders);
  blocs.forEach((bloc, i) => {
    bloc.letter = String.fromCharCode(65 + i);
    bloc.name = `Group ${bloc.letter}`;
  });
  return { blocs, hidden: all.length - blocs.length };
}
