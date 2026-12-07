// Extra points to countries in the same group, by who voted (bias page).
//
// Two kinds of group, switched with the toggle on the page:
//  - 'blocs': the blocs on the blocs page, with its current year range and strength, in letter
//    order and with the bloc's colour as a strip above the name.
//  - 'regions': the fixed regions from countries.json (the original view), sorted by their largest
//    bar.
// Only votes within a group are shown; votes between groups (or from or to a country in no bloc)
// are left out.
// The numbers are worked out in analysis/bloc-bias.js. This file only draws them: a grouped bar
// chart, following lecture 3's rules for bar charts:
//  - the full y axis, from zero;
//  - the bars in a group touch (as in the lecture's grouped column chart), and the gap between
//    groups is 75% of a bar's width (the lecture's 50-75%);
//  - bars are never wider than a tenth of the longest bar (aspect ratio of at least 10:1), so with
//    few groups the chart is narrower and centred rather than wider bars;
//  - no numbers on the bars: the grid gives the values.
//
// Colours of the bars: the Okabe-Ito colour-blind-safe palette, used as given (no tints), the same
// in light and dark mode: blues for juries, orange and vermillion for televote. The order of the
// bars is the same in every group. Hovering or focusing a bloc's name lists its countries; the bars
// have no hover box.
/* global d3 */

import { KINDS } from '../analysis/bloc-bias.js';   // the default split; PERIODS is the other

const GAP = 0.75;      // gap between groups, as a share of one bar's width (lecture 3: 50-75%)
const RATIO = 10;      // the longest bar is at least this many bar widths long (lecture 3: >= 10:1)

/**
 * @param bars    analysis/bloc-bias.js blocBars()
 * @param blocs   the groups: {name, members, colour?}, e.g. analysis/blocs.js describeBlocs().blocs
 * @param nameOf  country id -> name
 * @param mode    'blocs' or 'regions'
 * @param kinds   what the bars in a group are: KINDS (who voted) or PERIODS (time periods)
 */
