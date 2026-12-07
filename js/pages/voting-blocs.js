// Voting blocs: which countries keep giving each other more points than expected?
//
// Two linked views of the same blocs: a matrix sorted by the clustering, and the map.
// Only strong blocs are marked. Countries that favour nobody in particular stay unmarked.
/* global d3, topojson */

import { startPage, onThemeChange } from '../shared/page.js';
import { loadCountries, loadVotes, signed, yearsLabel, FIRST_YEAR, LAST_YEAR } from '../shared/data.js';
import { createEuropeMap } from '../shared/europe-map.js';
import { createFavoritismScale, drawFavoritismLegend } from '../shared/favoritism-scale.js';
import { createYearRange } from '../shared/year-range.js';
import { createTooltip } from '../shared/tooltip.js';
import { analyseVotes, countryBorders as bordersOf, describeBlocs as findBlocs, loadBlocSettings, saveBlocSettings } from '../analysis/blocs.js';

const $ = id => document.getElementById(id);

startPage(async () => {
  // ---------- the controls, set up before the data has loaded
  //
  // threshold: points of mutual favoritism a bloc needs. Starts where the user left it last time;
  // every change is saved, because the bias page shows the same blocs (see analysis/blocs.js).
  // The saved values go into the controls straight away, so the sliders never show the defaults
  // while the data loads (an inline script in voting-blocs.html already shows them in the first frame).
  const state = loadBlocSettings();
  let ready = false;   // true once the data is in and the page has been drawn

  $('strength').value = state.threshold;
  $('strength-value').textContent = `+${state.threshold.toFixed(1)}`;
  $('strength').addEventListener('input', e => {
    state.threshold = +e.target.value;
    $('strength-value').textContent = `+${state.threshold.toFixed(1)}`;
    if (ready) render({ reanalyse: false });   // same tree, read at another threshold
    else saveBlocSettings(state);              // moved before the data came in: drawn with it
  });

  let frame = 0;
  function setYears(from, to) {
    state.from = from;
    state.to = to;
    $('years-value').textContent = yearsLabel(from, to);
    if (!ready) { saveBlocSettings(state); return; }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => render());
  }
  createYearRange($('years'), { years: d3.range(FIRST_YEAR, LAST_YEAR + 1), from: state.from, to: state.to, minSteps: 7, onChange: setYears });
  $('years-value').textContent = yearsLabel(state.from, state.to);

  // ---------- the data
  const [countries, votes, topology] = await Promise.all([loadCountries(), loadVotes(), d3.json('data/europe.topo.json')]);
  const countryBorders = bordersOf(topology);
  const byId = new Map(countries.map(c => [c.id, c]));
  const nameOf = id => byId.get(id).name;

  const tooltip = createTooltip();
  let colour = createFavoritismScale();
  let model = null;   // the current clustering, see analyse()

  // ---------- analysis

  const analyse = () => analyseVotes(votes, state.from, state.to);

  // ---------- the map (drawn once, repainted on every change)

  const map = createEuropeMap(d3.select('#map'), topology, {
    enter: (e, id) => focusCountry(id),
    move: (e, id) => tooltip.show(e, countryTip(id)),
    leave: () => { focusBloc(null); tooltip.hide(); },
  });

  let blocs = [];
  const blocOf = id => blocs.find(b => b.set.has(id));
  const countryTip = id => {
    const bloc = blocOf(id);
    return `<b>${nameOf(id)}</b><br><span class="m">${bloc ? bloc.name : 'No bloc'}</span>`;
  };

  // ---------- the matrix

  const SIZE = 760, LEFT = 122, TOP = 58, GAP = 5;

  function renderMatrix() {
    const { tree, fav } = model;
    // Display order: the tree's order, with the members of a bloc pulled together where its
    // first member stands. Countries in no bloc keep their place between the blocs.
    const segments = [];        // runs of loose countries and whole blocs, in display order
    const placed = new Set();
    for (const id of tree.order) {
      if (placed.has(id)) continue;
      const bloc = blocOf(id);
      if (bloc) {
        segments.push({ ids: bloc.members, bloc });
        bloc.members.forEach(member => placed.add(member));
      } else {
        if (!segments.length || segments.at(-1).bloc) segments.push({ ids: [] });
        segments.at(-1).ids.push(id);
        placed.add(id);
      }
    }
    const order = segments.flatMap(segment => segment.ids);
    const n = order.length;
    const cell = (SIZE - LEFT - 6 - GAP * (segments.length - 1)) / n;

    // position of each country along the axis, with a small gap around every bloc
    const offset = new Map();
    let cursor = 0;
    segments.forEach(segment => {
      if (segment.bloc) segment.bloc.start = cursor;
      segment.ids.forEach(id => { offset.set(id, cursor); cursor += cell; });
      if (segment.bloc) segment.bloc.size = cursor - segment.bloc.start;
      cursor += GAP;
    });
    const height = TOP + cursor - GAP + 8;

    const { svg, crossRow, crossCol, cellLayer, labelLayer, blocLayer } = matrixFrame ??= buildMatrixFrame();
    svg.attr('viewBox', `0 0 ${SIZE} ${height}`);
    current = { offset, cell };   // read by the hover handlers
    crossRow.attr('width', LEFT + cursor).attr('height', cell);
    crossCol.attr('height', TOP - 14 + cursor).attr('width', cell);

    // Cells, names and codes are kept between renders and only moved and recoloured (keyed by
    // country): creating ~2,000 SVG elements on every slider step was most of the redraw time.
    const cells = d3.cross(order, order).map(([giver, receiver]) => ({ giver, receiver, value: giver === receiver ? null : fav(giver, receiver) }));
    cellLayer.selectAll('rect').data(cells, d => `${d.giver}>${d.receiver}`)
      .join(enter => enter.append('rect')
        .on('mouseenter', (e, d) => {
          crossRow.attr('y', current.offset.get(d.giver)).attr('visibility', 'visible');
          crossCol.attr('x', current.offset.get(d.receiver)).attr('visibility', 'visible');
          labelLayer.selectAll('text').classed('is-on', l => (l.axis === 'row' ? l.id === d.giver : l.id === d.receiver));
          map.outline(new Set([d.giver, d.receiver]));
        })
        .on('mousemove', (e, d) => tooltip.show(e, cellTip(d)))
        .on('mouseleave', () => {
          crossRow.attr('visibility', 'hidden');
          crossCol.attr('visibility', 'hidden');
          labelLayer.selectAll('text').classed('is-on', false);
          map.outline(null);
          tooltip.hide();
        }))
      .attr('class', d => `cell${d.giver === d.receiver ? ' self' : d.value ? '' : ' none'}`)
      .attr('x', d => offset.get(d.receiver)).attr('y', d => offset.get(d.giver)).attr('width', cell).attr('height', cell)
      .attr('fill', d => (d.value ? colour(d.value.fav) : null));

    // names down the side, codes along the top; both link to the country map
    const labelData = [...order.map(id => ({ id, axis: 'row' })), ...order.map(id => ({ id, axis: 'col' }))];
    labelLayer.selectAll('a').data(labelData, d => `${d.axis}:${d.id}`)
      .join(enter => {
        const link = enter.append('a')
          .attr('href', d => `index.html#${d.id}`).attr('aria-label', d => `${nameOf(d.id)} on the country map`);
        link.append('text').attr('class', d => `matrix-label${d.axis === 'col' ? ' code' : ''}`)
          .attr('text-anchor', d => (d.axis === 'row' ? 'end' : 'middle'))
          .text(d => (d.axis === 'row' ? nameOf(d.id) : d.id.toUpperCase()))
          .on('mouseenter', (e, d) => focusCountry(d.id))
          .on('mouseleave', () => focusBloc(null));
        return link;
      })
      .select('text')
      .attr('x', d => (d.axis === 'row' ? -12 : offset.get(d.id) + cell / 2))
      .attr('y', d => (d.axis === 'row' ? offset.get(d.id) + cell / 2 + 3.5 : -12));

    // each group: an outline on the diagonal, and its colour as a strip beside the names and codes
    blocLayer.selectAll('g').remove();
    const groups = blocLayer.selectAll('g').data(blocs).join('g');
    groups.append('rect').attr('x', -8).attr('y', b => b.start).attr('width', 5).attr('height', b => b.size).attr('rx', 2).attr('fill', b => b.colour);
    groups.append('rect').attr('y', -8).attr('x', b => b.start).attr('height', 5).attr('width', b => b.size).attr('rx', 2).attr('fill', b => b.colour);
    groups.append('rect').attr('class', 'bloc-box').attr('x', b => b.start).attr('y', b => b.start).attr('width', b => b.size).attr('height', b => b.size);
    groups.append('text').attr('class', 'bloc-tag').attr('x', b => b.start + b.size / 2).attr('y', -27).attr('text-anchor', 'middle').text(b => b.letter);
  }

  // The parts of the matrix that never change, built on the first render.
  let matrixFrame = null;
  let current = null;   // {offset, cell} of the latest render
  function buildMatrixFrame() {
    const svg = d3.select('#matrix');
    const hatch = svg.append('defs').append('pattern').attr('id', 'matrix-hatch').attr('width', 4).attr('height', 4)
      .attr('patternUnits', 'userSpaceOnUse').attr('patternTransform', 'rotate(45)');
    hatch.append('rect').attr('width', 4).attr('height', 4).attr('fill', 'var(--surface)');
    hatch.append('line').attr('y2', 4).attr('stroke', 'var(--line)').attr('stroke-width', 2);

    svg.append('text').attr('class', 'axis-note').attr('x', LEFT).attr('y', 10).text('RECEIVES →');
    svg.append('text').attr('class', 'axis-note').attr('x', 2).attr('y', TOP - 8).text('GIVES ↓');

    const plot = svg.append('g').attr('transform', `translate(${LEFT},${TOP})`);
    const crossRow = plot.append('rect').attr('class', 'cross').attr('x', -LEFT).attr('visibility', 'hidden');
    const crossCol = plot.append('rect').attr('class', 'cross').attr('y', -TOP + 14).attr('visibility', 'hidden');
    return { svg, crossRow, crossCol, cellLayer: plot.append('g'), labelLayer: plot.append('g'), blocLayer: plot.append('g') };
  }

  const cellTip = d => {
    const head = `<b>${nameOf(d.giver)} → ${nameOf(d.receiver)}</b><br>`;
    return `${head}<span class="m">Average ${signed(d.value.fav)}</span><br><span class="m">Total points ${d3.format(',')(d.value.points)}</span><br><span class="m">Finals ${d.value.finals}</span>`;
  };

  // ---------- linking the views: one group in focus, in the matrix, on the map and in the list

  function focusBloc(bloc) {
    d3.select('#matrix').classed('has-focus', !!bloc);
    d3.selectAll('#matrix .cell').classed('in-focus', d => !!bloc && bloc.set.has(d.giver) && bloc.set.has(d.receiver));
    d3.selectAll('#matrix .bloc-box').classed('in-focus', b => b === bloc);
    d3.selectAll('#blocs li').classed('is-on', b => b === bloc);
    map.spotlight(bloc ? bloc.set : null);
  }
  const focusCountry = id => focusBloc(blocOf(id) ?? null);   // a country in no bloc puts nothing in focus

  // ---------- the list of groups

  function renderList() {
    d3.select('#blocs').selectAll('li').data(blocs.length ? blocs : [null]).join('li')
      .html(b => (!b ? '<span></span><span class="members">No blocs at this threshold.</span>' : `
        <span class="badge" style="background:${b.colour};color:${b.ink}">${b.name}</span>
        ${b.inside == null ? '<span></span>' : `<span class="inside" style="background:${colour(b.inside)};color:${colour.ink(b.inside)}" title="Average favoritism between members">${signed(b.inside)}</span>`}
        <span class="members">${b.members.map(id => `<a href="index.html#${id}">${nameOf(id)}</a>`).join(', ')}</span>`))
      .on('mouseenter', (e, b) => focusBloc(b ?? null))
      .on('mouseleave', () => focusBloc(null));
  }

  // ---------- wiring

  function render({ reanalyse = true } = {}) {
    tooltip.hide();
    if (reanalyse) model = analyse();
    ({ blocs } = findBlocs(model, state.threshold, id => byId.get(id).region, countryBorders));
    saveBlocSettings(state);
    $('matrix-years').textContent = yearsLabel(state.from, state.to);
    renderMatrix();
    renderList();
    // Only bloc members are coloured. Every other country (no bloc, too little data, or not in
    // the contest in these years) is grey like the countries outside Eurovision, with no hover.
    map.markAbsent(id => !blocOf(id));
    map.paint({
      fill: id => blocOf(id)?.colour ?? 'var(--land)',
      ink: id => blocOf(id)?.ink ?? 'var(--muted)',
    });
    map.relabel(id => blocOf(id)?.letter ?? '', 22);   // the letter says which bloc, so colour is not the only cue
  }

  const legend = () => drawFavoritismLegend(d3.select('#legend'), colour);
  onThemeChange(() => { colour = createFavoritismScale(); legend(); render({ reanalyse: false }); });
  legend();
  render();
  ready = true;
});
