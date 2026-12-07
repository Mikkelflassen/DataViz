// The base map of Europe, drawn once per page. The country map and the voting-blocs page
// both use it and only repaint the fills afterwards.
/* global d3, topojson */

export const MAP_WIDTH = 960;
export const MAP_HEIGHT = 760;

// Label positions where the centroid of the shape lands badly (Norway's is in Sweden, and so on).
const LABEL_AT = {
  ru: [40, 56.5], no: [9.3, 61.3], se: [15.2, 62.6], fi: [26, 62.6], fr: [2.4, 46.8], gb: [-1.9, 52.7],
  hr: [15.6, 45.6], gr: [22, 39.5], it: [12.8, 42.9], pt: [-8, 39.8], es: [-3.7, 40.1], tr: [34.5, 39],
  dk: [9.2, 56.1], nl: [5.6, 52.3], il: [34.9, 31.2], ma: [-6.2, 32.2], az: [47.8, 40.4], ua: [31.5, 49.2],
  de: [10.3, 51], ie: [-8.1, 53.2], is: [-18.6, 64.9], cy: [33.1, 35],
};
// Too small to click as shapes, so they are drawn as dots.
const MICRO_STATES = { ad: [1.55, 42.55], mc: [7.42, 43.74], sm: [12.45, 43.94], mt: [14.42, 35.9], lu: [6.12, 49.78] };
const MICRO_R = 8;   // big enough to read the colour
// Every country drawn as a shape gets its code; small ones in a smaller font.
const BIG_ENOUGH = 2200;   // px² on the 960-wide drawing

// ---------- fitting the codes inside their countries
//
// A code must sit inside its own country without touching a border. For each label we test
// where its text box fits completely inside the country's shape (points all over the box),
// take the roomiest spot closest to the preferred position, and only make the text smaller if
// nothing fits. A country by open water that is too small for its code (Cyprus) gets it at full
// size in the sea right next to it, where it overlaps no other country.
//
// Speed: the point tests run hundreds of thousands of times. Asking the SVG engine each time
// (isPointInFill) took about two seconds per page load. Instead every land shape is drawn once
// into a hidden canvas, each in its own colour code (a "picking" or ID buffer), and a point test
// is a lookup in that pixel array. Pixels on an anti-aliased edge decode to no shape, so they
// count as "not inside" and as "not sea": the test errs on the side of keeping clear of borders.

const MIN_LABEL_SIZE = 7;
const CAP_HEIGHT = 0.72;   // capital letters, as a share of the font size
const placements = new Map();   // id|text|size -> {x, y, size}; the shapes never change

// The micro-state dots sit on top of other countries (San Marino inside Italy); codes keep clear.
let dots = [];
const onDot = (x, y) => dots.some(([cx, cy]) => (x - cx) ** 2 + (y - cy) ** 2 < (MICRO_R + 1.5) ** 2);

// ---------- the ID buffer
const HIT_SCALE = 2;   // canvas pixels per map unit: the old tests sampled every 1.5 units
const HIT_W = MAP_WIDTH * HIT_SCALE, HIT_H = MAP_HEIGHT * HIT_SCALE;
// shape k (1-254) as an opaque colour; g and b are checks, so a blend of two codes on an edge
// almost never decodes to a third shape
const codeOf = k => [k, (k * 97 + 31) & 255, (k * 53 + 151) & 255];
const EDGE = -1, SEA = 0;

