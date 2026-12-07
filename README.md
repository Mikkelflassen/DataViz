# Eurovision favoritism

Website for our Data Visualization project (Aarhus University, fall 2026) on voting in the Eurovision finals, 1957–2023.

The question behind every page is the same: which countries give each other more points than the songs alone would explain?

**Live site:** https://mikkelflassen.github.io/DataViz/ (GitHub Pages, built from `main`). Add a country code to open the map on it, e.g. `#se` for Sweden.

## Pages

| Page | File | What it shows |
| --- | --- | --- |
| Country map | `index.html` | Opens on the points each country received per final, compared with the average entry. Pick a country (click it again to go back) and see who gives it more or fewer points than expected, or who it favours. Countries in no final in the chosen years are grey. Beside the map, the strongest mutual pairs as paired bars. |
| Jury vs televote | `jury-televote.html` | Finding 3.3. Average jury points against average televote points per country for 2016–2023, and one country year by year. |
| Voting blocs | `voting-blocs.html` | All countries at once, in a matrix sorted by clustering, next to a map of the groups that come out. |
| Bias over time | `bias-over-time.html` | Finding 3.4. Extra points to countries in the same voting bloc, per bloc, for juries 1957–1996, televote 2004–2008, and jury and televote 2016–2023 (grouped bars with 95% intervals). The blocs are the ones on the Voting blocs page, with its current sliders; this page has no slider of its own. A toggle switches to the original view with fixed regions, and another splits the bars by time period instead of by voting system. |

The logo in the top bar leads back to the country map.

## Run it

The pages load their data with `fetch`, so they have to come from a web server. Opening `index.html` by double-clicking will show an error message.

In VS Code, right-click `index.html` and choose **Open with Live Server**. Without VS Code:

```
python3 -m http.server 8000
```

and open http://localhost:8000. Everything works offline except the web fonts, which fall back to system fonts.

There is no build step and nothing to install. D3 and topojson-client are checked in under `js/vendor/`.

## Working together

`main` is what the live site shows, and everyone works directly on `main`. Every push updates https://mikkelflassen.github.io/DataViz/ within a minute or two, so a change goes live as soon as it is pushed. There are no branches or pull requests.

### One-time setup

1. Accept the collaborator invite for this repo (it arrives by email from GitHub).
2. In VS Code, install the **Codex** extension (by OpenAI) and sign in with your ChatGPT account. Install **Live Server** as well.
3. Clone the repo: **Source Control → Clone Repository** and paste `https://github.com/Mikkelflassen/DataViz.git`, or in a terminal:

   ```
   git clone https://github.com/Mikkelflassen/DataViz.git
   ```

4. The first time you push, VS Code asks you to sign in to GitHub. Use the account that was invited.

### Making a change

1. **Get the latest version** before you start:

   ```
   git pull
   ```

2. **Ask Codex** for the change in its side panel, e.g. "On the voting blocs page, make the legend text larger." Read what it proposes before accepting.
3. **Check it** with Live Server. Click through the page you changed and at least one other page. What you push is live right away, so this is the only check before the site changes.
4. **Commit and push** from Source Control (or `git add -A`, `git commit -m "Larger legend on voting blocs page"`, `git push`).
5. Open https://mikkelflassen.github.io/DataViz/ a minute or two later and check that it looks right.

If the push is **rejected** because someone else pushed first, run `git pull`, then push again. If `git pull` reports a **conflict**, two people changed the same lines: let Codex or VS Code help resolve the marked lines, check the page again in Live Server, commit and push.

To undo a change that broke the site, find its commit under **Source Control → Graph** (or `git log --oneline`) and run `git revert <commit>` followed by `git push`.

To keep conflicts rare, agree who works on which page. Each page has its own `js/pages/<page>.js` and `css/<page>.css`, so two people on two different pages never collide. Shared files (`css/site.css`, `js/shared/`) are worth a heads-up in the group chat before changing them.

## How the code is organised

```
index.html, voting-blocs.html, ...   markup only: controls, empty <svg>, help texts
css/site.css                         colours, type, top bar, controls, cards
css/<page>.css                       the few rules only one page needs
js/pages/<page>.js                   one ES module per page
js/shared/                           code more than one page uses
  page.js                            start-up, error message, theme helpers
  data.js                            loading the CSV/JSON files, pair averages
  europe-map.js                      the base map (drawn once, then repainted)
  favoritism-scale.js                red/blue symlog colour scale and its legend
  year-range.js                      two-handle year slider; drag the middle to move the whole range
  label-placement.js                 names next to dots without overlaps
  tooltip.js, help.js, nav.js        tooltip, "?" buttons, top bar
  detect-country.js                  which country the map opens on
js/analysis/cluster.js               hierarchical clustering for the blocs page
data/                                what the pages load
data/raw/votes.csv                   the source data, untouched
scripts/build_data.py                turns the raw file into the files in data/
```

