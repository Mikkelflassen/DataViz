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
  return { ids, fav, mutual, tree, included: new Set(ids), votes, from, to };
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

// ---------- the same bloc keeps its colour whatever the sliders say, and its letter along the strength slider
//
// 1. Along the strength slider a bloc is followed as a "lineage". The blocs that still exist at the
//    top step (+6.0) get the first letters, A, B, C, ... (ties: the closer bloc, i.e. higher mean
//    favoritism between members). Going down they grow, and keep their letter and colour. Going
//    down from the top, a bloc continues the most lasting lineage it shares members with one step
//    higher, so when two blocs merge, the merged bloc keeps the earlier letter. Seen from below:
//    when a bloc splits as the slider moves up, the part with the earlier letter keeps it and the
//    other part comes out with its own letter (one that is not in use there) and its own colour.
// 2. Letters, per year range: by how long a lineage lasts as the slider moves up (A survives to the
//    highest strength; ties: the closer bloc). So
//    moving the slider up, the blocs that disappear are always those with the letters furthest from
//    A, and along the strength slider a bloc never changes letter. A fixed letter for every year
//    range is not possible together with that rule: which bloc outlasts which depends on the years
//    (Estonia-Finland outlasts Slovenia-Croatia-Bosnia in some ranges, the reverse in others).
// 3. Colours follow the bloc across year ranges as well. They are fixed once on the full range
//    (1957-2023), keeping apart blocs that are shown together there or in the preset ranges. In any
//    year range, a lineage takes the colour of the full-range lineage it shares the most countries
//    with (overlap of their members at the strongest step, or else of all their members, at least half). Only if two blocs shown together would get
//    the same colour, or a bloc has no full-range match, is another colour picked.

const STEPS = d3.range(STRENGTH.min, STRENGTH.max + STRENGTH.step / 2, STRENGTH.step);
const PRESETS = [[1975, 2003], [2004, 2015], [2016, 2023]];   // the preset buttons on the blocs page
const MIN_OVERLAP = 1 / 2;   // Jaccard overlap of member lists to count as the same bloc in another year range

