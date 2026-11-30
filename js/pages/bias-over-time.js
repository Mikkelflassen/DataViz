// Favoritism over time: extra points to countries in the same bloc, by who voted.
//
// The blocs follow the blocs page: its year range and minimum strength are saved in the browser
// when they change there, and read here (analysis/blocs.js). This page has no slider of its own;
// the line under the title says which settings are in use and links back to change them.
/* global d3 */

import { startPage } from '../shared/page.js';
import { loadCountries, loadVotes, loadJuryTelevote, yearsLabel } from '../shared/data.js';
import { createTooltip } from '../shared/tooltip.js';
import { analyseVotes, countryBorders, describeBlocs, loadBlocSettings } from '../analysis/blocs.js';
import { extraPointsByKind, blocBars } from '../analysis/bloc-bias.js';
import { renderBlocBias } from './bias-blocs.js';

const $ = id => document.getElementById(id);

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

  $('bloc-settings').innerHTML = `Blocs from <a href="voting-blocs.html">Voting blocs</a>: ` +
    `<span class="mono">${yearsLabel(settings.from, settings.to)}</span>, minimum strength <span class="mono">+${settings.threshold.toFixed(1)}</span>` +
    (blocs.length ? '' : ' (no blocs at this strength)');

  const bars = blocBars(extraPointsByKind(votes, split), blocs);
  renderBlocBias($('blocs-chart'), tooltip, { bars, blocs, nameOf });

  // The settings may change while this page is open (the blocs page in another tab) or while it
  // waits in the browser's back/forward cache. Redraw from scratch then, once the user looks again.
  const same = s => s.from === settings.from && s.to === settings.to && s.threshold === settings.threshold;
  const refreshIfChanged = () => { if (!document.hidden && !same(loadBlocSettings())) location.reload(); };
  let wait = 0;
  addEventListener('storage', () => { clearTimeout(wait); wait = setTimeout(refreshIfChanged, 400); });
  document.addEventListener('visibilitychange', refreshIfChanged);
  addEventListener('pageshow', e => { if (e.persisted) refreshIfChanged(); });
});