Each page script follows the same order: load the data, keep the user's choices in one `state` object, and call `render()` whenever the state changes. Things that never change (the map shapes, axis titles) are drawn once. Things that do change go through D3 data joins, so a dot or a country keeps its element and moves or recolours.

Colours live in CSS custom properties in `css/site.css`, with a second set for dark mode. The SVG refers to them as `var(--name)`, so the charts follow the theme without being redrawn. The exception is the red/blue scale, which D3 has to interpolate from actual colour values.

### Adding a page

1. Copy `jury-televote.html`. It has the top bar, the shared styles and a few "?" buttons to copy from.
2. Add a `js/pages/<name>.js` that calls `startPage(async () => { ... })`.
3. Add one line to `PAGES` at the top of `js/shared/nav.js`.

### Rebuilding the data

```
python3 scripts/build_data.py
```

reads `data/raw/votes.csv` and rewrites `votes-finals.csv` and `jury-televote.csv`. It only uses Python's standard library. `countries.json`, `europe.topo.json` and `voting-systems.json` are edited by hand.

## How the numbers work

Favoritism is the points a country gave minus the average the receiver got from all voters that year. It is then averaged over the finals both countries were in.

Points are standardised before averaging, because the points systems hand out very different amounts: one point per juror in the 1960s, 58 points per voter from 1975, and twice that since jury and televote were split in 2016. Each year's points are scaled so they have the same spread (standard deviation) as an average 1975–2015 final. Values stay in points on the familiar 12-point scale, and a 1960s final counts as much as a recent one. This happens in `loadVotes` in `js/shared/data.js`, so the map and the blocs page both use it. Totals in tooltips are the points actually given.

The 2023 "rest of world" televote is left out, a country's own row (always 0) is dropped, and there was no contest in 2020.

A pair needs enough shared finals before its average is shown: at least 5 for ranges of 20 years or more, 3 for 8 to 19 years and 1 for shorter ranges.

With no country picked, the map shows how many points each country received per final: for each final, the mean points it got per voting country minus the mean for every entry in that final, averaged over the finals it was in, with the same minimum number of finals as for pairs. That is in points per voter like favoritism, so both views use the same red/blue scale; averaging per final keeps countries with many finals from looking stronger just for having been there more often. A country without data is grey, like the countries outside Eurovision, and cannot be hovered or selected: it was in no final in those years, or in too few finals (with no country selected) or too few shared finals with the selected one.

There was no contest in 2020. The line charts keep 2020 on the time axis as a hollow point on a straight 2019–2021 line that fades out toward 2020 and back in (`js/shared/no-contest.js`).

The map's colour scale is a symmetric log scale from −14 to +14 with constant 1. It is linear near 0 and logarithmic further out, because half of all pairs are within ±1 point while a few reach +13. Red and blue of the same strength mean the same number of points.

The strongest pairs are the pairs with the highest average of the two directions. They are shown beside the map as a paired bar chart: one row per pair, each country's bar growing from the middle toward its own name, all on one scale from zero. Hovering a row outlines the two countries on the map and dims the rest; hovering a country on the map picks out its rows.

On the blocs page, the similarity between two countries is the mean of their favoritism in both directions. Countries are clustered bottom-up with average linkage, and the leaf order of that tree sorts the matrix. A branch of the tree is a bloc when its members favour each other by at least the slider value on average (default +2.5 points). Members whose own tie to the rest of the bloc is below that value are then removed, weakest first. Everyone else is in no bloc. Letters and colours (`js/analysis/blocs.js`): the blocs that still exist at +6.0 get the first letters (A, B, C, …); going down the slider they grow and keep their letter and colour. A merged bloc keeps the earlier letter of the blocs inside it, so when a bloc splits as the slider moves up, the other part comes out with a letter of its own that is not in use there, and its own colour. Letters go by how long a bloc lasts as the slider moves up in the chosen years: Group A survives to the highest strength (ties: the closer bloc first), so moving the slider up, the blocs that disappear are always those with the letters furthest from A, and a bloc never changes letter along the strength slider. Colours also follow a bloc across year ranges: they are fixed once on 1957–2023 (keeping apart blocs shown together there or in the eras 1975–2003, 2004–2015 and 2016–2023), and in other years a bloc takes the colour of the 1957–2023 bloc it shares the most countries with. Letters cannot be fixed across year ranges as well, because which bloc outlasts which depends on the years (over 469 tested ranges, Estonia–Finland outlasts Slovenia–Croatia–Bosnia in 37 and the reverse in 122). With nine colours for more blocs than that, a bloc occasionally gets another colour when it would otherwise share one with a bloc shown next to it (about 6% of one-year moves of the year slider). At most eight blocs are shown at once, the most lasting ones. A country is left out of a period altogether if it lacks a two-way value with at least half of the others. Blocs are named Group A, B, … (on the bias page, a bloc of only two countries is named after them, e.g. "Greece – Cyprus"); the `region` field in `countries.json` only steers which colour a bloc gets. The code is in `js/analysis/blocs.js`, shared with the bias page. The page saves its year range and minimum strength in the browser (localStorage) whenever they change, and starts from them the next time.

