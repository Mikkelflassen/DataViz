// Extra points to countries in the same group, by who voted (bias page).
//
// Two kinds of group, switched with the toggle on the page:
//  - 'blocs': the blocs on the blocs page, with its current year range and strength, in letter
//    order and with the bloc's colour as a strip above the name; "Outside blocs" last.
//  - 'regions': the fixed regions from countries.json (the original view), sorted by their largest
//    bar; "Between regions" last.
// The numbers are worked out in analysis/bloc-bias.js. This file only draws them: a grouped bar
// chart (lecture 3).
//
// Colours of the bars: the Okabe-Ito colour-blind-safe palette, used as given (no tints), the same
// in light and dark mode: blues for juries, orange and vermillion for televote. Every bar also
// carries its value, so nothing depends on colour alone. Hovering or focusing a bloc's name lists
// its countries; the bars have no hover box.
/* global d3 */

import { KINDS } from '../analysis/bloc-bias.js';   // the default split; PERIODS is the other

const OTHER = 'other';
const OTHER_TEXT = {
  blocs: { name: 'Outside blocs', tip: 'Votes between two blocs, or from or to a country in no bloc' },
  regions: { name: 'Between regions', tip: 'Votes to a country in another region' },
};
const signed = v => (Math.abs(v) < 0.05 ? '0.0' : d3.format('+.1f')(v));

/**
 * @param bars    analysis/bloc-bias.js blocBars()
 * @param blocs   the groups: {name, members, colour?}, e.g. analysis/blocs.js describeBlocs().blocs
 * @param nameOf  country id -> name
 * @param mode    'blocs' or 'regions'
 * @param kinds   what the bars in a group are: KINDS (who voted) or PERIODS (time periods)
 */
