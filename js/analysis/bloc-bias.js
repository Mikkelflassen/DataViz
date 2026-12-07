// Extra points to countries in the same bloc, by voting system or by time period (the bias page).
//
// The blocs come from the blocs page (analysis/blocs.js), so they change with its sliders. That
// is why this is worked out in the browser and not ahead of time in scripts/build_data.py.
//
// "Extra points" for one vote = the points a country gave a song minus the average the OTHER
// countries gave that same song, standardised to the 12-point scale: each year's points are scaled
// so their spread (standard deviation) matches an average 1975-2015 final, as in shared/data.js.
// From 2016 the jury and the televote are separate sets, each scaled on its own and compared with
// the other juries / other televotes. Four kinds of vote, each only from years in which every
// country voted that way (source: "Voting at the Eurovision Song Contest", Wikipedia): juries
// 1957-1996, televote 2004-2008, and the jury and televote sets of 2016-2023.
//
// The bars can also be split by time period instead of kind of vote (PERIODS): then every vote in
// the period counts, whoever cast it, with the total points a country gave (jury and televote
// together from 2016). The periods follow the big changes in the voting system: the early jury
// systems up to 1974, the 12-point system 1975-2003, semi-finals and many new countries
// 2004-2015, and the split jury/televote vote from 2016.
//
// A bar per bloc and kind of vote (or period): the votes a member gave to another member of the
// same bloc. Every other vote (between two blocs, or from or to a country in no bloc) is left out.
//
// Some blocs barely met in some periods (many countries only joined in the 1990s), so a plain
// average of a few votes is mostly noise. Two standard tools make those bars usable:
//  - standard error: a cluster bootstrap that resamples whole contests (votes in one final are not
//    independent), 2000 rounds, fixed seed; never below the plain s/sqrt(n) of the votes, which
//    also covers a bloc seen in a single contest, where a bootstrap cannot vary;
//  - partial pooling (empirical Bayes): each bloc's average is pulled towards the average of all
//    blocs for the same kind of vote, with weight w = tau^2 / (tau^2 + se^2), where tau^2 is how
//    much the blocs really differ (method of moments: the vote-weighted spread of the bloc averages
//    minus their average squared standard error). A bloc with many votes keeps w close to 1; one
//    with a few votes leans on the shared average. With fewer than three blocs that have votes in
//    a period there is too little to estimate tau from (the James-Stein / empirical Bayes
//    shrinkage needs at least three groups), so those bars are left unpooled (w = 1).
//    95% interval: estimate +/- 1.96 * sqrt(w * se^2 + (1 - w)^2 * se_prior^2), where se_prior is
//    the standard error of the shared average itself (Morris 1983). The second term matters when
//    the blocs differ less than their noise: then tau^2 comes out at zero, w is zero, every bar
//    equals the shared average, and the interval is how certain that average is. (Without it the
//    interval shrank to nothing, e.g. televote 2004-2008 at minimum strength 4.5 and up, where
//    every bar was +7.5 with no line.)
/* global d3 */

import { REFERENCE_YEARS } from '../shared/data.js';

export const KINDS = [
  { key: 'jury-old', label: 'Juries 1957–1996', from: 1957, to: 1996, split: false, field: 'points' },
  { key: 'jury-new', label: 'Jury 2016–2023', from: 2016, to: 2023, split: true, field: 'jury' },
  { key: 'tele-old', label: 'Televote 2004–2008', from: 2004, to: 2008, split: false, field: 'points' },
  { key: 'tele-new', label: 'Televote 2016–2023', from: 2016, to: 2023, split: true, field: 'tele' },
];
export const PERIODS = [
  { key: 'p1957', label: '1957–1974', from: 1957, to: 1974, split: false, field: 'points' },
  { key: 'p1975', label: '1975–2003', from: 1975, to: 2003, split: false, field: 'points' },
  { key: 'p2004', label: '2004–2015', from: 2004, to: 2015, split: false, field: 'points' },
  { key: 'p2016', label: '2016–2023', from: 2016, to: 2023, split: false, field: 'points' },
];
const BOOTSTRAP = 2000;

/**
 * Extra points of every vote, per kind of vote and year. Does not depend on the blocs, so it is
 * worked out once.
 * @param votes  loadVotes(): every vote in a final (no rest-of-world televote)
 * @param split  loadJuryTelevote(): 2016-2023 with jury and televote apart
 * @returns {Map<string, Map<number, {giver: string, receiver: string, extra: number}[]>>}
 */