On the jury page, the values are the average jury and televote points a country received per voting country in 2016–2023 finals, rest-of-world televote included. The gap is jury minus televote. A country is named in the scatterplot when its gap is 2 points or more either way (the dots outside the two dashed lines). Only the data decides this, never the screen size, how crowded the plot is or which country is selected, and the gap lists show exactly the named countries. Each name sits beside its dot, or further out on a leader line when the dot is crowded, and stays clear of all other dots so it cannot be read as a neighbour's. Names are only laid out again when the dots move (years, window size); clicking a country changes nothing in the layout. On a phone-sized plot the names are country codes, and where even a code does not fit, the country is still in the list.

On the bias page, the favoritism of a vote is its points minus the average the other voting countries gave the same song that year (the giver itself left out), standardised to the 12-point scale in the same way as on the other pages: each year's points are scaled so their spread matches an average 1975–2015 final (reference spread 3.67 points). From 2016 the jury and the televote are separate sets of points, each scaled on its own and compared with the other juries or the other televotes.

The bias page shows "extra points to countries in the same bloc": that same favoritism, averaged over the votes a country gave to another member of its own bloc. All other votes (between two blocs, or from or to a country in no bloc) are left out of the chart. The blocs are not fixed: the bias page reads the year range and minimum strength last used on the Voting blocs page and finds the same blocs again with the same code (`js/analysis/blocs.js`), so moving those sliders changes which groups the bias page shows. The line under the chart title says which settings are in use and links back to the blocs page. Group names, order and colours are the same on both pages; hovering or focusing a bloc's name lists its countries. A toggle above the chart (Voting blocs / Regions) switches to the original view: the fixed regions from `countries.json`, sorted by their largest bar; votes between regions are left out. Both views are worked out with the same code; the regions view gives the same values as the earlier precomputed `region-bars.json`. A second toggle, "Split by", shows the same groups over time instead of by kind of vote: four periods, 1957–1974 (the early jury systems), 1975–2003, 2004–2015 and 2016–2023, matching the big changes in the voting system. Every vote in a period counts, jury or televote alike (from 2016 the total of both); the favoritism, bootstrap and pooling are the same as above, per period. Time is ordered, so the periods use a sequential colour ramp (viridis, colour-blind safe; lecture 9 on mapping time to colour), light to dark from early to late. Both choices are remembered in the browser. Because the blocs change, the bars are worked out in the browser (`js/analysis/bloc-bias.js`, about 20–90 ms), not ahead of time. It is a grouped bar chart (lecture 3) with four bars per bloc, one per kind of vote, each taken only from years in which that rule applied in every country: juries 1957–1996, televote 2004–2008 (every country televoted, juries only as back-up), and the jury and the televote of 2016–2023, which give separate sets of points. The mixed years are left out because their votes cannot be put down to either: 1997 (five countries trialled televoting, twenty used juries), 1998–2003 (televote, with juries where televoting was not possible, and a free choice of 50/50 in 2001–2002) and 2009–2015 (jury and televote combined into one set of points). Source: "Voting at the Eurovision Song Contest" on Wikipedia, and eurovision.tv for 1997.

Not every bloc was in the contest in every period: many of its countries only joined in the 1990s, so some blocs met each other in a handful of finals before 1997, and a bloc whose members never voted for each other in a period gets a dash instead of a bar. A plain average of a few votes is mostly noise, so two standard tools are used. The standard error of each average comes from a cluster bootstrap that resamples whole contests (votes in one final are not independent; 2000 rounds, fixed seed), and is never below s/√n of the votes, which also covers a bloc seen in a single final. Each bar is then a partial-pooling (empirical Bayes) estimate: the bloc's average is pulled towards the average of all blocs for the same kind of vote, with weight w = τ² / (τ² + se²), where τ² is how much the blocs really differ (method of moments: the vote-weighted spread of the bloc averages minus their average squared standard error). A bloc with many votes keeps w close to 1; one with few votes leans on the shared average. With fewer than three blocs that have votes in a period there is too little to estimate τ from, so those bars are not pooled. The thin line through each bar is its 95% interval, estimate ± 1.96·√w·se, so a bar that rests on few votes visibly has a long line. The interval also counts how uncertain the shared average itself is: estimate ± 1.96·√(w·se² + (1−w)²·se_shared²) (Morris 1983). This matters when the blocs differ less than their noise. Then τ² comes out at zero, every bloc leans fully on the shared average and all bars in that period have the same height. That happens for televote 2004–2008 at minimum strength 4.5 and up: only five contests, a handful of votes per bloc, and bloc averages of about +6 to +9 that the data cannot tell apart, so every bar shows the shared +7.5. Before this was added the interval shrank to nothing in that case, which overstated how certain the +7.5 is; it is now about ±0.7. The calculation was checked against the Python version it replaces (which used fixed regions): with the regions as groups it gives the same vote counts and averages.

