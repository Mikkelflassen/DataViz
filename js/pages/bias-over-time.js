// Favoritism over time: extra points to countries in the same group, by who voted.
//
// A toggle picks the groups:
//  - Voting blocs (default): the blocs follow the blocs page. Its year range and minimum strength
//    are saved in the browser when they change there, and read here (analysis/blocs.js). This page
//    has no slider of its own; the line under the title says which settings are in use and links
//    back to change them.
//  - Regions: the fixed regions from countries.json, the page's original view.
// The choice is remembered in the browser.
/* global d3 */

import { startPage, segmented } from '../shared/page.js';
import { loadCountries, loadVotes, loadJuryTelevote, yearsLabel } from '../shared/data.js';
import { createTooltip } from '../shared/tooltip.js';
import { analyseVotes, countryBorders, describeBlocs, loadBlocSettings } from '../analysis/blocs.js';
import { extraPointsByKind, blocBars } from '../analysis/bloc-bias.js';
import { renderBlocBias } from './bias-blocs.js';

const $ = id => document.getElementById(id);
const VIEW_KEY = 'eurovision-dataviz:bias-view';
const TITLE = { blocs: 'bloc', regions: 'region' };

startPage(async () => {
  const [countries, votes, split, topology] = await Promise.all([
    loadCountries(), loadVotes(), loadJuryTelevote(), d3.json('data/europe.topo.json'),
  ]);
  const byId = new Map(countries.map(c => [c.id, c]));
  const nameOf = id => byId.get(id)?.name ?? id;
  const tooltip = createTooltip();

  const settings = loadBlocSettings();
  const model = analyseVotes(votes, settings.from, settings.to);
  const { blocs } = describeBlocs(model, settings.threshold, id => byId.get(id).region, countryBorders(topology), nameOf);

  const regions = d3.groups(countries, c => c.region).map(([name, list]) => ({ name, members: list.map(c => c.id) }));

  const extra = extraPointsByKind(votes, split);
  const views = {
    blocs: () => ({ groups: blocs, bars: blocBars(extra, blocs) }),
    regions: () => ({ groups: regions, bars: blocBars(extra, regions) }),
  };
  const done = {};   // each view is worked out once, the first time it is shown

  function show(mode) {
    done[mode] ??= views[mode]();
    const { groups, bars } = done[mode];
    tooltip.hide();
    $('group-word').textContent = TITLE[mode];
    $('bloc-settings').hidden = mode !== 'blocs';
    $('blocs-chart').setAttribute('aria-label', `Grouped bar chart: per ${mode === 'blocs' ? 'voting bloc' : 'region'}, the extra points countries gave songs from their own ${TITLE[mode]}, for juries 1957–1996, televote 2004–2008, and jury and televote 2016–2023`);
    d3.selectAll('#group-view button').attr('aria-pressed', function () { return String(this.dataset.value === mode); });
    renderBlocBias($('blocs-chart'), tooltip, { bars, blocs: groups, nameOf, mode });
    try { localStorage.setItem(VIEW_KEY, mode); } catch { /* not remembered */ }
  }

  $('bloc-settings').innerHTML = `Blocs from <a href="voting-blocs.html">Voting blocs</a>: ` +
    `<span class="mono">${yearsLabel(settings.from, settings.to)}</span>, minimum strength <span class="mono">+${settings.threshold.toFixed(1)}</span>` +
    (blocs.length ? '' : ' (no blocs at this strength)');
  let start = 'blocs';
  try { if (localStorage.getItem(VIEW_KEY) === 'regions') start = 'regions'; } catch { /* default */ }
  segmented($('group-view'), show);
  show(start);

  // The settings may change while this page is open (the blocs page in another tab) or while it
  // waits in the browser's back/forward cache. Redraw from scratch then, once the user looks again.
  const same = s => s.from === settings.from && s.to === settings.to && s.threshold === settings.threshold;
  const refreshIfChanged = () => { if (!document.hidden && !same(loadBlocSettings())) location.reload(); };
  let wait = 0;
  addEventListener('storage', () => { clearTimeout(wait); wait = setTimeout(refreshIfChanged, 400); });
  document.addEventListener('visibilitychange', refreshIfChanged);
  addEventListener('pageshow', e => { if (e.persisted) refreshIfChanged(); });
});
