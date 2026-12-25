// vendored from code-kit@0.145.0, src/ts/pure/sketch-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** sketch-view — the view of the sketch surface (DrawPad design § 4.3) and the routing of pointer input. Pure: numbers and strings in, numbers and strings
 *  out; no DOM, no event objects, no stored state (the caller keeps the view and the device flags).
 *
 *  **The view.** The surface has no edge: strokes live in world coordinates, the view moves and scales them onto the screen. `{ x, y, scale }` maps a world
 *  point `w` to the screen point `w * scale + (x, y)`, in CSS pixels of the surface. The scale stays between `MIN_SKETCH_SCALE` 0.25 and
 *  `MAX_SKETCH_SCALE` 4 in every function that makes a view. Anything not a finite number is read as the neutral value (offset 0, scale 1), so a damaged
 *  stored view cannot poison a calculation.
 *
 *  **The routing.** `routePointer` answers what a pointer that just went down does, from the table of the design § 4.3:
 *  | input | result |
 *  |---|---|
 *  | pen (`pointerType: "pen"`), or a touch that `touchstart` reports as `touchType: "stylus"` (the iPad webview can drop pen events) | `draw` |
 *  | mouse, left button | `draw`; with the space bar held `pan` |
 *  | mouse, middle button | `pan` |
 *  | mouse, any other button | `ignore` |
 *  | finger, a second finger or more down | `pinch` (zoom and move with two fingers) |
 *  | finger, a palm (the caller measured it) | `ignore` |
 *  | finger, one, and the finger draws | `draw` |
 *  | finger, one, and the finger does not draw | `pan` |
 *  The finger draws when the setting is `always`, or `auto` while no pen was seen on this device (an iPhone, or an iPad before the first pen contact); it does
 *  not draw when the setting is `never`, or `auto` once a pen was seen. An unknown setting counts as `auto`; an unknown `pointerType` is `ignore`. `activeTouches`
 *  counts the touch pointers down INCLUDING this one. The trackpad's two-finger scroll and Ctrl/Cmd plus wheel are wheel events, not pointers: `wheelZoomFactor`
 *  turns one into a zoom step. Decisions of the design session this module takes: a finger that does not draw pans (it does not ignore), so the surface stays
 *  movable with `never`; the palm is a flag the caller sets (`palm`), because a contact size is no stable measure across devices.
 *
 *  **Not here:** the DOM events, `setPointerCapture`, the CSS variables the view is shown with (the surface writes `x`, `y`, `scale` with `setCssProps`), the
 *  storage of the finger setting and of "a pen was seen" (obsidian-kit `sketch-device`).
 *
 *  Origin: new in code-kit (Welle 45, DrawPad stage 3, helper A). `naehte_suche.py zoom pan transform pinch viewport world screen scale` found no neighbour in
 *  either kit, and `stift-prototyp/src/flaeche.ts` has no view (it fills the pane); `crop.ts` moves a frame on an image, a different problem. */

export const MIN_SKETCH_SCALE = 0.25;
export const MAX_SKETCH_SCALE = 4;

export interface SketchView {
  /** Screen position of the world origin, in px. */
  x: number;
  y: number;
  /** Screen pixels per world pixel. */
  scale: number;
}

export interface ViewPoint {
  x: number;
  y: number;
}

/** The neutral view: the world origin in the corner, one to one. */
export const DEFAULT_SKETCH_VIEW: Readonly<SketchView> = Object.freeze({ x: 0, y: 0, scale: 1 });

const finite = (n: unknown, fallback: number): number => (typeof n === "number" && Number.isFinite(n) ? n : fallback);

/** A scale inside the limits; not a finite positive number gives 1. */
export function clampSketchScale(scale: number): number {
  const s = finite(scale, 1);
  return Math.min(MAX_SKETCH_SCALE, Math.max(MIN_SKETCH_SCALE, s > 0 ? s : 1));
}

/** A view as given by untrusted data (storage): every field finite, the scale in the limits. */
export function normalizeSketchView(view: Partial<SketchView> | null | undefined): SketchView {
  return { x: finite(view?.x, 0), y: finite(view?.y, 0), scale: clampSketchScale(finite(view?.scale, 1)) };
}

export function worldToScreen(view: SketchView, p: ViewPoint): ViewPoint {
  const v = normalizeSketchView(view);
  return { x: p.x * v.scale + v.x, y: p.y * v.scale + v.y };
}

export function screenToWorld(view: SketchView, p: ViewPoint): ViewPoint {
  const v = normalizeSketchView(view);
  return { x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale };
}

/** Move the view by a screen distance (a one-finger drag, space plus drag, the scroll of a trackpad). */
export function panView(view: SketchView, dx: number, dy: number): SketchView {
  const v = normalizeSketchView(view);
  return { x: v.x + finite(dx, 0), y: v.y + finite(dy, 0), scale: v.scale };
}

/** Zoom by `factor` around a screen point, which stays where it is (the world point under it does not move); the scale ends inside the limits, and when it hits
 *  a limit the point still stays under the cursor. A `factor` that is no positive finite number changes nothing. */
export function zoomViewAt(view: SketchView, at: ViewPoint, factor: number): SketchView {
  const v = normalizeSketchView(view);
  const f = Number.isFinite(factor) && factor > 0 ? factor : 1;
  const scale = clampSketchScale(v.scale * f);
  const k = scale / v.scale;
  return { x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k, scale };
}

