// Jury vs televote: do juries and viewers like the same countries?
/* global d3 */

import { startPage, onThemeChange } from '../shared/page.js';
import { loadCountries, loadJuryTelevote, signed, yearsLabel } from '../shared/data.js';
import { createYearRange } from '../shared/year-range.js';
import { createTooltip } from '../shared/tooltip.js';
import { createLabelPlacer } from '../shared/label-placement.js';
import { NO_CONTEST, axisYears } from '../shared/no-contest.js';

const $ = id => document.getElementById(id);
const CONTESTS = [2016, 2017, 2018, 2019, 2021, 2022, 2023];   // no contest in 2020
const AXIS_YEARS = axisYears(2016, 2023);                      // the year chart keeps 2020 as an empty column
const NAME_GAP = 2;            // a country is named when jury and televote differ by at least this many points
const two = d3.format('.2f');

startPage(async () => {
  const [countries, votes] = await Promise.all([loadCountries(), loadJuryTelevote()]);
  const nameOf = id => names.get(id);
  const names = new Map(countries.map(c => [c.id, c.name]));
  // a country can't vote for itself, so that row would only pull its average down
  const rows = votes.filter(v => v.giver !== v.receiver);

  const state = { focus: 'se', from: 2016, to: 2023 };
  const tooltip = createTooltip();

  // ---------- aggregation

  const meanJury = group => d3.mean(group, v => v.jury);   // d3.mean skips the nulls (rest of world has no jury)
  const meanTele = group => d3.mean(group, v => v.tele);

  /** One row per country that reached a final in the selected years. */
  function perCountry() {
    const inRange = rows.filter(v => v.year >= state.from && v.year <= state.to);
    return Array.from(d3.group(inRange, v => v.receiver), ([id, group]) => {
      const jury = meanJury(group), tele = meanTele(group);
      return { id, jury, tele, gap: jury - tele, finals: new Set(group.map(v => v.year)).size };
    });
  }

  /** The selected country, year by year. Years it missed (and 2020) keep a row with nulls. */
  function perYear(id) {
    const mine = d3.group(rows.filter(v => v.receiver === id), v => v.year);
    return AXIS_YEARS.map(year => {
      const group = mine.get(year);
      return { year, jury: group ? meanJury(group) : null, tele: group ? meanTele(group) : null };
    });
  }

  const side = d => (d.gap >= 0 ? 'jury' : 'tele');   // below the diagonal, juries give more
  const sideColour = d => `var(--${side(d)})`;
  const countryTip = d => `<b>${nameOf(d.id)}</b><br><span class="m">Jury ${two(d.jury)} · Televote ${two(d.tele)}</span><br>` +
    `<span class="m">Finals ${d.finals}</span>`;

  // ---------- scatterplot
  //
  // Both axes share one scale and the plot is square, so the jury = televote line runs at
  // exactly 45 degrees and the distance from it is the gap. Colour only says which side a dot is on.

  // Drawn at its real pixel size (the CSS decides how big the square is, see .jt-panel), so dots,
  // names and axis numbers keep the same size whether the plot is 400 or 700 px wide.
  const MARGIN = { left: 58, right: 22, top: 22, bottom: 52 };
  let RADIUS = 8;   // smaller on a small plot (phones), so the dots don't pile up
  let SIZE = 620;
  const scatter = d3.select('#scatter');
  const tint = scatter.append('defs').append('linearGradient').attr('id', 'sides').attr('x1', 0).attr('y1', 0).attr('x2', 1).attr('y2', 1);
  tint.selectAll('stop').data([[0, 'tele', 0.16], [0.5, 'tele', 0], [0.5, 'jury', 0], [1, 'jury', 0.16]]).join('stop')
    .attr('offset', d => d[0]).attr('stop-color', d => `var(--${d[1]})`).attr('stop-opacity', d => d[2]);
  const layer = Object.fromEntries(['back', 'grid', 'cutoff', 'diagonal', 'leaders', 'dots', 'labels'].map(name => [name, scatter.append('g').attr('class', name)]));
  layer.labels.attr('pointer-events', 'none');
  // The dashed cut-off lines stop where a name sits, so they never run through a name. A mask cuts
  // the gap; nothing is painted over the plot, so there is no visible box around the name.
  const cutoffMask = scatter.select('defs').append('mask').attr('id', 'cutoff-mask').attr('maskUnits', 'userSpaceOnUse');
  layer.cutoff.attr('mask', 'url(#cutoff-mask)');
  layer.leaders.attr('pointer-events', 'none');
  const xTitle = scatter.append('text').attr('class', 'axis-title').attr('text-anchor', 'middle').text('Mean jury points');
  const yTitle = scatter.append('text').attr('class', 'axis-title').attr('text-anchor', 'middle').text('Mean televote points');

  function sizeScatter() {
    SIZE = Math.round(document.querySelector('.scatter-box').getBoundingClientRect().width) || 620;
    RADIUS = SIZE < 480 ? 5.5 : 8;
    scatter.attr('viewBox', `0 0 ${SIZE} ${SIZE}`).attr('height', SIZE);
    xTitle.attr('x', (MARGIN.left + SIZE - MARGIN.right) / 2).attr('y', SIZE - 10);
    yTitle.attr('transform', `translate(16,${(MARGIN.top + SIZE - MARGIN.bottom) / 2}) rotate(-90)`);
  }

  // Countries named in the scatterplot (by the gap rule, see renderLists). The gap lists show
  // exactly these, so a name on the plot can always be found in the list and the other way round.
  let labelled = [];

  // A little jitter (lecture 3, "Add jittering ... but not too much"): dots that would cover each
  // other are nudged apart so each one can be seen, hovered and clicked. They only move along the
  // diagonal, so each dot's distance from the jury = televote line (its gap, and its colour side)
  // stays exact; only its position along the line shifts, and never by more than MAX_NUDGE px.
  // d3-force uses a fixed random seed, so the same data always gives the same layout.
  function nudge(points) {
    const along = (dx, dy) => (dx - dy) / Math.SQRT2;   // component along the diagonal (up-right on screen)
    const nodes = points.map(p => ({ p, x0: p.x, y0: p.y, x: p.x, y: p.y }));
    const sim = d3.forceSimulation(nodes)
      .force('x', d3.forceX(n => n.x0).strength(0.15))
      .force('y', d3.forceY(n => n.y0).strength(0.15))
      .force('collide', d3.forceCollide(RADIUS + 2.5).iterations(3))   // room for the bigger selected dot, so selecting moves nothing
      .stop();
    for (let i = 0; i < 160; i++) {
      sim.tick();
      for (const n of nodes) {
        const MAX_NUDGE = RADIUS + 2;
        const a = Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, along(n.x - n.x0, n.y - n.y0)));
        n.x = n.x0 + a / Math.SQRT2;
        n.y = n.y0 - a / Math.SQRT2;
        const va = along(n.vx, n.vy);
        n.vx = va / Math.SQRT2;
        n.vy = -va / Math.SQRT2;
      }
    }
    return new Map(nodes.map(n => [n.p.id, [n.x, n.y]]));
  }

  function renderScatter(data) {
    const max = Math.max(6, Math.ceil(d3.max(data, d => Math.max(d.jury, d.tele)) || 6));
    const x = d3.scaleLinear([0, max], [MARGIN.left, SIZE - MARGIN.right]);
    const y = d3.scaleLinear([0, max], [SIZE - MARGIN.bottom, MARGIN.top]);
    const ticks = d3.range(0, max + 1, max > 8 ? 2 : 1);

    layer.back.selectAll('rect').data([max]).join('rect')
      .attr('x', x(0)).attr('y', y(max)).attr('width', x(max) - x(0)).attr('height', y(0) - y(max)).attr('fill', 'url(#sides)');

    layer.grid.attr('class', 'grid').selectAll('g').data(ticks).join(enter => {
      const g = enter.append('g');
      g.append('line').attr('class', 'v');
      g.append('line').attr('class', 'h');
      g.append('text').attr('class', 'tick-label tx').attr('text-anchor', 'middle');
      g.append('text').attr('class', 'tick-label ty').attr('text-anchor', 'end');
      return g;
    }).call(g => {
      g.select('.v').attr('x1', x).attr('x2', x).attr('y1', y(0)).attr('y2', y(max)).classed('zero', v => !v);
      g.select('.h').attr('y1', y).attr('y2', y).attr('x1', x(0)).attr('x2', x(max)).classed('zero', v => !v);
      g.select('.tx').attr('x', x).attr('y', y(0) + 18).text(v => v);
      g.select('.ty').attr('x', x(0) - 10).attr('y', v => y(v) + 4).text(v => v);
    });

    layer.diagonal.selectAll('line').data([max]).join('line')
      .attr('x1', x(0)).attr('y1', y(0)).attr('x2', x(max)).attr('y2', y(max))
      .attr('stroke', 'var(--line-strong)').attr('stroke-width', 2.5).attr('stroke-linecap', 'round');
    // The naming cut-off: every dot outside these two lines has a name, every dot between them has none
    // (the selected country aside).
    layer.cutoff.selectAll('line').data([[NAME_GAP, 0, max, max - NAME_GAP], [0, NAME_GAP, max - NAME_GAP, max]]).join('line')
      .attr('x1', d => x(d[0])).attr('y1', d => y(d[1])).attr('x2', d => x(d[2])).attr('y2', d => y(d[3]))
      .attr('stroke', 'var(--line-strong)').attr('stroke-opacity', 0.7).attr('stroke-width', 1.1).attr('stroke-dasharray', '3 4');
    const noteAt = max * 0.92, shift = 8 / Math.SQRT2;
    cutoffScale = { x, y, max };   // the line labels are placed after the country names (placeCutoffNotes)
    layer.diagonal.selectAll('text').data([max]).join('text').attr('class', 'plot-label')
      .attr('transform', `translate(${x(noteAt) - shift},${y(noteAt) - shift}) rotate(-45)`)
      .attr('text-anchor', 'middle').attr('font-size', 11).attr('fill', 'var(--muted)').text('jury = televote');

    // Dots are keyed by country, so moving the year slider slides each dot to its new place
    // instead of redrawing the plot. That makes it possible to follow one country.
    const at = nudge(data.map(d => ({ id: d.id, x: x(d.jury), y: y(d.tele) })));
    layer.dots.selectAll('circle').data(data, d => d.id).join(
      enter => enter.append('circle').attr('class', 'dot').attr('cx', d => at.get(d.id)[0]).attr('cy', d => at.get(d.id)[1]).attr('opacity', 0),
    )
      .on('mousemove', (e, d) => tooltip.show(e, countryTip(d)))
      .on('mouseleave', () => tooltip.hide())
      .on('click', (e, d) => setFocus(d.id))
      .transition().duration(350)
      .attr('cx', d => at.get(d.id)[0]).attr('cy', d => at.get(d.id)[1]).attr('opacity', 1);
    styleDots();

    renderLabels(data.map(d => ({ ...d, x: at.get(d.id)[0], y: at.get(d.id)[1] })), y(0));
  }

  // Each dashed line says what it is, written along it like the diagonal, on its outer side. The
  // text slides down its line from the top end to the first stretch where it touches no dot and no
  // country name. If the full text fits nowhere a short one is tried, and failing that the line
  // goes without its text.
  let cutoffScale = null;
  function placeCutoffNotes(dots, placed) {
    const { x, y, max } = cutoffScale;
    const FONT = 11;
    const notes = [
      { up: true, texts: [`televote ${NAME_GAP} points higher`, `televote +${NAME_GAP}`], from: max - NAME_GAP },
      { up: false, texts: [`jury ${NAME_GAP} points higher`, `jury +${NAME_GAP}`], from: max },
    ];
    const text = layer.cutoff.selectAll('text').data(notes).join('text').attr('class', 'plot-label')
      .attr('text-anchor', 'end').attr('font-size', FONT).attr('fill', 'var(--muted)').attr('display', null);   // shown again before measuring: a hidden text measures 0 px
    const boxes = placed.map(p => p.spot.box);
    const along = [-1 / Math.SQRT2, 1 / Math.SQRT2];    // reading direction backwards (text-anchor end)
    const upLeft = [-1 / Math.SQRT2, -1 / Math.SQRT2];  // the letters' "up"
    text.each(function (d) {
      let length = 0;
      // baseline out at right angles to the line: up-left of the upper line, down-right of the lower one
      const out = d.up ? -8 : 17;
      const at = jury => [x(jury) + out / Math.SQRT2, y(jury + (d.up ? NAME_GAP : -NAME_GAP)) + out / Math.SQRT2];
      const clear = ([px, py]) => {
        for (let s = 0; s <= length; s += 3) {
          for (let h = 0; h <= FONT - 2; h += 3) {
            const qx = px + s * along[0] + h * upLeft[0], qy = py + s * along[1] + h * upLeft[1];
            if (qx < x(0) || qy > y(0) || qx > x(max) || qy < y(max)) return false;
            if (dots.some(o => Math.hypot(o.x - qx, o.y - qy) < RADIUS + 3)) return false;
            if (boxes.some(b => qx > b.x0 - 2 && qx < b.x1 + 2 && qy > b.y0 - 2 && qy < b.y1 + 2)) return false;
          }
        }
        return true;
      };
      // the full text first, the short one on a crowded or small plot
      let spot = null;
      for (const words of d.texts) {
        this.textContent = words;
        length = this.getComputedTextLength();
        // the bounds check in clear() stops it at the plot edge
        for (let jury = d.from - 0.15; jury > (d.up ? 0 : NAME_GAP) && !spot; jury -= 0.1) {
          if (clear(at(jury))) spot = at(jury);
        }
        if (spot) break;
      }
      d3.select(this).attr('display', spot ? null : 'none')
        .attr('transform', spot ? `translate(${spot[0]},${spot[1]}) rotate(-45)` : null);
    });
  }

  // Colour and selection only. Selecting a country calls just this, so the dots and names stay put.
  function styleDots() {
    const single = d => d.finals === 1;
    layer.dots.selectAll('circle')
      .attr('fill', d => (single(d) ? 'var(--surface)' : sideColour(d)))
      .attr('stroke', d => (d.id === state.focus ? 'var(--fg-2)' : single(d) ? sideColour(d) : 'var(--surface)'))
      .attr('stroke-width', d => (d.id === state.focus ? 1.5 : 2))
      .attr('r', d => (d.id === state.focus ? RADIUS + 2 : RADIUS));
    layer.dots.selectAll('circle').filter(d => d.id === state.focus).raise();
    layer.labels.selectAll('text').attr('font-weight', p => (p.d.id === state.focus ? 700 : 600));
  }

  // Which dots get a name: one rule, decided by the data and nothing else.
  // A country is named when its jury and televote means differ by NAME_GAP points or more (the dots
  // outside the dashed lines). Screen size, crowding and the selected country never decide it, and the
  // names are only laid out again when the dots move (years, window size), not when a dot is clicked.
  // The name goes right beside the dot, or further out on a leader line when the dot is crowded, and
  // must stay clear of every other dot so there is no doubt which dot it belongs to (label-placement.js).
  // Biggest gaps are placed first, so they get the closest spots.
  function renderLabels(dots, floor) {
    const BESIDE = RADIUS + 4, FURTHER_OUT = [RADIUS + 20, RADIUS + 36, RADIUS + 54, RADIUS + 74, RADIUS + 96, RADIUS + 124, RADIUS + 156];
    const placer = createLabelPlacer({
      dots, radius: RADIUS,
      bounds: { x0: MARGIN.left + 2, x1: SIZE - MARGIN.right - 2, y0: MARGIN.top - 4, y1: floor - 2 },
    });

    const small = SIZE < 480;
    // bold 700 is measured for every name, so the selected one can turn bold without growing into a neighbour
    const font = { size: small ? 11 : 12.5, weight: 700 };

    const placed = [];
    const named = dots.filter(d => Math.abs(d.gap) >= NAME_GAP).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
    labelled = named;   // the gap lists show the same countries
    // First every name that fits right beside its dot, then leader lines for the crowded ones, so a
    // leader line never takes the spot an easy name needed. Fallbacks so a named country is never
    // left without a label: a little less clearance, and on a crowded or small plot (phones) the
    // short country code instead of the full name. The list beside the plot always has the full name.
    const code = d => d.id.toUpperCase();
    // A small plot (phones) has no room for full names, so all of them become codes there.
    const name = SIZE < 480 ? code : d => nameOf(d.id);
    const rounds = [
      [name, [BESIDE], 7],
      [name, FURTHER_OUT, 7],
      [name, [BESIDE, ...FURTHER_OUT], 3],
      [code, [BESIDE, ...FURTHER_OUT], 3],
      [code, [BESIDE, ...FURTHER_OUT], 1],
    ];
    let waiting = named;
    for (const [textOf, distances, clearance] of rounds) {
      waiting = waiting.filter(d => {
        const spot = placer.place(d, textOf(d), font, distances, clearance);
        if (spot) placed.push({ d, spot, text: textOf(d) });
        return !spot;
      });
    }
    // Only a phone-sized plot can run out of room; there the country is still in the list.
    if (!small) for (const d of waiting) console.warn(`jury-televote: no room for the name of ${d.id}`);
    placed.sort((a, b) => named.indexOf(a.d) - named.indexOf(b.d));   // the lists keep the gap order

    layer.leaders.selectAll('line').data(placed.filter(p => p.spot.leaderEnd), p => p.d.id).join('line')
      .attr('x1', p => p.d.x).attr('y1', p => p.d.y).attr('x2', p => p.spot.leaderEnd[0]).attr('y2', p => p.spot.leaderEnd[1])
      .attr('stroke', 'var(--fg-2)').attr('stroke-width', 1);
    layer.labels.selectAll('text').data(placed, p => p.d.id).join('text').attr('class', 'plot-label')
      .attr('x', p => p.spot.x).attr('y', p => p.spot.y).attr('text-anchor', p => p.spot.anchor)
      .attr('font-size', font.size)
      .attr('fill', 'var(--fg)')
      .text(p => p.text);
    styleDots();
    placeCutoffNotes(dots, placed);
    const GAP = 3;   // px of empty line around each name
    cutoffMask.selectAll('rect').data([null, ...placed]).join('rect')
      .attr('x', p => (p ? p.spot.box.x0 - GAP : 0)).attr('y', p => (p ? p.spot.box.y0 - GAP : 0))
      .attr('width', p => (p ? p.spot.box.x1 - p.spot.box.x0 + 2 * GAP : SIZE))
      .attr('height', p => (p ? p.spot.box.y1 - p.spot.box.y0 + 2 * GAP : SIZE))
      .attr('fill', p => (p ? 'black' : 'white'));
    // names appear once the dots have arrived
    d3.selectAll([layer.labels.node(), layer.leaders.node()]).interrupt().attr('opacity', 0).transition().delay(300).duration(150).attr('opacity', 1);
  }

  // ---------- ranked lists

  function renderLists() {
    const named = labelled;
    const fill = (id, list, cls) => d3.select(id).selectAll('li').data(list.length ? list : [null]).join('li')
      .classed('is-selected', d => d && d.id === state.focus)
      .html(d => (d
        ? `<button type="button" data-id="${d.id}">${nameOf(d.id)}${d.finals === 1 ? ' <i class="swatch ring single" title="Single final" aria-label="single final"></i>' : ''}</button>` +
          `<span class="pill ${cls}">${signed(Math.abs(d.gap))}</span>`
        : '<span class="empty">None</span><span></span>'));
    fill('#jury-list', d3.sort(named.filter(d => d.gap > 0), d => -d.gap), 'jury');
    fill('#tele-list', d3.sort(named.filter(d => d.gap < 0), d => d.gap), 'tele');
  }

  // ---------- year by year

  function renderYearly() {
    const data = perYear(state.focus);
    // Drawn at its real pixel size, so the text stays the same size as elsewhere. When the chart sits
    // beside the scatterplot it grows to end level with it; on narrow screens it keeps a fixed shape.
    const svg = d3.select('#yearly');
    const W = Math.round(svg.node().getBoundingClientRect().width) || 560;
    const stage = document.querySelector('.panel > .stage').getBoundingClientRect();
    const top = svg.node().getBoundingClientRect().top;
    const besideScatter = top < stage.bottom - 200;
    const H = besideScatter ? Math.max(200, Math.round(stage.bottom - top - 17)) : Math.round(Math.min(320, W * 0.55));
    const M = { left: 34, right: 92, top: 14, bottom: 30 };
    svg.attr('viewBox', `0 0 ${W} ${H}`).attr('height', H);
    svg.selectAll('*').remove();

    const x = d3.scalePoint(AXIS_YEARS, [M.left + 20, W - M.right]);
    const y = d3.scaleLinear([0, Math.max(6, Math.ceil(d3.max(data, d => Math.max(d.jury ?? 0, d.tele ?? 0))))], [H - M.bottom, M.top]).nice();

    // band behind the years picked with the slider
    const picked = CONTESTS.filter(year => year >= state.from && year <= state.to);
    if (picked.length < CONTESTS.length) {
      svg.append('rect').attr('x', x(picked[0]) - x.step() / 2).attr('width', x(picked.at(-1)) - x(picked[0]) + x.step())
        .attr('y', M.top - 6).attr('height', H - M.bottom - M.top + 6).attr('rx', 6).attr('fill', 'var(--surface-2)');
    }

    const grid = svg.append('g').attr('class', 'grid').selectAll('g').data(y.ticks(5)).join('g');
    grid.append('line').attr('x1', M.left).attr('x2', W - M.right + 10).attr('y1', y).attr('y2', y);
    grid.append('text').attr('class', 'tick-label').attr('x', M.left - 8).attr('y', t => y(t) + 4).attr('text-anchor', 'end').text(t => t);
    svg.append('g').selectAll('text').data(AXIS_YEARS).join('text').attr('class', 'tick-label')
      .classed('no-contest', d => d === NO_CONTEST)
      .attr('x', x).attr('y', H - 10).attr('text-anchor', 'middle').text(d => d);
    // Every year gets a jury and a televote dot. Finals the country was in are coloured; the other
    // years are grey and placed so the line runs on through them:
    //  - not in the final (filled grey) and 2020, no contest (hollow grey): 0 before the country's
    //    first final and after its last one, in between on the straight line from the final before
    //    to the final after. So 2020 sits at 0 when 2019 or 2021 was not a final.
    // A grey year where jury and televote land on the same spot (e.g. both at 0) is one dot.
    // The lines are thin and only there to help the eye follow each series.
    const KEYS = ['jury', 'tele'];
    const finals = data.filter(d => d.jury != null);
    const points = data.map(d => ({
      year: d.year, jury: d.jury, tele: d.tele,
      kind: d.jury != null ? 'final' : d.year === NO_CONTEST ? 'none' : 'out',
    }));
    for (const p of points.filter(p => p.kind !== 'final')) {
      const before = finals.filter(f => f.year < p.year).at(-1), after = finals.find(f => f.year > p.year);
      for (const key of KEYS) {
        p[key] = before && after ? before[key] + (after[key] - before[key]) * (p.year - before.year) / (after.year - before.year) : 0;
      }
    }

    // When two coloured dots (nearly) coincide, set them side by side so both stay visible.
    // Grey dots carry no points, so they stay in the middle and may share one dot.
    const DOT = 5;
    const overlap = p => p.kind === 'final' && Math.abs(y(p.jury) - y(p.tele)) < DOT * 2;
    const oneGreyDot = p => p.kind !== 'final' && Math.abs(y(p.jury) - y(p.tele)) < 0.5;
    const shift = { jury: -DOT, tele: DOT };
    const dotX = (p, key) => x(p.year) + (overlap(p) ? shift[key] : 0);

    // Thin connecting lines, drawn first so they sit behind the dots. One segment per pair of
    // neighbouring years. Between two finals it is solid; toward a grey year (not in the final, or
    // 2020) it fades fast to a faint floor, so a grey stretch reads as "no data here" but the line
    // never disappears. Same fade as the other pages' 2020 bridge (no-contest.js).
    const LINE = { width: 1.25, opacity: 0.55, floor: 0.25 };
    const FADE_OUT = [[0, 1], [0.24, 0.6], [0.5, 0.32], [0.72, LINE.floor], [1, LINE.floor]];
    const defs = svg.append('defs');
    const lines = svg.append('g').attr('class', 'connect').attr('pointer-events', 'none');
    for (const key of KEYS) {
      d3.pairs(points).forEach(([a, b], i) => {
        const x0 = dotX(a, key), x1 = dotX(b, key);
        const solidA = a.kind === 'final', solidB = b.kind === 'final';
        let stroke = `var(--${key})`;
        if (!(solidA && solidB)) {
          // along x in the chart's own coordinates: a flat segment has a zero-height box
          const id = `yearly-fade-${key}-${i}`;
          const stops = solidA ? FADE_OUT
            : solidB ? FADE_OUT.map(([o, v]) => [1 - o, v]).reverse()
            : [[0, LINE.floor], [1, LINE.floor]];
          defs.append('linearGradient').attr('id', id).attr('gradientUnits', 'userSpaceOnUse')
            .attr('x1', x0).attr('x2', x1).attr('y1', 0).attr('y2', 0)
            .selectAll('stop').data(stops).join('stop')
            .attr('offset', d => d[0]).style('stop-color', `var(--${key})`).style('stop-opacity', d => d[1]);
          stroke = `url(#${id})`;
        }
        lines.append('line').attr('x1', x0).attr('y1', y(a[key])).attr('x2', x1).attr('y2', y(b[key]))
          .attr('stroke', stroke).attr('stroke-width', LINE.width).attr('stroke-opacity', LINE.opacity)
          .attr('stroke-linecap', 'round');
      });
    }

    for (const key of KEYS) {
      svg.append('g').selectAll('circle').data(key === 'tele' ? points.filter(p => !oneGreyDot(p)) : points).join('circle')
        .attr('class', p => `dot-${p.kind}`)
        .attr('cx', p => dotX(p, key)).attr('cy', p => y(p[key]))
        .attr('r', p => (p.kind === 'none' ? DOT - 0.75 : DOT))
        .attr('fill', p => (p.kind === 'final' ? `var(--${key})` : p.kind === 'out' ? 'var(--muted)' : 'var(--surface)'))
        .attr('stroke', p => (p.kind === 'none' ? 'var(--muted)' : 'var(--surface)'))
        .attr('stroke-width', p => (p.kind === 'none' ? 1.5 : 2));
    }

    // hover anywhere in a year's column
    const yearInfo = p => (p.kind === 'final' ? `Jury ${two(p.jury)} · Televote ${two(p.tele)}`
      : p.kind === 'none' ? 'No contest' : 'Not in the final');
    const yearTip = p => `<b>${nameOf(state.focus)} ${p.year}</b><br><span class="m">${yearInfo(p)}</span>`;
    svg.append('g').selectAll('rect').data(points).join('rect')
      .attr('x', p => x(p.year) - x.step() / 2).attr('width', x.step()).attr('y', M.top - 6).attr('height', H - M.bottom - M.top + 6)
      .attr('fill', 'transparent')
      .on('mousemove', (e, p) => tooltip.show(e, yearTip(p))).on('mouseleave', () => tooltip.hide());

    // name the two dots at the last final; nudge the names apart if they would overlap
    // Only beside the last column: further left they would run into the next years.
    const last = points.at(-1);
    if (last.kind === 'final') {
      const labelX = x(last.year) + 10 + (overlap(last) ? DOT : 0);
      let yJury = y(last.jury), yTele = y(last.tele);
      if (Math.abs(yJury - yTele) < 14) {
        const middle = (yJury + yTele) / 2, up = yJury < yTele ? -7 : 7;
        yJury = middle + up;
        yTele = middle - up;
      }
      svg.append('text').attr('class', 'end-label').attr('x', labelX).attr('y', yJury + 4).text(`Jury ${last.jury.toFixed(1)}`);
      svg.append('text').attr('class', 'end-label').attr('x', labelX).attr('y', yTele + 4).text(`Televote ${last.tele.toFixed(1)}`);
    }
    $('years-title').textContent = `${nameOf(state.focus)} by year`;
  }

  // ---------- wiring

  function render() {
    tooltip.hide();
    sizeScatter();
    const data = perCountry();
    $('scatter-years').textContent = yearsLabel(state.from, state.to);
    $('years-value').textContent = yearsLabel(state.from, state.to);
    renderScatter(data);
    renderLists();
    renderYearly();
  }

  // Selecting a country only restyles the dots and lists and redraws the year chart; the
  // scatterplot layout and its names stay exactly as they are.
  function setFocus(id) {
    state.focus = id;
    select.value = id;
    tooltip.hide();
    styleDots();
    renderLists();
    renderYearly();
  }

  const select = $('country');
  const finalists = new Set(rows.map(v => v.receiver));
  countries.filter(c => finalists.has(c.id)).sort((a, b) => a.name.localeCompare(b.name)).forEach(c => select.add(new Option(c.name, c.id)));
  select.value = state.focus;
  select.addEventListener('change', () => setFocus(select.value));

  document.querySelector('.side').addEventListener('click', e => {
    const btn = e.target.closest('button[data-id]');
    if (btn) setFocus(btn.dataset.id);
  });

  let frame = 0;
  createYearRange($('years'), {
    years: CONTESTS, from: state.from, to: state.to, minSteps: 1,   // always at least two contests
    onChange(from, to) {
      state.from = from;
      state.to = to;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    },
  });

  onThemeChange(render);
  // both charts beside each other are sized from the layout, so redraw when the layout changes
  let resizeFrame = 0;
  // Only a change of width matters: phones change the height while scrolling, and redrawing then
  // would make the names flicker.
  let lastWidth = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth === lastWidth) return;
    lastWidth = innerWidth;
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(render);
  });
  document.fonts?.ready.then(render);
  render();
});