function buildHitBuffer(nodes) {
  const canvas = document.createElement('canvas');
  canvas.width = HIT_W;
  canvas.height = HIT_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(HIT_SCALE, HIT_SCALE);
  const index = new Map();
  nodes.forEach((node, i) => {
    const k = i + 1;
    index.set(node, k);
    const [r, g, b] = codeOf(k);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fill(new Path2D(node.getAttribute('d')));
  });
  const px = ctx.getImageData(0, 0, HIT_W, HIT_H).data;
  // On a coast the pixel is the shape's own colour, partly transparent: more than half covered
  // counts as the shape, less as sea. Where two shapes meet the colours blend: EDGE.
  const decode = (r, g, b) => {
    for (const k of [r, r - 1, r + 1]) {
      if (k < 1 || k > nodes.length) continue;
      const [, cg, cb] = codeOf(k);
      if (Math.abs(g - cg) <= 2 && Math.abs(b - cb) <= 2) return k;
    }
    return EDGE;
  };
  const ids = new Int16Array(HIT_W * HIT_H);   // SEA, EDGE or the shape's k
  for (let i = 0, p = 0; i < ids.length; i++, p += 4) {
    const a = px[p + 3];
    if (a < 128) continue;   // SEA
    const k = decode(px[p], px[p + 1], px[p + 2]);
    ids[i] = k;
  }
  const at = (x, y) => {
    const cx = Math.floor(x * HIT_SCALE), cy = Math.floor(y * HIT_SCALE);
    return cx < 0 || cy < 0 || cx >= HIT_W || cy >= HIT_H ? SEA : ids[cy * HIT_W + cx];
  };
  return { index, at };
}

let hit = null;   // the buffer of the map being labelled (see fitLabels)
// A shape outside the buffer (Australia, in its own inset box) is asked the slow way.
const point = new DOMPoint();
const isIn = (shape, x, y) => {
  const k = hit.index.get(shape);
  if (k) return hit.at(x, y) === k;
  point.x = x;
  point.y = y;
  return shape.isPointInFill(point);
};
const isSea = (x, y) => hit.at(x, y) === SEA;

// Corners and centre first: most spots that don't fit fail on one of those.
const quick = (x, y, w, h) => [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]];

/** Does test(x, y) hold for points all over the box? */
function allOver(test, x, y, w, h) {
  for (const [px, py] of quick(x, y, w, h)) if (!test(px, py)) return false;
  const nx = Math.max(2, Math.ceil(w / 1.5)), ny = Math.max(2, Math.ceil(h / 1.5));
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) if (!test(x + (w * i) / nx, y + (h * j) / ny)) return false;
  }
  return true;
}

const boxInside = (shape, x, y, w, h) => allOver((px, py) => isIn(shape, px, py) && !onDot(px, py), x, y, w, h);

function boxInSea(x, y, w, h) {
  if (x < 4 || y < 4 || x + w > MAP_WIDTH - 4 || y + h > MAP_HEIGHT - 4) return false;
  return allOver((px, py) => isSea(px, py) && !onDot(px, py), x, y, w, h);
}

/** Best centre for a w×h box: where fits() holds with the most room, nearest the anchor. */
function findSpot(fits, area, ax, ay, w, h, pads = [2.5, 1.5, 0.5]) {
  const step = Math.max(1, Math.min(area.width, area.height) / 30);
  // candidate centres, nearest the anchor first, so the first one that fits is the answer
  const candidates = [[ax, ay]];
  for (let cx = area.x; cx <= area.x + area.width; cx += step) {
    for (let cy = area.y; cy <= area.y + area.height; cy += step) candidates.push([cx, cy]);
  }
  candidates.sort((a, b) => ((a[0] - ax) ** 2 + (a[1] - ay) ** 2) - ((b[0] - ax) ** 2 + (b[1] - ay) ** 2));
  for (const pad of pads) {
    const found = candidates.find(([cx, cy]) => fits(cx - w / 2 - pad, cy - h / 2 - pad, w + 2 * pad, h + 2 * pad));
    if (found) return found;
  }
  return null;
}

