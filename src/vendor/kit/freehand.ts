// vendored from code-kit@0.145.0, src/ts/pure/freehand.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** freehand — the outline of a pressure-sensitive stroke: `getStroke(points, options)` returns the polygon that surrounds the input points.
 *
 *  **Copy of perfect-freehand 1.2.3** (https://github.com/steveruizok/perfect-freehand), MIT licence, Copyright (c) 2021 Stephen Ruiz Ltd. The licence
 *  text is below and in the README ("Third-party code"). The kit stays free of npm dependencies, so the small package is copied here (admission by the
 *  exception "small, pure, clearly fitting" of `docs/internal/decisions.md`; decided by Johannes 2026-11-30, DrawPad design, Weiche 4).
 *
 *  **What was kept, what was changed.** The algorithm (`getStrokePoints`, `getStrokeOutlinePoints`, `getStroke`, the constants, the pressure simulation and
 *  the vector helpers they use) is the TypeScript source of the package (recovered from `sourcesContent` of its `dist/esm/index.mjs.map`), in ONE file,
 *  with these deviations and no others:
 *  - the vector helpers nobody calls (`med`, `len2`, the unused `*Into` variants) are left out, the used ones are file-private;
 *  - array reads of `number[]` go through `at()` so the file passes `--noUncheckedIndexedAccess` (the value is the same, `undefined` stays `undefined`, so
 *    malformed input behaves as in the original);
 *  - `getStrokePoints` takes `readonly (number[] | StrokeInputPoint)[]` instead of the two generics `<T, K>`; the types `Vec2`, `StrokePoint` and `StrokeOptions`
 *    come from the package's `types.d.ts` and are exported from here;
 *  - there is no `default` export.
 *  `tests/freehand.test.ts` compares the output with `tests/fixtures/freehand-1.2.3.json`, produced by the real package for fixed inputs, to the last digit
 *  (`toEqual` on the numbers, no tolerance); a change of the algorithm turns it red. To re-vendor from a newer package: regenerate the fixture first, then
 *  diff the sources.
 *
 *  **Contract.** Pure, no I/O. Points are `[x, y, pressure?]` or `{ x, y, pressure? }`; pressure 0..1 (without it 0.5, the first point 0.25; with
 *  `simulatePressure` (default) the real pressure is ignored in favour of one derived from speed, so a pen with real pressure passes
 *  `simulatePressure: false`). A negative pressure counts as missing. `size <= 0` or no point: empty outline. Use `stroke.ts` (`strokeOutlinePath`) in this
 *  repo for the normalised pressure and the SVG path; this module knows neither. Not thread-safe by design: three module-level scratch vectors are reused
 *  inside one call (the result never holds them).
 *
 *  MIT License
 *
 *  Copyright (c) 2021 Stephen Ruiz Ltd
 *
 *  Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to
 *  deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
 *  sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 *  The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
 *
 *  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
 *  IN THE SOFTWARE. */

/** A 2D vector as a fixed-length tuple `[x, y]`. */
export type Vec2 = [number, number];

/** The options of `getStroke` and `getStrokePoints`. */
export interface StrokeOptions {
  /** The base size (diameter) of the stroke. Default 16. */
  size?: number;
  /** The effect of pressure on the stroke's size. Default 0.5. */
  thinning?: number;
  /** How much to soften the stroke's edges. Default 0.5. */
  smoothing?: number;
  /** How much to streamline the stroke (0 = none, 1 = maximal). Default 0.5. */
  streamline?: number;
  /** An easing function to apply to each point's pressure. */
  easing?: (pressure: number) => number;
  /** Whether to simulate pressure based on velocity. Default true. */
  simulatePressure?: boolean;
  /** Cap, taper and easing for the start of the line. */
  start?: { cap?: boolean; taper?: number | boolean; easing?: (distance: number) => number };
  /** Cap, taper and easing for the end of the line. */
  end?: { cap?: boolean; taper?: number | boolean; easing?: (distance: number) => number };
  /** Whether to handle the points as a completed stroke. */
  last?: boolean;
}

/** The points `getStrokePoints` returns, and the input of `getStrokeOutlinePoints`. */
export interface StrokePoint {
  point: Vec2;
  pressure: number;
  distance: number;
  vector: Vec2;
  runningLength: number;
}

/** An input point in object form (pressure optional). */
export interface StrokeInputPoint {
  x: number;
  y: number;
  pressure?: number;
}

/** Read `a[i]` as the type the array promises (the original source does; `--noUncheckedIndexedAccess` would add `undefined`). */
function at<A>(a: readonly A[], i: number): A {
  return a.at(i) as A;
}

// ── constants ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const { PI } = Math;
/** Rate of change for simulated pressure. */
const RATE_OF_PRESSURE_CHANGE = 0.275;
/** PI with a tiny offset to fix browser rendering artifacts. */
const FIXED_PI = PI + 0.0001;
const START_CAP_SEGMENTS = 13;
const END_CAP_SEGMENTS = 29;
const CORNER_CAP_SEGMENTS = 13;
/** Pixels to skip at the end of a stroke to reduce noise. */
const END_NOISE_THRESHOLD = 3;
const MIN_STREAMLINE_T = 0.15;
const STREAMLINE_T_RANGE = 0.85;
/** Minimum stroke radius to prevent invisible strokes. */
const MIN_RADIUS = 0.01;
/** Default pressure for the first point of a stroke (lower, since drawn lines almost always start slow). */
const DEFAULT_FIRST_PRESSURE = 0.25;
/** Default pressure for the following points when none is given. */
const DEFAULT_PRESSURE = 0.5;
/** Unit offset: placeholder for the initial vector, and the second point of a one-point stroke. */
const UNIT_OFFSET: Vec2 = [1, 1];

// ── vector helpers (only those the algorithm calls) ───────────────────────────────────────────────────────────────────────────────────────────

const neg = (A: Vec2): Vec2 => [-A[0], -A[1]];
const add = (A: Vec2, B: Vec2): Vec2 => [A[0] + B[0], A[1] + B[1]];
function addInto(out: Vec2, A: Vec2, B: Vec2): Vec2 {
  out[0] = A[0] + B[0];
  out[1] = A[1] + B[1];
  return out;
}
const sub = (A: Vec2, B: Vec2): Vec2 => [A[0] - B[0], A[1] - B[1]];
function subInto(out: Vec2, A: Vec2, B: Vec2): Vec2 {
  out[0] = A[0] - B[0];
  out[1] = A[1] - B[1];
  return out;
}
const mul = (A: Vec2, n: number): Vec2 => [A[0] * n, A[1] * n];
function mulInto(out: Vec2, A: Vec2, n: number): Vec2 {
  out[0] = A[0] * n;
  out[1] = A[1] * n;
  return out;
}
const div = (A: Vec2, n: number): Vec2 => [A[0] / n, A[1] / n];
const per = (A: Vec2): Vec2 => [A[1], -A[0]];
function perInto(out: Vec2, A: Vec2): Vec2 {
  const temp = A[0];
  out[0] = A[1];
  out[1] = -temp;
  return out;
}
const dpr = (A: Vec2, B: Vec2): number => A[0] * B[0] + A[1] * B[1];
const isEqual = (A: Vec2, B: Vec2): boolean => A[0] === B[0] && A[1] === B[1];
const len = (A: Vec2): number => Math.hypot(A[0], A[1]);
function dist2(A: Vec2, B: Vec2): number {
  const dx = A[0] - B[0];
  const dy = A[1] - B[1];
  return dx * dx + dy * dy;
}
const uni = (A: Vec2): Vec2 => div(A, len(A));
const dist = (A: Vec2, B: Vec2): number => Math.hypot(A[1] - B[1], A[0] - B[0]);
function rotAround(A: Vec2, C: Vec2, r: number): Vec2 {
  const s = Math.sin(r);
  const c = Math.cos(r);
  const px = A[0] - C[0];
  const py = A[1] - C[1];
  const nx = px * c - py * s;
  const ny = px * s + py * c;
  return [nx + C[0], ny + C[1]];
}
function rotAroundInto(out: Vec2, A: Vec2, C: Vec2, r: number): Vec2 {
  const s = Math.sin(r);
  const c = Math.cos(r);
  const px = A[0] - C[0];
  const py = A[1] - C[1];
  const nx = px * c - py * s;
  const ny = px * s + py * c;
  out[0] = nx + C[0];
  out[1] = ny + C[1];
  return out;
}
const lrp = (A: Vec2, B: Vec2, t: number): Vec2 => add(A, mul(sub(B, A), t));
function lrpInto(out: Vec2, A: Vec2, B: Vec2, t: number): Vec2 {
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  out[0] = A[0] + dx * t;
  out[1] = A[1] + dy * t;
  return out;
}
const prj = (A: Vec2, B: Vec2, c: number): Vec2 => add(A, mul(B, c));

// ── pressure ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Compute a radius based on the pressure. */
function getStrokeRadius(size: number, thinning: number, pressure: number, easing: (t: number) => number = (t) => t): number {
  return size * easing(0.5 - thinning * (0.5 - pressure));
}

/** Simulate pressure from the distance between points and the stroke size (a natural-looking effect of drawing velocity); returns 0..1. */
function simulatePressure(prevPressure: number, distance: number, size: number): number {
  // Speed of change - how fast should the pressure be changing?
  const sp = Math.min(1, distance / size);
  // Rate of change - how much of a change is there?
  const rp = Math.min(1, 1 - sp);
  // Accelerate the pressure
  return Math.min(1, prevPressure + (rp - prevPressure) * (sp * RATE_OF_PRESSURE_CHANGE));
}

// ── getStrokePoints ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

// Scratch buffer for allocation-free vector calculation in the hot loop.
const _vectorDiff: Vec2 = [0, 0];

/** A pressure is valid when it is defined and not negative (`undefined`, `NaN` and negative values are not). */
function isValidPressure(pressure: number | undefined): pressure is number {
  return pressure != null && pressure >= 0;
}

/** Get the points of a stroke as objects with an adjusted point, pressure, vector, distance and running length. Pressure is optional in both input forms. */
export function getStrokePoints(points: readonly (number[] | StrokeInputPoint)[], options: StrokeOptions = {}): StrokePoint[] {
  const { streamline = 0.5, size = 16, last: isComplete = false } = options;

  // If we don't have any points, return an empty array.
  if (points.length === 0) return [];

  // Find the interpolation level between points.
  const t = MIN_STREAMLINE_T + (1 - streamline) * STREAMLINE_T_RANGE;

  // Whatever the input is, make sure that the points are in number[][].
  let pts: number[][] = Array.isArray(points[0])
    ? (points as number[][])
    : (points as StrokeInputPoint[]).map(({ x, y, pressure = DEFAULT_PRESSURE }) => [x, y, pressure]);

  // Add extra points between the two, to help avoid "dash" lines for strokes with tapered start and ends. Don't mutate the input array!
  if (pts.length === 2) {
    const last = at(pts, 1);
    pts = pts.slice(0, -1);
    for (let i = 1; i < 5; i++) {
      pts.push(lrp(at(pts, 0) as Vec2, last as Vec2, i / 4));
    }
  }

  // If there's only one point, add another point at a 1pt offset. Don't mutate the input array!
  if (pts.length === 1) {
    pts = [...pts, [...add(at(pts, 0) as Vec2, UNIT_OFFSET), ...at(pts, 0).slice(2)]];
  }

  // The strokePoints array holds the points of the stroke. It starts with the first point, which needs no adjustment.
  const first = at(pts, 0);
  const strokePoints: StrokePoint[] = [
    {
      point: [at(first, 0), at(first, 1)],
      pressure: isValidPressure(first[2]) ? first[2] : DEFAULT_FIRST_PRESSURE,
      vector: [...UNIT_OFFSET],
      distance: 0,
      runningLength: 0,
    },
  ];

  // A flag to see whether we've already reached our minimum length.
  let hasReachedMinimumLength = false;

  // The runningLength keeps track of the total distance.
  let runningLength = 0;

  // The latest point, to calculate the distance and vector of the next one.
  let prev = at(strokePoints, 0);

  const max = pts.length - 1;

  // Iterate through all of the points, creating StrokePoints.
  for (let i = 1; i < pts.length; i++) {
    const cur = at(pts, i);
    const point: Vec2 =
      isComplete && i === max
        ? // At the last point, and `options.last` is true: add the actual input point.
          [at(cur, 0), at(cur, 1)]
        : // Otherwise, using the t calculated from the streamline option, interpolate a new point between the previous point and the current one.
          lrp(prev.point, cur as Vec2, t);

    // If the new point is the same as the previous point, skip ahead.
    if (isEqual(prev.point, point)) continue;

    // How far is the new point from the previous point?
    const distance = dist(point, prev.point);

    // Add this distance to the total "running length" of the line.
    runningLength += distance;

    // At the start of the line, wait until the new point is a certain distance away from the original point, to avoid noise.
    if (i < max && !hasReachedMinimumLength) {
      if (runningLength < size) continue;
      hasReachedMinimumLength = true;
      // TODO (upstream): Backfill the missing points so that tapering works correctly.
    }
    // Create a new strokepoint (it will be the new "previous" one). Use the scratch buffer for the vector difference to reduce allocations.
    subInto(_vectorDiff, prev.point, point);
    prev = {
      // The adjusted point
      point,
      // The input pressure (or default if not specified)
      pressure: isValidPressure(cur[2]) ? cur[2] : DEFAULT_PRESSURE,
      // The vector from the current point to the previous point
      vector: uni(_vectorDiff),
      // The distance between the current point and the previous point
      distance,
      // The total distance so far
      runningLength,
    };

    // Push it to the strokePoints array.
    strokePoints.push(prev);
  }

  // Set the vector of the first point to be the same as the second point.
  at(strokePoints, 0).vector = strokePoints[1]?.vector || [0, 0];

  return strokePoints;
}

// ── getStrokeOutlinePoints ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

// Scratch buffers for allocation-free hot loop calculations.
const _offset: Vec2 = [0, 0];
const _tl: Vec2 = [0, 0];
const _tr: Vec2 = [0, 0];

/** Draw a dot (circle) for very short strokes. */
function drawDot(center: Vec2, radius: number): Vec2[] {
  const offsetPoint = add(center, [1, 1]);
  const start = prj(center, uni(per(sub(center, offsetPoint))), -radius);
  const dotPts: Vec2[] = [];
  const step = 1 / START_CAP_SEGMENTS;
  for (let t = step; t <= 1; t += step) {
    dotPts.push(rotAround(start, center, FIXED_PI * 2 * t));
  }
  return dotPts;
}

/** Draw a rounded start cap by rotating points from right to left around the start point. */
function drawRoundStartCap(center: Vec2, rightPoint: Vec2, segments: number): Vec2[] {
  const cap: Vec2[] = [];
  const step = 1 / segments;
  for (let t = step; t <= 1; t += step) {
    cap.push(rotAround(rightPoint, center, FIXED_PI * t));
  }
  return cap;
}

/** Draw a flat start cap with squared-off edges. */
function drawFlatStartCap(center: Vec2, leftPoint: Vec2, rightPoint: Vec2): Vec2[] {
  const cornersVector = sub(leftPoint, rightPoint);
  const offsetA = mul(cornersVector, 0.5);
  const offsetB = mul(cornersVector, 0.51);
  return [sub(center, offsetA), sub(center, offsetB), add(center, offsetB), add(center, offsetA)];
}

/** Draw a rounded end cap (1.5 turns to handle sharp end turns correctly). */
function drawRoundEndCap(center: Vec2, direction: Vec2, radius: number, segments: number): Vec2[] {
  const cap: Vec2[] = [];
  const start = prj(center, direction, radius);
  const step = 1 / segments;
  for (let t = step; t < 1; t += step) {
    cap.push(rotAround(start, center, FIXED_PI * 3 * t));
  }
  return cap;
}

/** Draw a flat end cap with squared-off edges. */
function drawFlatEndCap(center: Vec2, direction: Vec2, radius: number): Vec2[] {
  return [
    add(center, mul(direction, radius)),
    add(center, mul(direction, radius * 0.99)),
    sub(center, mul(direction, radius * 0.99)),
    sub(center, mul(direction, radius)),
  ];
}

/** The taper distance of a taper option: `false`/`undefined` none (0), `true` the full length (max of size and total length), a number exactly that. */
function computeTaperDistance(taper: boolean | number | undefined, size: number, totalLength: number): number {
  if (taper === false || taper === undefined) return 0;
  if (taper === true) return Math.max(size, totalLength);
  return taper;
}

/** The initial pressure: the average of the first few points, which prevents "fat starts" since drawn lines almost always start slow. */
function computeInitialPressure(points: StrokePoint[], shouldSimulatePressure: boolean, size: number): number {
  return points.slice(0, 10).reduce((acc, curr) => {
    let pressure = curr.pressure;
    if (shouldSimulatePressure) {
      pressure = simulatePressure(acc, curr.distance, size);
    }
    return (acc + pressure) / 2;
  }, at(points, 0).pressure);
}

/** Get the points (`[x, y]`) of the outline of a stroke from the `StrokePoint`s `getStrokePoints` returns. */
export function getStrokeOutlinePoints(points: StrokePoint[], options: Partial<StrokeOptions> = {}): Vec2[] {
  const {
    size = 16,
    smoothing = 0.5,
    thinning = 0.5,
    simulatePressure: shouldSimulatePressure = true,
    easing = (t: number) => t,
    start = {},
    end = {},
    last: isComplete = false,
  } = options;

  const { cap: capStart = true, easing: taperStartEase = (t: number) => t * (2 - t) } = start;

  const { cap: capEnd = true, easing: taperEndEase = (t: number) => --t * t * t + 1 } = end;

  // We can't do anything with an empty array or a stroke with negative size.
  if (points.length === 0 || size <= 0) {
    return [];
  }

  const firstStrokePoint = at(points, 0);
  const lastStrokePoint = at(points, points.length - 1);

  // The total length of the line
  const totalLength = lastStrokePoint.runningLength;

  const taperStart = computeTaperDistance(start.taper, size, totalLength);
  const taperEnd = computeTaperDistance(end.taper, size, totalLength);

  // The minimum allowed distance between points (squared)
  const minDistance = Math.pow(size * smoothing, 2);

  // Our collected left and right points
  const leftPts: Vec2[] = [];
  const rightPts: Vec2[] = [];

  // Previous pressure (averaged from first few points to prevent fat starts)
  let prevPressure = computeInitialPressure(points, shouldSimulatePressure, size);

  // The current radius
  let radius = getStrokeRadius(size, thinning, lastStrokePoint.pressure, easing);

  // The radius of the first saved point
  let firstRadius: number | undefined = undefined;

  // Previous vector
  let prevVector = firstStrokePoint.vector;

  // Previous left and right points
  let prevLeftPoint = firstStrokePoint.point;
  let prevRightPoint = prevLeftPoint;

  // Temporary left and right points
  let tempLeftPoint: Vec2 = prevLeftPoint;
  let tempRightPoint: Vec2 = prevRightPoint;

  // Whether the previous point is a sharp corner, so that we don't detect the same corner twice
  let isPrevPointSharpCorner = false;

  /* Find the outline's left and right points: iterate through the points and fill rightPts and leftPts. */

  for (let i = 0; i < points.length; i++) {
    const current = at(points, i);
    let { pressure } = current;
    const { point, vector, distance, runningLength } = current;
    const isLastPoint = i === points.length - 1;

    // Removes noise from the end of the line
    if (!isLastPoint && totalLength - runningLength < END_NOISE_THRESHOLD) {
      continue;
    }

    /* Calculate the radius. If not thinning, the radius is half the size; otherwise based on the current (real or simulated) pressure. */

    if (thinning) {
      if (shouldSimulatePressure) {
        // Simulating pressure: from the distance to the previous point and the size of the stroke. Otherwise use the input pressure.
        pressure = simulatePressure(prevPressure, distance, size);
      }

      radius = getStrokeRadius(size, thinning, pressure, easing);
    } else {
      radius = size / 2;
    }

    if (firstRadius === undefined) {
      firstRadius = radius;
    }

    /* Apply tapering: within the taper distance at either end, the smaller of the two taper strengths is applied to the radius. */

    const taperStartStrength = runningLength < taperStart ? taperStartEase(runningLength / taperStart) : 1;

    const taperEndStrength = totalLength - runningLength < taperEnd ? taperEndEase((totalLength - runningLength) / taperEnd) : 1;

    radius = Math.max(MIN_RADIUS, radius * Math.min(taperStartStrength, taperEndStrength));

    /* Handle sharp corners: the dot product of the current and the next vector; at more than a right angle, draw a cap at the current point. */

    const nextVector = (!isLastPoint ? at(points, i + 1) : current).vector;
    const nextDpr = !isLastPoint ? dpr(vector, nextVector) : 1.0;
    const prevDpr = dpr(vector, prevVector);

    const isPointSharpCorner = prevDpr < 0 && !isPrevPointSharpCorner;
    const isNextPointSharpCorner = nextDpr !== null && nextDpr < 0;

    if (isPointSharpCorner || isNextPointSharpCorner) {
      // A sharp corner: draw a rounded cap and move on to the next point.
      perInto(_offset, prevVector);
      mulInto(_offset, _offset, radius);

      const step = 1 / CORNER_CAP_SEGMENTS;
      for (let t = 0; t <= 1; t += step) {
        // Left point: rotate (point - offset) around point
        subInto(_tl, point, _offset);
        rotAroundInto(_tl, _tl, point, FIXED_PI * t);
        tempLeftPoint = [_tl[0], _tl[1]];
        leftPts.push(tempLeftPoint);

        // Right point: rotate (point + offset) around point
        addInto(_tr, point, _offset);
        rotAroundInto(_tr, _tr, point, FIXED_PI * -t);
        tempRightPoint = [_tr[0], _tr[1]];
        rightPts.push(tempRightPoint);
      }

      prevLeftPoint = tempLeftPoint;
      prevRightPoint = tempRightPoint;

      if (isNextPointSharpCorner) {
        isPrevPointSharpCorner = true;
      }
      continue;
    }

    isPrevPointSharpCorner = false;

    // Handle the last point
    if (isLastPoint) {
      perInto(_offset, vector);
      mulInto(_offset, _offset, radius);
      leftPts.push(sub(point, _offset));
      rightPts.push(add(point, _offset));
      continue;
    }

    /* Add regular points: project points to either side of the current point by the radius. A side's point is kept when its distance to the previous
       point on that side is greater than the minimum distance (or if the corner is kinda sharp). */

    lrpInto(_offset, nextVector, vector, nextDpr);
    perInto(_offset, _offset);
    mulInto(_offset, _offset, radius);

    subInto(_tl, point, _offset);
    tempLeftPoint = [_tl[0], _tl[1]];

    if (i <= 1 || dist2(prevLeftPoint, tempLeftPoint) > minDistance) {
      leftPts.push(tempLeftPoint);
      prevLeftPoint = tempLeftPoint;
    }

    addInto(_tr, point, _offset);
    tempRightPoint = [_tr[0], _tr[1]];

    if (i <= 1 || dist2(prevRightPoint, tempRightPoint) > minDistance) {
      rightPts.push(tempRightPoint);
      prevRightPoint = tempRightPoint;
    }

    // Set variables for next iteration
    prevPressure = pressure;
    prevVector = vector;
  }

  /* Drawing caps: tapered lines have no caps, but may have dots for very short lines. */

  const firstPoint: Vec2 = [firstStrokePoint.point[0], firstStrokePoint.point[1]];

  const lastPoint: Vec2 = points.length > 1 ? [lastStrokePoint.point[0], lastStrokePoint.point[1]] : add(firstStrokePoint.point, [1, 1]);

  const startCap: Vec2[] = [];

  const endCap: Vec2[] = [];

  // Draw a dot for very short or completed strokes
  if (points.length === 1) {
    if (!(taperStart || taperEnd) || isComplete) {
      return drawDot(firstPoint, firstRadius || radius);
    }
  } else {
    // Draw start cap (unless tapered)
    if (taperStart || (taperEnd && points.length === 1)) {
      // The start point is tapered, noop
    } else if (capStart) {
      startCap.push(...drawRoundStartCap(firstPoint, at(rightPts, 0), START_CAP_SEGMENTS));
    } else {
      startCap.push(...drawFlatStartCap(firstPoint, at(leftPts, 0), at(rightPts, 0)));
    }

    // Draw end cap (unless tapered)
    const direction = per(neg(lastStrokePoint.vector));

    if (taperEnd || (taperStart && points.length === 1)) {
      // Tapered end - push the last point to the line
      endCap.push(lastPoint);
    } else if (capEnd) {
      endCap.push(...drawRoundEndCap(lastPoint, direction, radius, END_CAP_SEGMENTS));
    } else {
      endCap.push(...drawFlatEndCap(lastPoint, direction, radius));
    }
  }

  // The points in the correct winding order: begin on the left side, continue around the end cap, come back along the right side, complete the start cap.
  return leftPts.concat(endCap, rightPts.reverse(), startCap);
}

/** Get the polygon that surrounds the input points: `[x, y, pressure?]` or `{ x, y, pressure? }`. See `StrokeOptions` for the dials. */
export function getStroke(points: readonly (number[] | StrokeInputPoint)[], options: StrokeOptions = {}): Vec2[] {
  return getStrokeOutlinePoints(getStrokePoints(points, options), options);
}