/** The zoom factor of one wheel event (`deltaY` in px, Ctrl/Cmd held): up zooms in, down out; one notch of a mouse wheel (100) is about 1.25, a trackpad
 *  pinch (small deltas) steps smoothly. The delta is held to ±200 so a fast flick cannot jump the whole range. */
export function wheelZoomFactor(deltaY: number): number {
  return Math.exp(-Math.min(200, Math.max(-200, finite(deltaY, 0))) * 0.0022);
}

/** A pair of touch points, e.g. the two fingers of a pinch. */
export type PointPair = readonly [ViewPoint, ViewPoint];

/** The view after a two-finger gesture: the world points that were under the two fingers before stay under them after, as far as the scale limits allow.
 *  The scale follows the ratio of the distances, the midpoint of the fingers carries the move. Fingers that start on top of each other (distance below 1 px)
 *  only move. */
export function pinchView(view: SketchView, before: PointPair, after: PointPair): SketchView {
  const v = normalizeSketchView(view);
  const d0 = Math.hypot(before[1].x - before[0].x, before[1].y - before[0].y);
  const d1 = Math.hypot(after[1].x - after[0].x, after[1].y - after[0].y);
  const ratio = d0 >= 1 && Number.isFinite(d1) ? d1 / d0 : 1;
  const scale = clampSketchScale(v.scale * ratio);
  const mid0 = { x: (before[0].x + before[1].x) / 2, y: (before[0].y + before[1].y) / 2 };
  const mid1 = { x: (after[0].x + after[1].x) / 2, y: (after[0].y + after[1].y) / 2 };
  const w = screenToWorld(v, mid0);
  return normalizeSketchView({ x: mid1.x - w.x * scale, y: mid1.y - w.y * scale, scale });
}

export interface FitOptions {
  /** Screen px kept free on every side (default 0). */
  padding?: number;
  /** The largest scale the fit may use (default `MAX_SKETCH_SCALE`; pass 1 to never enlarge a small frame). */
  maxScale?: number;
}

/** The view that shows a world rectangle (a fixed frame, the bounding box of a sketch) completely and centred in a screen of `viewport` size; the scale is held
 *  to the limits, so a very large rectangle may not fit at 0.25 (it is centred all the same). A viewport or rectangle without size gives the neutral view. */
export function fitViewToRect(rect: { x: number; y: number; width: number; height: number }, viewport: { width: number; height: number }, opts: FitOptions = {}): SketchView {
  const pad = Math.max(0, finite(opts.padding, 0));
  const aw = viewport.width - 2 * pad;
  const ah = viewport.height - 2 * pad;
  if (!(rect.width > 0 && rect.height > 0 && aw > 0 && ah > 0 && Number.isFinite(rect.x) && Number.isFinite(rect.y))) return { ...DEFAULT_SKETCH_VIEW };
  const top = Math.min(MAX_SKETCH_SCALE, Math.max(MIN_SKETCH_SCALE, finite(opts.maxScale, MAX_SKETCH_SCALE)));
  const scale = Math.min(top, clampSketchScale(Math.min(aw / rect.width, ah / rect.height)));
  return {
    x: viewport.width / 2 - (rect.x + rect.width / 2) * scale,
    y: viewport.height / 2 - (rect.y + rect.height / 2) * scale,
    scale,
  };
}

export type FingerSetting = "auto" | "always" | "never";
export type PointerRoute = "draw" | "pan" | "pinch" | "ignore";

export interface PointerRouteInput {
  /** `PointerEvent.pointerType`: "pen", "touch", "mouse"; anything else is routed as `ignore`. */
  pointerType: string;
  /** A touch that `touchstart` reported with `touchType: "stylus"` (the iPad webview may deliver the pen only that way). */
  touchTypeStylus?: boolean;
  /** `PointerEvent.button` (0 left, 1 middle, 2 right). */
  button: number;
  spaceHeld: boolean;
  fingerSetting: FingerSetting;
  /** A pen has touched this device before (stored per device). */
  penSeen: boolean;
  /** Touch pointers down, including this one. */
  activeTouches: number;
  /** The caller recognised this touch as a palm. */
  palm?: boolean;
}

/** Does the finger draw on this device now? `always`: yes, `never`: no, `auto` (and anything unknown): until a pen was seen. */
export function fingerDraws(setting: string, penSeen: boolean): boolean {
  if (setting === "always") return true;
  if (setting === "never") return false;
  return !penSeen;
}

/** What a pointer that goes down does; see the module head for the table. */
export function routePointer(i: PointerRouteInput): PointerRoute {
  if (i.pointerType === "pen") return "draw";
  if (i.pointerType === "mouse") {
    if (i.button === 0) return i.spaceHeld ? "pan" : "draw";
    return i.button === 1 ? "pan" : "ignore";
  }
  if (i.pointerType !== "touch") return "ignore";
  if (i.touchTypeStylus === true) return "draw";
  if (i.palm === true) return "ignore";
  if (i.activeTouches >= 2) return "pinch";
  return fingerDraws(i.fingerSetting, i.penSeen) ? "draw" : "pan";
}