function placeLabel(text, shape, minSize) {
  const ax = +text.dataset.ax, ay = +text.dataset.ay, largest = +text.dataset.size;
  const measure = size => {
    text.setAttribute('font-size', size);
    return [text.getBBox().width, size * CAP_HEIGHT];
  };
  const area = shape.getBBox();
  const inside = (x, y, bw, bh) => boxInside(shape, x, y, bw, bh);
  // In open water right next to the country (Cyprus): close enough to read as its code.
  const inSea = (w, h) => {
    const gap = h * 1.5;
    const around = { x: area.x - w - gap, y: area.y - h - gap, width: area.width + 2 * (w + gap), height: area.height + 2 * (h + gap) };
    // ...and touching its own coast: some point just around the box is in the country
    const touches = (x, y, bw, bh) => {
      const m = 4;
      for (let i = 0; i <= 8; i++) {
        for (const [px, py] of [[x - m + (bw + 2 * m) * i / 8, y - m], [x - m + (bw + 2 * m) * i / 8, y + bh + m],
          [x - m, y - m + (bh + 2 * m) * i / 8], [x + bw + m, y - m + (bh + 2 * m) * i / 8]]) {
          if (isIn(shape, px, py)) return true;
        }
      }
      return false;
    };
    return findSpot((x, y, bw, bh) => touches(x, y, bw, bh) && boxInSea(x, y, bw, bh), around, ax, ay, w, h, [3, 2]);
  };
  const at = (spot, size, h, sea = false) => ({ x: spot[0], y: spot[1] + h / 2, size, sea });

  // 1. inside at full size; 2. beside it in the sea at full size; 3. inside, smaller
  let [w, h] = measure(largest);
  let spot = findSpot(inside, area, ax, ay, w, h);
  if (spot) return at(spot, largest, h);
  spot = inSea(w, h);
  if (spot) return at(spot, largest, h, true);
  for (let size = largest - 0.5; size >= minSize; size -= 0.5) {
    [w, h] = measure(size);
    spot = findSpot(inside, area, ax, ay, w, h);
    if (spot) return at(spot, size, h);
  }
  return at([ax, ay], minSize, minSize * CAP_HEIGHT);
}

function fitLabels(labels, svg, root, minSize) {
  const shapes = new Map();
  svg.selectAll('path.country[data-c]').each(function () { shapes.set(this.dataset.c, this); });
  // all land on the map (the countries and the rest of Europe), drawn once per map
  const node = svg.node();
  node.hitBuffer ??= buildHitBuffer(root.selectAll('path').nodes());
  hit = node.hitBuffer;
  dots = root.selectAll('circle.micro').nodes().map(c => [+c.getAttribute('cx'), +c.getAttribute('cy')]);
  labels.each(function (id) {
    const shape = shapes.get(id);
    if (!shape || !this.textContent) return;   // e.g. the Yugoslavia box: the code is centred on it
    const key = `${id}|${this.textContent}|${this.dataset.size}|${minSize}`;
    if (!placements.has(key)) placements.set(key, placeLabel(this, shape, minSize));
    const { x, y, size, sea } = placements.get(key);
    this.classList.toggle('in-sea', sea);   // on the water, so always dark (see europe-map.css)
    this.setAttribute('x', x);
    this.setAttribute('y', y);
    this.setAttribute('font-size', size);
  });
}

/**
 * @param svg      d3 selection of an empty <svg>
 * @param topology data/europe.topo.json
 * @param handlers {enter, move, leave, click}, each called with (event, countryId)
 */