export function renderBlocBias(svgNode, tooltip, { bars, blocs, nameOf, mode = 'blocs', kinds = KINDS }) {
  const groups = blocs.map(bloc => ({ s: bloc.name, bloc, bars: kinds.map(k => ({ k, ...bars.get(bloc.name).get(k.key) })) }));
  const known = b => b.est != null;
  // regions: by their largest estimate, as in the original view
  if (mode === 'regions') groups.sort((a, b) => d3.max(b.bars.filter(known), d => d.est) - d3.max(a.bars.filter(known), d => d.est));

  const W = 900, H = 400, M = { left: 44, right: 12, top: 24, bottom: 58 };   // room for two-line names
  const svg = d3.select(svgNode).attr('viewBox', `0 0 ${W} ${H}`);
  svg.selectAll('*').remove();
  if (!groups.length) {
    svg.append('text').attr('class', 'note').attr('x', W / 2).attr('y', H / 2).attr('text-anchor', 'middle')
      .text('No blocs at this minimum strength');
    return;
  }

  const all = groups.flatMap(g => g.bars.filter(known).flatMap(b => [b.lo, b.hi]));
  const y = d3.scaleLinear(d3.extent([...all, 0]), [H - M.bottom, M.top]).nice();
  const longest = d3.max(groups.flatMap(g => g.bars.filter(known)), b => Math.abs(y(b.est) - y(0))) || 0;

  // bar width: as wide as fits, but at most a tenth of the longest bar
  const K = kinds.length, G = groups.length;
  const units = G * K + (G + 1) * GAP;   // in bar widths: the bars, a gap between groups and a gap at each end
  const plotW = W - M.left - M.right;
  const bw = Math.min(plotW / units, longest ? longest / RATIO : Infinity);
  const used = units * bw;
  const left = M.left + (plotW - used) / 2, right = left + used;
  const groupX = i => left + bw * (GAP + i * (K + GAP));
  const groupW = K * bw;

  const grid = svg.append('g').attr('class', 'grid').selectAll('g').data(y.ticks(6)).join('g');
  grid.append('line').attr('x1', left).attr('x2', right).attr('y1', y).attr('y2', y).classed('zero', t => !t);
  grid.append('text').attr('class', 'tick-label').attr('x', left - 8).attr('y', t => y(t) + 4).attr('text-anchor', 'end').text(t => (t ? d3.format('+d')(t) : '0'));
  svg.append('text').attr('class', 'note').attr('x', Math.max(4, left - 40)).attr('y', 12).text('↑ extra points');

  const group = svg.append('g').selectAll('g').data(groups).join('g').attr('transform', (g, i) => `translate(${groupX(i)},0)`);

  // the bloc's colour, as on the blocs page, in a strip between the bars and the name
  const labelY = H - M.bottom + 26;
  group.filter(g => g.bloc.colour).append('rect').attr('class', 'bloc-strip')
    .attr('x', groupW * 0.2).attr('width', groupW * 0.6).attr('y', H - M.bottom + 6).attr('height', 5).attr('rx', 2)
    .attr('fill', g => g.bloc.colour);

  // bloc names: the only hover target, also reachable with the keyboard
  const members = g => g.bloc.members.map(nameOf).sort().join(', ');
  // a bloc of two countries is named after them here (only on this page; the blocs page keeps "Group A")
  const shownName = g => (g.bloc.pair ? g.bloc.members.map(nameOf).join(' – ') : g.bloc.name);
  const tipFor = g => `<b>${shownName(g)}</b><br><span class="m">${members(g)}</span>`;
  group.append('text').attr('class', 'glabel').attr('x', groupW / 2).attr('y', labelY)
    .attr('text-anchor', 'middle').attr('tabindex', 0).attr('role', 'button')
    .attr('aria-label', g => `${shownName(g)}: ${members(g)}`)
    .each(function (g) {
      // a bloc of two countries is named after them, one name per line so they fit the column
      const lines = g.bloc.pair ? g.bloc.members.map(nameOf) : [g.bloc.name];
      d3.select(this).selectAll('tspan').data(lines).join('tspan')
        .attr('x', groupW / 2).attr('dy', (d, i) => (i ? '1.15em' : 0)).text(d => d);
    })
    .on('mousemove', (e, g) => tooltip.show(e, tipFor(g)))
    .on('mouseleave', () => tooltip.hide())
    .on('focus', function (e, g) { const r = this.getBoundingClientRect(); tooltip.show({ clientX: r.left + r.width / 2, clientY: r.bottom }, tipFor(g)); })
    .on('blur', () => tooltip.hide());

  // bars and 95% intervals; a bloc whose members never voted for each other in a period gets a dash
  const bar = group.selectAll('g.vbar').data(g => g.bars).join('g').attr('class', b => `vbar ${b.k.key}`)
    .attr('transform', (b, j) => `translate(${j * bw},0)`);
  const mid = bw / 2, cap = Math.min(3, bw / 4);
  const shown = bar.filter(known);
  shown.append('rect').attr('class', 'fill').attr('width', bw)
    .attr('y', b => Math.min(y(b.est), y(0))).attr('height', b => Math.abs(y(b.est) - y(0)));
  const ci = shown.append('g').attr('class', 'ci');
  ci.append('line').attr('x1', mid).attr('x2', mid).attr('y1', b => y(b.lo)).attr('y2', b => y(b.hi));
  ci.append('line').attr('x1', mid - cap).attr('x2', mid + cap).attr('y1', b => y(b.lo)).attr('y2', b => y(b.lo));
  ci.append('line').attr('x1', mid - cap).attr('x2', mid + cap).attr('y1', b => y(b.hi)).attr('y2', b => y(b.hi));
  bar.filter(b => !known(b)).append('text').attr('class', 'bval none').attr('x', mid).attr('y', y(0) - 5)
    .attr('text-anchor', 'middle').text('–')
    .append('title').text('No votes between members in these years');
}