Colours: the Okabe–Ito palette (Okabe and Ito, "Color Universal Design"), the most widely recommended colour-blind-safe palette, used as given without tints and the same in light and dark mode: sky blue and blue for the juries, orange and vermillion for the televote. Checked with a palette validator under simulated protanopia, deuteranopia and tritanopia (light mode: all checks pass; the two lighter colours have under 3:1 contrast with white). Nothing depends on colour alone: the order of the four bars is the same in every group, and the bars carry no value labels, the grid gives the values.

The bar layout follows lecture 3's rules for bar charts: the y axis always starts at zero; the four bars in a group touch, as in the lecture's grouped column chart, with a hairline between them; the gap between groups is 75% of a bar's width (the lecture's 50–75%); and the groups fill the chart's full width, but no bar gets wider than 30 units: with only a few blocs the bars keep that width and sit in the middle of the full-width grid instead of growing fat. With 6 regions or 8 blocs the bars are narrower than that, so those views fill the width.



## Design choices and where they come from

These are the decisions we expect to be asked about, with the lecture or paper each one rests on.

The pages follow Shneiderman's "overview first, zoom and filter, then details on demand" (lecture 4). The map and the matrix are the overviews, the year slider and country picker filter, and exact values sit in tooltips and "?" boxes so the charts stay light on text.

The same red/blue scale is used on the map, in the side lists and in the blocs matrix, and the jury/televote colours are the same on both pages that use them. That is the rule of consistency for multiple views (Baldonado et al. 2000, lecture 4). On the blocs page the matrix, the map and the list are linked: hovering a group in one fades everything else in the other two (brushing and linking, same lecture).

The blocs page uses a matrix because the graph is dense: almost every country has a value for almost every other. Lecture 11 gives that as the first reason to prefer a matrix over a node-link diagram. The rows and columns are ordered by the clustering so that groups form blocks on the diagonal, which is the idea behind ordering a matrix towards Robinson form (Wu et al. 2008, lecture 11). How strong a bloc has to be is a slider because clustering has no single right answer; letting the reader steer the algorithm is the visual analytics idea from lecture 13. Countries that fit no bloc are left grey instead of being forced into the nearest one, so the picture does not claim more structure than the data has (lecture 5: the visualization should show the data and only the data).

The strongest pairs are not drawn on the map. We tried arrows and then tapered wedges: they crossed each other in the Balkans, competed with the map colours, and their width was hard to compare. Mackinlay's ranking of visual channels (1986, lecture 9) puts position and length well above width or area for quantities, so each pair is now a row of two bars on a shared zero baseline. The map and the chart are linked by hover in both directions (brushing and linking, lecture 4), so the geography is still one move away.

The scatterplot answers lecture 3's checklist like this. Both axes share one scale and the plot is square, so the diagonal is at 45° and distance from it is the gap. Grid lines are faint. The reference line is jury = televote; we left out a trend line because the diagonal is the comparison that matters here. Dots are large enough to click, and only dots that can carry a name without clutter get one.

The line charts mark rule changes with vertical lines and keep the y-axis starting at 0. Chart 1 has the strip of voting systems directly under it, on the same time axis, so a jump in the line can be read against the rule change that caused it. Time is mapped to position on a linear axis throughout (lecture 9).

The bias page title describes what is shown and leaves the conclusion to the reader. Countries and pairs with too little data are greyed out (hatched in the blocs matrix) instead of being coloured as 0, an explicit encoding of missing data (lecture 6).

## Limits

Favoritism here is a description of voting patterns. It does not show why countries vote as they do: shared language, diaspora and similar music taste all produce the same pattern.

The clustering is one reasonable method among several, and bloc borders move when the years or the strength bar change. Blocs that hold together across settings deserve more trust than ones that appear at a single setting. The eight bloc colours cannot all be told apart by colour-blind readers, which is why each bloc also has a letter on the map and in the matrix.

## Sources

Data: Spijkervet, eurovision-dataset (GitHub/Zenodo). Map geometry: Natural Earth 1:50m via world-atlas. Voting rules by year: the EBU's published rules as summarised on Eurovisionworld and Wikipedia ("Voting at the Eurovision Song Contest").