export function renderBlocBias(svgNode, tooltip, { bars, blocs, nameOf, mode = 'blocs', kinds = KINDS }) {
  const byName = new Map(blocs.map(b => [b.name, b]));
  const other = OTHER_TEXT[mode];
  const NAME = s => (s === OTHER ? other.name : byName.get(s).name);
  const groups = [...blocs.map(b => b.name), OTHER]
    .map(s => ({ s, bloc: byName.get(s), bars: kinds.map(k => ({ s, k, ...bars.get(s).get(k.key) })) }));
  // regions: by their largest estimate, as in the original view ("between regions" stays last)
  if (mode === 'regions') groups.sort((a, b) => (a.s === OTHER) - (b.s === OTHER) || d3.max(b.bars, d => d.est) - d3.max(a.bars, d => d.est));

  const W = 900, H = 400, M = { left: 44, right: 12, top: 24, bottom: 58 };   // room for two-line names
  const svg = d3.select(svgNode).attr('viewBox', `0 0 ${W} ${H}`);
  svg.selectAll('*').remove();
  const x0 = d3.scaleBand(groups.map(g => g.s), [M.left, W - M.right]).paddingInner(0.22).paddingOuter(0.05);
  const x1 = d3.scaleBand(kinds.map(k => k.key), [0, x0.bandwidth()]).paddingInner(0.14);
  const known = b => b.est != null;
  const all = groups.flatMap(g => g.bars.filter(known).flatMap(b => [b.lo, b.hi]));
  const y = d3.scaleLinear(d3.extent([...all, 0]), [H - M.bottom, M.top]).nice();

  const grid = svg.append('g').attr('class', 'grid').selectAll('g').data(y.ticks(6)).join('g');
  grid.append('line').attr('x1', M.left).attr('x2', W - M.right).attr('y1', y).attr('y2', y).classed('zero', t => !t);
  grid.append('text').attr('class', 'tick-label').attr('x', M.left - 8).attr('y', t => y(t) + 4).attr('text-anchor', 'end').text(t => (t ? d3.format('+d')(t) : '0'));
  svg.append('text').attr('class', 'note').attr('x', 4).attr('y', 12).text('↑ extra points');

  const group = svg.append('g').selectAll('g').data(groups).join('g').attr('transform', g => `translate(${x0(g.s)},0)`);

  // the bloc's colour, as on the blocs page, in a strip between the bars and the name
  const labelY = H - M.bottom + 26;
  group.filter(g => g.bloc?.colour).append('rect').attr('class', 'bloc-strip')
    .attr('x', x0.bandwidth() * 0.2).attr('width', x0.bandwidth() * 0.6).attr('y', H - M.bottom + 6).attr('height', 5).attr('rx', 2)
    .attr('fill', g => g.bloc.colour);

  // bloc names: the only hover target, also reachable with the keyboard
  const members = g => g.bloc.members.map(nameOf).sort().join(', ');
  // a bloc of two countries is named after them here (only on this page; the blocs page keeps "Group A")
  const shownName = g => (g.bloc?.pair ? g.bloc.members.map(nameOf).join(' – ') : NAME(g.s));
  const tipFor = g => (g.bloc ? `<b>${shownName(g)}</b><br><span class="m">${members(g)}</span>`
    : `<b>${other.name}</b><br><span class="m">${other.tip}</span>`);
  group.append('text').attr('class', g => `glabel${g.bloc ? '' : ' other'}`).attr('x', x0.bandwidth() / 2).attr('y', labelY)
    .attr('text-anchor', 'middle').attr('tabindex', 0).attr('role', 'button')
    .attr('aria-label', g => `${shownName(g)}: ${g.bloc ? members(g) : other.tip}`)
    .each(function (g) {
      // a bloc of two countries is named after them, one name per line so they fit the column
      const lines = g.bloc?.pair ? g.bloc.members.map(nameOf) : [NAME(g.s)];
      d3.select(this).selectAll('tspan').data(lines).join('tspan')
        .attr('x', x0.bandwidth() / 2).attr('dy', (d, i) => (i ? '1.15em' : 0)).text(d => d);
    })
    .on('mousemove', (e, g) => tooltip.show(e, tipFor(g)))
    .on('mouseleave', () => tooltip.hide())
    .on('focus', function (e, g) { const r = this.getBoundingClientRect(); tooltip.show({ clientX: r.left + r.width / 2, clientY: r.bottom }, tipFor(g)); })
    .on('blur', () => tooltip.hide());

  // bars, 95% intervals and values; a bloc whose members never voted for each other in a period gets a dash
  const bar = group.selectAll('g.vbar').data(g => g.bars).join('g').attr('class', b => `vbar ${b.k.key}`)
    .attr('transform', b => `translate(${x1(b.k.key)},0)`);
  const bw = x1.bandwidth(), mid = bw / 2;
  const shown = bar.filter(known);
  shown.append('rect').attr('class', 'fill').attr('width', bw)
    .attr('y', b => Math.min(y(b.est), y(0))).attr('height', b => Math.abs(y(b.est) - y(0)));
  const ci = shown.append('g').attr('class', 'ci');
  ci.append('line').attr('x1', mid).attr('x2', mid).attr('y1', b => y(b.lo)).attr('y2', b => y(b.hi));
  ci.append('line').attr('x1', mid - 3).attr('x2', mid + 3).attr('y1', b => y(b.lo)).attr('y2', b => y(b.lo));
  ci.append('line').attr('x1', mid - 3).attr('x2', mid + 3).attr('y1', b => y(b.hi)).attr('y2', b => y(b.hi));
  shown.append('text').attr('class', 'bval').attr('x', mid).attr('text-anchor', 'middle')
    .attr('y', b => (b.est >= 0 ? y(b.hi) - 5 : y(b.lo) + 12)).text(b => signed(b.est));
  bar.filter(b => !known(b)).append('text').attr('class', 'bval none').attr('x', mid).attr('y', y(0) - 5)
    .attr('text-anchor', 'middle').text('–')
    .append('title').text('No votes between members in these years');
}
