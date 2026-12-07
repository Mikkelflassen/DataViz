// Favoritism over time: extra points to countries in the same group, by voting system.
//
// A toggle picks the groups:
//  - Voting blocs (default): the blocs follow the blocs page. Its year range and minimum strength
//    are saved in the browser when they change there, and read here (analysis/blocs.js). This page
//    has no slider of its own; the line under the title says which settings are in use and links
//    back to change them.
//  - Regions: the fixed regions from countries.json, the page's original view.
// A second toggle splits the bars by voting system (four kinds of vote) or by time period (every vote,
// whoever cast it). Both choices are remembered in the browser.
/* global d3 */

import { startPage, segmented } from '../shared/page.js';
import { loadCountries, loadVotes, loadJuryTelevote, yearsLabel } from '../shared/data.js';
import { createTooltip } from '../shared/tooltip.js';
import { analyseVotes, countryBorders, describeBlocs, loadBlocSettings } from '../analysis/blocs.js';
import { extraPointsByKind, blocBars, KINDS, PERIODS } from '../analysis/bloc-bias.js';
import { renderBlocBias } from './bias-blocs.js';

const $ = id => document.getElementById(id);
const VIEW_KEY = 'eurovision-dataviz:bias-view';
const SPLIT_KEY = 'eurovision-dataviz:bias-split';
const TITLE = { blocs: 'bloc', regions: 'region' };
const SPLITS = {
  kind: { kinds: KINDS, title: 'by voting system', aria: 'for juries 1957–1996, televote 2004–2008, and jury and televote 2016–2023' },
  period: { kinds: PERIODS, title: 'by period', aria: 'for 1957–1974, 1975–2003, 2004–2015 and 2016–2023, all votes' },
};
const remembered = (key, allowed, fallback) => { try { const v = localStorage.getItem(key); return allowed.includes(v) ? v : fallback; } catch { return fallback; } };
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* not remembered */ } };

startPage(async () => {
  const [countries, votes, split, topology] = await Promise.all([
    loadCountries(), loadVotes(), loadJuryTelevote(), d3.json('data/europe.topo.json'),
  ]);
  const byId = new Map(countries.map(c => [c.id, c]));
  const nameOf = id => byId.get(id)?.name ?? id;
  const tooltip = createTooltip();

  const settings = loadBlocSettings();
  const model = analyseVotes(votes, settings.from, settings.to);
  const { blocs } = describeBlocs(model, settings.threshold, id => byId.get(id).region, countryBorders(topology));

  const regions = d3.groups(countries, c => c.region).map(([name, list]) => ({ name, members: list.map(c => c.id) }));

  const groupsFor = { blocs, regions };
  const extra = {};   // per split, worked out the first time it is needed
  const done = {};    // each combination of groups and split is worked out once, the first time it is shown
  const view = { mode: remembered(VIEW_KEY, ['blocs', 'regions'], 'blocs'), split: remembered(SPLIT_KEY, ['kind', 'period'], 'kind') };

  function show() {
    const { mode, split: by } = view;
    const { kinds } = SPLITS[by];
    extra[by] ??= extraPointsByKind(votes, split, kinds);
    done[`${mode}/${by}`] ??= blocBars(extra[by], groupsFor[mode], kinds);
    tooltip.hide();
    $('group-word').textContent = TITLE[mode];
    $('split-word').textContent = SPLITS[by].title;
    $('bloc-settings').hidden = mode !== 'blocs';
    $('keys-kinds').hidden = by !== 'kind';
    $('keys-periods').hidden = by !== 'period';
    $('blocs-chart').setAttribute('aria-label', `Grouped bar chart: per ${mode === 'blocs' ? 'voting bloc' : 'region'}, the extra points countries gave songs from their own ${TITLE[mode]}, ${SPLITS[by].aria}`);
    d3.selectAll('#group-view button').attr('aria-pressed', function () { return String(this.dataset.value === mode); });
    d3.selectAll('#split-view button').attr('aria-pressed', function () { return String(this.dataset.value === by); });
    renderBlocBias($('blocs-chart'), tooltip, { bars: done[`${mode}/${by}`], blocs: groupsFor[mode], nameOf, mode, kinds });
    remember(VIEW_KEY, mode);
    remember(SPLIT_KEY, by);
  }

  $('bloc-settings').innerHTML = `Blocs from <a href="voting-blocs.html">Voting blocs</a>: ` +
    `<span class="mono">${yearsLabel(settings.from, settings.to)}</span>, minimum strength <span class="mono">+${settings.threshold.toFixed(1)}</span>` +
    (blocs.length ? '' : ' (no blocs at this strength)');
  segmented($('group-view'), mode => { view.mode = mode; show(); });
  segmented($('split-view'), by => { view.split = by; show(); });
  show();

  // The settings may change while this page is open (the blocs page in another tab) or while it
  // waits in the browser's back/forward cache. Redraw from scratch then, once the user looks again.
  const same = s => s.from === settings.from && s.to === settings.to && s.threshold === settings.threshold;
  const refreshIfChanged = () => { if (!document.hidden && !same(loadBlocSettings())) location.reload(); };
  let wait = 0;
  addEventListener('storage', () => { clearTimeout(wait); wait = setTimeout(refreshIfChanged, 400); });
  document.addEventListener('visibilitychange', refreshIfChanged);
  addEventListener('pageshow', e => { if (e.persisted) refreshIfChanged(); });
});
