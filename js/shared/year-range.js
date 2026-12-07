// Two-handle year slider built from two overlapping <input type="range">.
//
//   <div class="range" id="years" role="group" aria-labelledby="..."></div>
//
// `years` is the list of selectable years. Passing a list instead of min/max lets a page
// skip years (the jury page has no 2020). The handles can't cross, and `minSteps` keeps
// them a number of steps apart. Dragging the bar between the handles moves both together,
// so the length of the range stays the same.

export function createYearRange(root, { years, from, to, minSteps = 0, onChange }) {
  root.innerHTML = `
    <div class="track"></div><div class="fill"></div><div class="span" title="Drag to move the whole range"></div>
    <input type="range" min="0" max="${years.length - 1}" step="1" aria-label="From year">
    <input type="range" min="0" max="${years.length - 1}" step="1" aria-label="To year">`;
  const fill = root.querySelector('.fill');
  const span = root.querySelector('.span');
  const [lo, hi] = root.querySelectorAll('input');
  const last = years.length - 1;
  let a = years.indexOf(from);
  let b = years.indexOf(to);

  function paint() {
    lo.value = a;
    hi.value = b;
    fill.style.left = `calc(9px + ${a / last} * (100% - 18px))`;
    fill.style.width = `calc(${(b - a) / last} * (100% - 18px))`;
    span.style.left = fill.style.left;
    span.style.width = fill.style.width;
    lo.style.zIndex = a > last * 0.8 ? 3 : 1;   // keep the left handle grabbable when both sit at the far right
  }

  function moved(which) {
    a = +lo.value;
    b = +hi.value;
    if (b - a < minSteps) {
      if (which === lo) { a = Math.min(a, last - minSteps); b = a + minSteps; }
      else { b = Math.max(b, minSteps); a = b - minSteps; }
    }
    paint();
    onChange(years[a], years[b]);
  }

  lo.addEventListener('input', () => moved(lo));
  hi.addEventListener('input', () => moved(hi));

  // Drag the middle: both handles follow, a step at a time.
  let drag = null;
  span.addEventListener('pointerdown', e => {
    if (a === 0 && b === last) return;   // the whole range: nowhere to move
    drag = { x: e.clientX, a, length: b - a, stepPx: (root.getBoundingClientRect().width - 18) / last };
    span.setPointerCapture(e.pointerId);
    span.classList.add('dragging');
    e.preventDefault();
  });
  span.addEventListener('pointermove', e => {
    if (!drag) return;
    const start = Math.min(Math.max(drag.a + Math.round((e.clientX - drag.x) / drag.stepPx), 0), last - drag.length);
    if (start === a) return;
    a = start;
    b = start + drag.length;
    paint();
    onChange(years[a], years[b]);
  });
  const stop = () => { drag = null; span.classList.remove('dragging'); };
  span.addEventListener('pointerup', stop);
  span.addEventListener('pointercancel', stop);
  paint();

  return {
    /** Move the handles from code. Does not call onChange. */
    set(fromYear, toYear) { a = years.indexOf(fromYear); b = years.indexOf(toYear); paint(); },
  };
}