export function createEuropeMap(svg, topology, handlers = {}) {
  const features = topojson.feature(topology, topology.objects.c).features;
  const projection = d3.geoConicConformal().parallels([35, 65]).rotate([-14, 0])
    .fitExtent([[8, 8], [MAP_WIDTH - 8, MAP_HEIGHT - 8]],
      { type: 'MultiPoint', coordinates: [[-25, 64.5], [30, 71.5], [50.5, 40.5], [-12, 36], [36, 30.5], [-10, 29.5], [46, 67]] });
  const path = d3.geoPath(projection);

  const idOf = f => f.properties.c;
  const participants = features.filter(f => idOf(f) && idOf(f) !== 'au');
  const others = features.filter(f => !idOf(f));
  // Australia without Macquarie Island, which lies far to the south and would shrink the inset.
  const australiaFull = features.find(f => idOf(f) === 'au');
  const australia = { ...australiaFull, geometry: { type: 'MultiPolygon',
    coordinates: australiaFull.geometry.coordinates.filter(poly => d3.min(poly[0], p => p[1]) > -50) } };

  /** Where lines and labels attach, per country id. */
  const position = {};
  const labelSize = {};

  function anchor(feature) {
    if (LABEL_AT[idOf(feature)]) return projection(LABEL_AT[idOf(feature)]);
    let geometry = feature.geometry;
    if (geometry.type === 'MultiPolygon') {   // use the mainland, not the islands
      const largest = d3.greatest(geometry.coordinates, rings => d3.geoArea({ type: 'Polygon', coordinates: rings }));
      geometry = { type: 'Polygon', coordinates: largest };
    }
    return path.centroid(geometry);
  }

  // The outline of a hovered or picked-out country is a copy of its shape drawn above all
  // countries. A stroke on the shape itself gets half covered by whichever neighbour is drawn later.
  let hovered = null, pickedOut = null, selected = null;
  function drawOutlines() {
    const ids = new Set(pickedOut ?? []);
    if (hovered) ids.add(hovered);
    if (selected) ids.add(selected);
    outlines.selectAll('*').remove();
    let selectedOutline;
    countries.filter(id => ids.has(id)).each(function (id) {
      const copy = this.cloneNode(false);
      copy.removeAttribute('data-c');
      copy.setAttribute('class', 'country-outline');
      if (id === selected) {
        copy.classList.add('is-selected');
        selectedOutline = copy;
      } else {
        outlines.node().append(copy);
      }
    });
    if (selectedOutline) outlines.node().append(selectedOutline);
  }

  // Grey countries have no hover, unless they can still be clicked (see markAbsent).
  const inactive = e => e.currentTarget.classList.contains('is-absent') && !e.currentTarget.classList.contains('is-clickable');
  const listen = selection => selection
    .on('mouseenter', (e, id) => {
      if (inactive(e)) return;
      hovered = id;
      drawOutlines();
      handlers.enter?.(e, id);
    })
    .on('mousemove', (e, id) => {
      if (!inactive(e)) handlers.move?.(e, id);
    })
    .on('mouseleave', (e, id) => {
      if (inactive(e)) return;
      hovered = null;
      drawOutlines();
      handlers.leave?.(e, id);
    })
    .on('click', (e, id) => handlers.click?.(e, id));

  svg.attr('viewBox', `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`);
  const defs = svg.append('defs');
  defs.append('clipPath').attr('id', 'map-clip').append('rect').attr('width', MAP_WIDTH).attr('height', MAP_HEIGHT);
  const hatch = defs.append('pattern').attr('id', 'hatch').attr('width', 6).attr('height', 6)
    .attr('patternUnits', 'userSpaceOnUse').attr('patternTransform', 'rotate(45)');
  hatch.append('rect').attr('width', 6).attr('height', 6).attr('fill', 'var(--surface)');
  hatch.append('line').attr('y2', 6).attr('stroke', 'var(--line-strong)').attr('stroke-width', 2);

  const root = svg.append('g').attr('clip-path', 'url(#map-clip)');
  root.append('rect').attr('width', MAP_WIDTH).attr('height', MAP_HEIGHT).attr('fill', 'var(--sea)');
  root.append('g').attr('class', 'map-context').selectAll('path').data(others).join('path').attr('d', path);

  // Shapes are bound to the country id, so every handler gets the id whatever the element is.
  const shapes = root.append('g').selectAll('path').data(participants.map(idOf)).join('path')
    .attr('class', 'country').attr('data-c', id => id)
    .attr('d', (id, i) => path(participants[i]))
    .call(listen);

  participants.forEach(f => {
    position[idOf(f)] = anchor(f);
    const area = path.area(f);
    if (!MICRO_STATES[idOf(f)]) labelSize[idOf(f)] = area < BIG_ENOUGH ? 9 : 11;
  });

  root.append('g').selectAll('circle').data(Object.keys(MICRO_STATES)).join('circle')
    .attr('class', 'country micro').attr('data-c', id => id)
    .attr('cx', id => (position[id] = projection(MICRO_STATES[id]))[0]).attr('cy', id => position[id][1]).attr('r', MICRO_R)
    .call(listen);

  // Boxes in the Atlantic: Yugoslavia, which no longer exists, and Australia. (Serbia &
  // Montenegro has no box: in two finals it almost never has enough data to show.)
  const boxX = 18, boxY = 190;
  const boxes = svg.append('g');
  boxes.append('text').attr('class', 'map-note').attr('x', boxX).attr('y', boxY - 8).text('historical');
  // Positioned with x/y on the rect itself, not a transform on a parent group: the hover
  // outline is a copy of the element alone and would otherwise land in the top-left corner.
  boxes.append('rect').datum('yu')
    .attr('class', 'country boxed').attr('data-c', 'yu')
    .attr('x', boxX).attr('y', boxY).attr('width', 58).attr('height', 50).attr('rx', 5)
    .call(listen);
  position.yu = [boxX + 29, boxY + 25];

  const auX = boxX, auY = boxY + 178, auW = 150, auH = 128;   // in the sea between Ireland and Spain
  boxes.append('text').attr('class', 'map-note').attr('x', auX).attr('y', auY - 8).text('Australia, since 2015');
  boxes.append('rect').attr('class', 'map-frame').attr('x', auX).attr('y', auY).attr('width', auW).attr('height', auH).attr('rx', 5);
  const auPath = d3.geoPath(d3.geoMercator().fitExtent([[auX + 8, auY + 8], [auX + auW - 8, auY + auH - 8]], australia));
  boxes.append('path').datum('au').attr('class', 'country').attr('data-c', 'au').attr('d', auPath(australia)).call(listen);
  position.au = auPath.centroid(australia);

  // Labels: two-letter codes, on top of everything and never in the way of the pointer.
  const labelled = [...Object.keys(labelSize), 'yu', 'au'];
  const labels = svg.append('g').attr('class', 'map-labels').selectAll('text').data(labelled).join('text')
    .attr('data-label', id => id).attr('text-anchor', 'middle')
    .attr('font-size', id => labelSize[id] ?? 10.5)
    .attr('x', id => position[id][0]).attr('y', id => position[id][1] + 4)
    .each(function (id) {   // where the label would like to be, and its largest size
      this.dataset.ax = position[id][0];
      this.dataset.ay = position[id][1];
      this.dataset.size = labelSize[id] ?? 10.5;
    })
    .text(id => id.toUpperCase());

  const countries = svg.selectAll('[data-c]');
  fitLabels(labels, svg, root, MIN_LABEL_SIZE);
  const outlines = svg.append('g').attr('class', 'map-outlines');
  const overlay = svg.append('g').attr('class', 'map-overlay');

  return {
    position,
    /** Layer above the countries, for bond lines. */
    overlay,
    /**
     * Repaint. fill(id) returns a colour or null for "no data" (hatched);
     * ink(id) returns the label colour.
     */
    paint({ fill, ink }) {
      countries.attr('fill', id => fill(id) ?? 'url(#hatch)');
      labels.attr('fill', id => ink(id));
    },
    /** Replace the two-letter codes with other text, e.g. a group letter. text(id) may return ''. */
    relabel(text, fontSize) {
      labels.text(id => text(id));
      if (fontSize) labels.attr('font-size', fontSize).each(function () { this.dataset.size = fontSize; });
      fitLabels(labels, svg, root, fontSize ? Math.round(fontSize / 2) : MIN_LABEL_SIZE);
    },
    /** Outline a set of countries, or pass null to clear. */
    outline(ids) {
      pickedOut = ids;
      drawOutlines();
    },
    /** Dim every country outside the set, or pass null to clear. */
    spotlight(ids) {
      countries.classed('is-dim', id => !!ids && !ids.has(id));
    },
    /**
     * Grey out countries without data to show. isClickable(id) marks the grey ones that can
     * still be hovered and clicked (they have votes, just too few for an average).
     */
    // Grey like the countries outside Eurovision, keeping their code (in grey).
    markAbsent(isAbsent, isClickable) {
      const absent = id => !!isAbsent?.(id);
      const clickable = id => absent(id) && !!isClickable?.(id);
      countries.classed('is-absent', absent).classed('is-clickable', clickable);
      labels.classed('is-absent', absent);
      if (hovered && absent(hovered) && !clickable(hovered)) { hovered = null; drawOutlines(); }
    },
    /** Countries without data: no hover or click, but they keep their fill (e.g. hatched). */
    markInert(isInert) {
      countries.classed('is-inert', id => !!isInert?.(id));
    },
    markSelected(id) {
      selected = id;
      countries.classed('is-selected', id => id === selected);
      drawOutlines();
    },
  };
}