export function extraPointsByKind(votes, split, kinds = KINDS) {
  const spread = d3.rollup(votes, rows => d3.deviation(rows, r => r.points), v => v.year);
  const [refFrom, refTo] = REFERENCE_YEARS;
  const reference = d3.mean([...spread].filter(([year]) => year >= refFrom && year <= refTo), ([, sd]) => sd);
  const splitVotes = split.filter(v => v.giver !== 'wld' && v.jury != null);

  const out = new Map();
  for (const kind of kinds) {
    const source = (kind.split ? splitVotes : votes).filter(v => v.year >= kind.from && v.year <= kind.to);
    const years = new Map();
    for (const [year, rows] of d3.group(source, v => v.year)) {
      const k = reference / d3.deviation(rows, r => r[kind.field]);
      const song = d3.rollup(rows, g => ({ sum: d3.sum(g, r => r[kind.field]), n: g.length }), r => r.receiver);
      years.set(year, rows.map(r => {
        const { sum, n } = song.get(r.receiver);
        return { giver: r.giver, receiver: r.receiver, extra: k * (r[kind.field] - (sum - r[kind.field]) / (n - 1)) };
      }));
    }
    out.set(kind.key, years);
  }
  return out;
}

/**
 * One bar per bloc (by name) and per kind of vote.
 * @returns {Map<string, Map<string, {raw, n, contests, first, last, se, w, est, lo, hi}>>}
 *          bloc name -> kind key -> bar; a bloc whose members never voted for each other in a
 *          period has no bar for that kind.
 */
export function blocBars(extra, blocs, kinds = KINDS) {
  const blocOf = new Map(blocs.flatMap(b => b.members.map(id => [id, b.name])));
  const bars = new Map(blocs.map(b => [b.name, new Map()]));
  const random = d3.randomLcg(1);   // fixed seed: the same blocs always give the same intervals

  for (const kind of kinds) {
    const per = new Map();   // bloc -> year -> extra points of each vote
    for (const [year, rows] of extra.get(kind.key)) {
      for (const r of rows) {
        const key = blocOf.get(r.giver);
        if (!key || key !== blocOf.get(r.receiver)) continue;   // not within one bloc
        if (!per.has(key)) per.set(key, new Map());
        const byYear = per.get(key);
        if (!byYear.has(year)) byYear.set(year, []);
        byYear.get(year).push(r.extra);
      }
    }

    const stats = new Map();
    for (const [key, years] of per) {
      const all = [...years.values()].flat();
      const n = all.length, raw = d3.mean(all);
      const clusters = [...years.values()].map(v => [d3.sum(v), v.length]);
      const boot = d3.range(BOOTSTRAP).map(() => {
        let sum = 0, count = 0;
        for (let i = 0; i < clusters.length; i++) {
          const [s, c] = clusters[Math.floor(random() * clusters.length)];
          sum += s;
          count += c;
        }
        return sum / count;
      });
      const se = Math.max(d3.deviation(boot) ?? 0, n > 1 ? d3.deviation(all) / Math.sqrt(n) : 0);
      stats.set(key, { raw, n, contests: clusters.length, first: d3.min(years.keys()), last: d3.max(years.keys()), se });
    }

    const own = [...stats.values()];
    const total = d3.sum(own, v => v.n);
    const prior = total ? d3.sum(own, v => v.raw * v.n) / total : 0;
    const priorVar = total ? d3.sum(own, v => (v.n * v.se) ** 2) / total ** 2 : 0;   // se of the shared average, squared
    const spread = total ? d3.sum(own, v => v.n * (v.raw - prior) ** 2) / total : 0;
    const tau2 = Math.max(1e-6, spread - (total ? d3.sum(own, v => v.n * v.se ** 2) / total : 0));
    for (const [key, v] of stats) {
      const w = v.se === 0 || own.length < 3 ? 1 : tau2 / (tau2 + v.se ** 2);
      const est = w * v.raw + (1 - w) * prior;
      const half = 1.96 * Math.sqrt(w * v.se ** 2 + (1 - w) ** 2 * priorVar);
      bars.get(key).set(kind.key, { ...v, w, est, lo: est - half, hi: est + half });
    }
  }
  return bars;
}