function traceLineages(model) {
  const { tree, fav } = model;
  const inside = members => d3.mean(d3.cross(members, members).filter(([a, b]) => a !== b && fav(a, b)), ([a, b]) => fav(a, b).fav);
  const lasting = (a, b) => b.top - a.top || b.insideTop - a.insideTop;

  const lineages = [];
  let above = [];   // [{lineage, members}] one step higher
  for (const t of [...STEPS].reverse()) {
    const groups = tree.strongGroups(t);
    const pairs = [];
    groups.forEach((members, g) => above.forEach(({ lineage, members: up }) => {
      const shared = members.filter(id => up.includes(id)).length;
      if (shared) pairs.push({ g, lineage, shared });
    }));
    pairs.sort((x, y) => lasting(x.lineage, y.lineage) || y.shared - x.shared);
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
  for (const l of lineages) {
    l.everyone = new Set([...l.steps.values()].flat());
    l.core = new Set(l.steps.get(l.top));
  }
  return lineages.sort(lasting);
}

const letterOf = i => (i < 26 ? String.fromCharCode(65 + i) : `Z${i - 25}`);
const jaccard = (a, b) => { let both = 0; for (const id of a) if (b.has(id)) both++; return both / (a.size + b.size - both); };

// At each step the first MAX_BLOCS lineages present (by letter) are shown.
const shownPerStep = lineages => new Map(STEPS.map(t => [t, lineages.filter(l => l.steps.has(t)).slice(0, MAX_BLOCS)]));

let reference = null;   // {votes, lineages} for the full year range, worked out once

// For each lineage of a year range: the full-range lineage it shares the most countries with, if any.
function matchToReference(lineages) {
  // the core (members at the strongest step) counts first: that is the bloc people recognise
  const overlap = (l, r) => Math.max(jaccard(l.core, r.core), jaccard(l.everyone, r.everyone) - 0.01);
  const pairs = lineages.flatMap(l => reference.lineages.map(r => ({ l, r, overlap: overlap(l, r) })))
    .filter(p => p.overlap >= MIN_OVERLAP)
    .sort((x, y) => y.overlap - x.overlap || x.r.rank - y.r.rank);
  const taken = new Set();
  for (const { l, r } of pairs) {
    if (l.match || taken.has(r)) continue;
    l.match = r;
    taken.add(r);
  }
}

function buildLineages(model, regionOf, borders) {
  const isFull = m => m.from === FIRST_YEAR && m.to === LAST_YEAR;
  if (!reference || reference.votes !== model.votes) {
    const full = isFull(model) ? model : analyseVotes(model.votes, FIRST_YEAR, LAST_YEAR);
    const lineages = traceLineages(full);
    lineages.forEach((l, i) => { l.rank = i; });
    reference = { votes: model.votes, lineages };
    // blocs shown together in the preset ranges should not share a colour either
    const extra = [];
    for (const [from, to] of PRESETS) {
      const local = traceLineages(analyseVotes(model.votes, from, to));
      matchToReference(local);
      for (const shown of shownPerStep(local).values()) extra.push(shown.filter(l => l.match).map(l => l.match));
    }
    assignColours(lineages, [...shownPerStep(lineages).values(), ...extra], regionOf, borders);
  }

  const lineages = isFull(model) ? reference.lineages : traceLineages(model);   // traceLineages sorts by how long they last
  if (!isFull(model)) {
    matchToReference(lineages);
    for (const l of lineages) l.colourIndex = l.match?.colourIndex;
    assignColours(lineages, [...shownPerStep(lineages).values()], regionOf, borders);
  }
  lineages.forEach((l, i) => {
    l.letter = letterOf(i);
    l.name = `Group ${l.letter}`;
  });
  return { lineages, shownAt: shownPerStep(lineages) };
}

// One colour per lineage. A lineage that already has one (from the full range) keeps it unless a
// bloc shown together with it already uses it. Otherwise: never the colour of a bloc shown
// together with it, easily confused colours kept off neighbours on the map where possible, and a
// bloc's regions pick its preferred colour first (Nordic teal, Balkan sand, ...).
function assignColours(lineages, shownSets, regionOf, borders) {
  const together = new Map(lineages.map(l => [l, new Set()]));
  for (const shown of shownSets) for (const a of shown) for (const b of shown) if (a !== b) together.get(a)?.add(b);

  const lineagesOf = new Map();
  for (const l of lineages) for (const id of l.everyone) {
    if (!lineagesOf.has(id)) lineagesOf.set(id, new Set());
    lineagesOf.get(id).add(l);
  }
  const bordering = new Map(lineages.map(l => [l, new Set()]));
  for (const [a, b] of borders) {
    for (const x of lineagesOf.get(a) ?? []) for (const y of lineagesOf.get(b) ?? []) {
      if (x !== y) { bordering.get(x).add(y); bordering.get(y).add(x); }
    }
  }

  const done = new Set();
  for (const l of lineages) {   // in letter order, so the most lasting blocs get their first choice
    const others = [...together.get(l)].filter(o => done.has(o));
    const clash = i => others.filter(o => o.colourIndex === i).length;
    const confusable = i => others.some(o => bordering.get(l).has(o) && similar(i, o.colourIndex));
    if (l.colourIndex == null || clash(l.colourIndex)) {
      const regions = d3.rollups(l.steps.get(l.top), group => group.length, regionOf).sort((a, b) => b[1] - a[1]);
      const choices = [...new Set([...regions.map(([r]) => REGION_COLOUR[r]).filter(i => i != null), ...PALETTE.keys()])];
      l.colourIndex = choices.find(i => !clash(i) && !confusable(i))
        ?? choices.find(i => !clash(i))
        ?? d3.least(choices, clash);   // more blocs shown together than colours: least shared colour
    }
    l.colour = PALETTE[l.colourIndex];
    l.ink = DARK_INK.has(l.colourIndex) ? '#15151b' : '#ffffff';
    done.add(l);
  }
}

/**
 * The blocs at a strength threshold, with their colour, letter and name, in letter order. The name
 * is "Group A", or for a bloc of two countries simply their names ("Greece – Cyprus"). Most countries end up in none, which is fine: they vote differently from year to year.
 * If more blocs clear the threshold than can be shown, the most lasting ones (earliest letters) are kept.
 * @returns {{blocs: object[], hidden: number}} hidden: blocs left out because of MAX_BLOCS
 */
export function describeBlocs(model, threshold, regionOf, borders, nameOf = id => id) {
  model.lineages ??= buildLineages(model, regionOf, borders);
  const { lineages, shownAt } = model.lineages;
  const step = d3.least(STEPS, t => Math.abs(t - threshold));
  const { fav } = model;
  const blocs = shownAt.get(step).map(l => {
    const members = l.steps.get(step);
    const regions = d3.rollups(members, group => group.length, regionOf).sort((a, b) => b[1] - a[1]);
    const inside = d3.mean(d3.cross(members, members).filter(([a, b]) => a !== b && fav(a, b)), ([a, b]) => fav(a, b).fav);
    return { members, regions, inside, pull: inside * (members.length - 1), set: new Set(members),
      letter: l.letter, name: members.length === 2 ? members.map(nameOf).join(' – ') : l.name, pair: members.length === 2,
      colour: l.colour, ink: l.ink };
  });
  const present = lineages.filter(l => l.steps.has(step)).length;
  return { blocs, hidden: present - blocs.length };
}
