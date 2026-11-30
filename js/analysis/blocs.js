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

// ---------- the same bloc keeps its letter and colour along the strength slider
//
// For one year range the clustering is fixed; only the strength changes which blocs clear it. A
// bloc is followed along the slider as a "lineage": going down from the top step, a bloc continues
// the lineage of the bloc it shares members with one step higher (a bloc that splits further up
// stays one lineage below the split, under the earlier of the two letters). Letters go by how long
// a lineage lasts when the slider moves up: A is the bloc that survives to the highest strength,
// ties going to the closer bloc (higher mean favoritism between members). So moving the slider up,
// the blocs that disappear are always those with the letters furthest from A, and a bloc keeps its
// letter and colour at every step where it exists. Only a new year range gives new letters.

const STEPS = d3.range(STRENGTH.min, STRENGTH.max + STRENGTH.step / 2, STRENGTH.step);

function buildLineages(model, regionOf, borders) {
  const { tree, fav } = model;
  const inside = members => d3.mean(d3.cross(members, members).filter(([a, b]) => a !== b && fav(a, b)), ([a, b]) => fav(a, b).fav);
  const before = (a, b) => b.top - a.top || b.insideTop - a.insideTop;   // earlier letter first

  const lineages = [];
  let above = [];   // [{lineage, members}] one step higher
  for (const t of [...STEPS].reverse()) {
    const groups = tree.strongGroups(t);
    const pairs = [];
    groups.forEach((members, g) => above.forEach(({ lineage, members: up }) => {
      const shared = members.filter(id => up.includes(id)).length;
      if (shared) pairs.push({ g, lineage, shared });
    }));
    pairs.sort((x, y) => before(x.lineage, y.lineage) || y.shared - x.shared);
    const usedGroup = new Set(), usedLineage = new Set(), here = [];
    for (const { g, lineage } of pairs) {
      if (usedGroup.has(g) || usedLineage.has(lineage)) continue;
      usedGroup.add(g);
      usedLineage.add(lineage);
      lineage.steps.set(t, groups[g]);
      here.push({ lineage, members: groups[g] });
    }
    groups.forEach((members, g) => {
      if (usedGroup.has(g)) return;
      const lineage = { top: t, insideTop: inside(members), steps: new Map([[t, members]]) };
      lineages.push(lineage);
      here.push({ lineage, members });
    });
    above = here;
  }
  lineages.sort(before);
  lineages.forEach((l, i) => {
    l.letter = i < 26 ? String.fromCharCode(65 + i) : `Z${i - 25}`;
    l.name = `Group ${l.letter}`;
  });

  // At each step the first MAX_BLOCS lineages present (by letter) are shown.
  const shownAt = new Map(STEPS.map(t => [t, lineages.filter(l => l.steps.has(t)).slice(0, MAX_BLOCS)]));
  assignLineageColours(lineages, shownAt, regionOf, borders);
  return { lineages, shownAt };
}

// One colour per lineage, fixed for the year range. Lineages shown together at some step never
// share a colour; neighbours on the map avoid easily confused colours where possible; a bloc's
// regions still pick its preferred colour first (Nordic teal, Balkan sand, ...).
function assignLineageColours(lineages, shownAt, regionOf, borders) {
  const together = new Map(lineages.map(l => [l, new Set()]));
  for (const shown of shownAt.values()) for (const a of shown) for (const b of shown) if (a !== b) together.get(a).add(b);

  const membersOf = l => new Set([...l.steps.values()].flat());
  const lineagesOf = new Map();
  for (const l of lineages) for (const id of membersOf(l)) {
    if (!lineagesOf.has(id)) lineagesOf.set(id, new Set());
    lineagesOf.get(id).add(l);
  }
  const bordering = new Map(lineages.map(l => [l, new Set()]));
  for (const [a, b] of borders) {
    for (const x of lineagesOf.get(a) ?? []) for (const y of lineagesOf.get(b) ?? []) {
      if (x !== y) { bordering.get(x).add(y); bordering.get(y).add(x); }
    }
  }

  for (const l of lineages) {   // in letter order, so the most lasting blocs get their first choice
    const regions = d3.rollups(l.steps.get(l.top), group => group.length, regionOf).sort((a, b) => b[1] - a[1]);
    const choices = [...new Set([...regions.map(([r]) => REGION_COLOUR[r]).filter(i => i != null), ...PALETTE.keys()])];
    const clash = i => [...together.get(l)].filter(o => o.colourIndex === i).length;
    const confusable = i => [...together.get(l)].some(o => o.colourIndex != null && bordering.get(l).has(o) && similar(i, o.colourIndex));
    const index = choices.find(i => !clash(i) && !confusable(i))
      ?? choices.find(i => !clash(i))
      ?? d3.least(choices, clash);   // more lineages shown together than colours: least shared colour
    l.colourIndex = index;
    l.colour = PALETTE[index];
    l.ink = DARK_INK.has(index) ? '#15151b' : '#ffffff';
  }
}

/**
 * The blocs at a strength threshold, with their colour, letter and name ("Group A"), in letter
 * order. Most countries end up in none, which is fine: they vote differently from year to year.
 * If more blocs clear the threshold than can be shown, the most lasting ones (earliest letters) are kept.
 * @returns {{blocs: object[], hidden: number}} hidden: blocs left out because of MAX_BLOCS
 */
export function describeBlocs(model, threshold, regionOf, borders) {
  model.lineages ??= buildLineages(model, regionOf, borders);
  const { lineages, shownAt } = model.lineages;
  const step = d3.least(STEPS, t => Math.abs(t - threshold));
  const { fav } = model;
  const blocs = shownAt.get(step).map(l => {
    const members = l.steps.get(step);
    const regions = d3.rollups(members, group => group.length, regionOf).sort((a, b) => b[1] - a[1]);
    const inside = d3.mean(d3.cross(members, members).filter(([a, b]) => a !== b && fav(a, b)), ([a, b]) => fav(a, b).fav);
    return { members, regions, inside, pull: inside * (members.length - 1), set: new Set(members),
      letter: l.letter, name: l.name, colour: l.colour, ink: l.ink };
  });
  const present = lineages.filter(l => l.steps.has(step)).length;
  return { blocs, hidden: present - blocs.length };
}
