/**
 * corner-dots: Zero-dependency, pure-SVG, continuous-time semantic loader
 * built from analytical parametric equations, with seam-aware hub transitions.
 *
 * Adapted from https://github.com/sentacraft/corner-dots (MIT License).
 */

export type DotState = "default" | "search" | "write" | "read" | "code" | "think";

/** Any accepted state name; "idle" is an alias for "default". */
export type DotStateInput = DotState | "idle";

export type TransitionPhase = "in" | "loop" | "out";

export type TransitionMode = "hub" | "cut";

export interface CornerDotsOptions {
  /** Initial semantic state (default: "default") */
  state?: DotStateInput | undefined;
  /** Rendered pixel size (default: 48) */
  size?: number | undefined;
  /** Dot fill (default: "currentColor") */
  color?: string | undefined;
  /** Playback speed multiplier, applied to loops and transitions (default: 1) */
  speed?: number | undefined;
  /** Respect prefers-reduced-motion media query (default: true) */
  respectReducedMotion?: boolean | undefined;
  /** "hub" collapses and blooms through the center, "cut" switches directly (default: "hub") */
  transitionMode?: TransitionMode | undefined;
  /** Duration of the "out" phase in seconds at speed 1 (default: 0.18) */
  outDuration?: number | undefined;
  /** Duration of the "in" phase in seconds at speed 1 (default: 0.22) */
  inDuration?: number | undefined;
  /** Callback fired when the displayed state changes */
  onStateChange?: ((state: DotState) => void) | undefined;
  /** Callback fired when the transition phase changes */
  onPhaseChange?: ((phase: TransitionPhase) => void) | undefined;
}

export interface DotSample {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  opacity: number;
}

export interface StateConfig {
  /** Visual loop duration in seconds */
  period: number;
  /** Normalized phase points [0, 1) where outgoing transitions are cleanest */
  seams: readonly number[];
  /** Number of active dot primitives (3 or 4) */
  dots: number;
}

export const STATE_CONFIGS: Record<DotState, StateConfig> = {
  default: { period: 1.3333, seams: [0, 0.5], dots: 3 },
  search: { period: 0.6667, seams: [0, 0.5], dots: 3 },
  write: { period: 2.0, seams: [0, 0.333, 0.667], dots: 3 },
  read: { period: 2.0, seams: [0, 0.5], dots: 3 },
  code: { period: 2.5, seams: [0, 0.25, 0.5, 0.75], dots: 4 },
  think: { period: 3.6667, seams: [0, 0.5], dots: 3 },
};

/** Pose at the viewBox center (24, 24) that all dots share midway through a hub transition. */
export const HUB: Readonly<DotSample> = Object.freeze({
  cx: 24,
  cy: 24,
  rx: 4.1,
  ry: 4.1,
  opacity: 1,
});

/**
 * Map the "idle" alias to "default" and return known state names unchanged.
 * Throws a RangeError for anything else.
 */
export function normalizeState(state: DotStateInput): DotState {
  if (state === "idle") return "default";
  if (!Object.hasOwn(STATE_CONFIGS, state)) {
    throw new RangeError(`Unknown CornerDots state: "${String(state)}"`);
  }
  return state;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const TAU = 2 * Math.PI;

function lerp(a: number, b: number, t: number): number {
  return (1 - t) * a + t * b;
}

function dot(cx: number, cy: number, rx: number, ry = rx): DotSample {
  return { cx, cy, rx, ry, opacity: 1 };
}

const MODELS: Record<DotState, (u: number) => DotSample[]> = {
  default(u) {
    let w = 0.5 - 0.5 * Math.cos(TAU * u);
    w = w * w * (3 - 2 * w);
    const spread = lerp(16.2, 11.2, w);
    const r = lerp(4.2, 2.85, w);
    return [dot(24 - spread, 24, r), dot(24, 24, lerp(2.85, 4.15, w)), dot(24 + spread, 24, r)];
  },

  search(u) {
    return [0, 2 / 3, 1 / 3].map((offset) => {
      const a = TAU * (u / 3 + offset);
      const orbit =
        a + (Math.PI / 6) * (1 - Math.cos(a)) + (Math.PI / (6 * Math.sqrt(3))) * Math.sin(a);
      const back = (1 - Math.sin(orbit)) / 2;
      return dot(24 - 15.8 * Math.cos(orbit), 24, 4.15 - 2 * back ** 3);
    });
  },

  write(u) {
    const r0 = 4.34;
    const floor = 28.65;
    const t1 = 0.345;
    const t2 = 0.686;
    return [0, 1, 2].map((k) => {
      const x = 6.95 + 17.05 * k;
      const t = (u + 0.026 - k / 12 + 1) % 1;
      if (t < t1) {
        const q = t / t1;
        const s = Math.sin(Math.PI * q);
        const sq = Math.max(0, (q - 0.72) / 0.28);
        return dot(x, floor - 15.48 * Math.pow(s, 1.35), r0, r0 + 1.29 * s - 1.09 * sq * sq);
      }
      if (t < t2) {
        const q = (t - t1) / (t2 - t1);
        const s = Math.sin(Math.PI * q);
        const sq = Math.max(0, (0.22 - q) / 0.22);
        return dot(x, floor - 13.5 * Math.pow(s, 1.35), r0, r0 + 1.24 * s - 1.09 * sq * sq);
      }
      return dot(x, floor, r0, r0);
    });
  },

  read(u) {
    return [30, 90, -30].map((degrees, k) => {
      const th = TAU * (u + 0.67 - k / 6);
      const swing = Math.sin(th);
      const axis = (degrees * Math.PI) / 180;
      const rad = 0.7 + 4.18 * Math.abs(Math.sin(th + 0.134));
      return dot(24 + 15.24 * swing * Math.cos(axis), 24 + 15.24 * swing * Math.sin(axis), rad);
    });
  },

  code(u) {
    const beat = Math.floor(u * 4);
    const t = Math.min(1, Math.max(0, u * 4 - beat));
    const eased = t * t * t * (t * (6 * t - 15) + 10);
    const corners: [number, number][] = [
      [-11.73, -11.9],
      [11.73, -11.9],
      [11.73, 11.9],
      [-11.73, 11.9],
    ];
    return corners.map(([x, y], k) => {
      const pair = k % 2;
      const done = Math.floor((beat + 1 - pair) / 2);
      const sign = done % 2 === 1 ? -1 : 1;
      const sx = x * sign;
      const sy = y * sign;
      const theta = beat % 2 === pair ? Math.PI * eased : 0;
      const rot = pair === 0 ? -1 : 1;
      const ca = Math.cos(theta);
      const sa = Math.sin(theta);
      return dot(
        24 + sx * ca - rot * 0.1 * sy * sa,
        24 + sy * ca + rot * 0.81 * sx * sa,
        4.4 + 0.34 * sa * sa,
      );
    });
  },

  think(u) {
    const R = 16.26;
    const d = 64.27;
    const r0 = 3.62;
    const half = u < 0.5 ? 0 : 1;
    const s = (u * 2) % 1;
    const spin = 2.475 - TAU * (half + s - (0.383 * Math.sin(TAU * s)) / TAU);
    const bell = Math.sin(Math.PI * s) ** 2 * Math.exp(-0.5 * ((s - 0.365) / 0.182) ** 2);
    const alpha = ((half === 0 ? -37.37 : 32.05) * Math.PI * bell) / 180;
    const sa = Math.sin(alpha);
    const ca = Math.cos(alpha);
    return [0, 1, 2].map((k) => {
      const ph = spin + (k * TAU) / 3;
      const X = R * Math.cos(ph);
      const Zp = R * Math.sin(ph);
      const Y = -Zp * sa;
      const Z = Zp * ca;
      const sc = d / (d - Z);
      return dot(24 + X * sc, 24 + Y * sc, r0 * sc);
    });
  },
};

function identityLoops(state: DotState): number {
  return state === "search" ? 3 : 1;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function lerpSample(a: DotSample, b: DotSample, t: number): DotSample {
  return {
    cx: lerp(a.cx, b.cx, t),
    cy: lerp(a.cy, b.cy, t),
    rx: lerp(a.rx, b.rx, t),
    ry: lerp(a.ry, b.ry, t),
    opacity: lerp(a.opacity, b.opacity, t),
  };
}

export function evaluateState(state: DotStateInput, u: number): DotSample[] {
  const name = normalizeState(state);
  const loops = identityLoops(name);
  return MODELS[name](u - Math.floor(u / loops) * loops);
}

export function evaluateHubTransition(
  state: DotStateInput,
  direction: "in" | "out",
  progress: number,
  seamPhase = 0,
): DotSample[] {
  const t = Math.min(1, Math.max(0, progress));
  if (direction === "out") {
    const e = easeInOutCubic(t);
    return evaluateState(state, seamPhase).map((pose) => lerpSample(pose, HUB, e));
  }
  const e = easeOutCubic(t);
  return evaluateState(state, 0).map((pose) => lerpSample(HUB, pose, e));
}

function nextSeamAfter(phase: number, seams: readonly number[]): number {
  let best = Infinity;
  for (const seam of seams) {
    const candidate = Math.floor(phase - seam + 1e-9) + 1 + seam;
    if (candidate < best) best = candidate;
  }
  return best;
}

export class CornerDots {
  public readonly svg: SVGSVGElement;
  private currentState: DotState;
  private queuedState: DotState | null = null;
  private queuedImmediate = false;
  private speed = 1;
  private transitionMode: TransitionMode;
  private readonly outDuration: number;
  private readonly inDuration: number;
  private reducedMotion = false;
  private motionQuery: MediaQueryList | undefined;
  private onStateChange: ((state: DotState) => void) | undefined;
  private onPhaseChange: ((phase: TransitionPhase) => void) | undefined;

  private phase = 0;
  private transitionPhase: TransitionPhase = "loop";
  private elapsed = 0;
  private rafId: number | null = null;
  private lastTs = 0;
  private stopped = false;
  private destroyed = false;

  private dotEls: SVGEllipseElement[] = [];

  constructor(container: Element, options: CornerDotsOptions = {}) {
    this.currentState = normalizeState(options.state ?? "default");
    this.setSpeed(options.speed ?? 1);
    this.transitionMode = options.transitionMode ?? "hub";
    this.outDuration = Math.max(0, options.outDuration ?? 0.18);
    this.inDuration = Math.max(0, options.inDuration ?? 0.22);
    this.onStateChange = options.onStateChange;
    this.onPhaseChange = options.onPhaseChange;
    const color = options.color ?? "currentColor";

    const size = options.size ?? 48;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 48 48");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    svg.style.overflow = "visible";
    svg.style.display = "block";
    this.svg = svg;

    for (let i = 0; i < 4; i++) {
      const el = document.createElementNS(SVG_NS, "ellipse");
      el.setAttribute("fill", color);
      svg.appendChild(el);
      this.dotEls.push(el);
    }

    container.appendChild(svg);

    if ((options.respectReducedMotion ?? true) && typeof window !== "undefined") {
      this.motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      this.motionQuery?.addEventListener?.("change", this.onMotionChange);
      this.reducedMotion = this.motionQuery?.matches === true;
    }

    this.render();
    if (!this.reducedMotion) this.start();
  }

  public setState(next: DotStateInput, immediate = false): void {
    const state = normalizeState(next);

    if (this.reducedMotion && this.rafId === null) {
      this.showStatic(state);
      return;
    }

    this.queuedState = state === this.currentState ? null : state;
    this.queuedImmediate = immediate && this.queuedState !== null;

    if (this.queuedImmediate && this.transitionPhase === "loop") {
      this.beginTransition();
      this.render();
    }
  }

  public setSpeed(speed: number): void {
    if (!Number.isFinite(speed)) return;
    this.speed = Math.max(0.05, speed);
  }

  public setTransitionMode(mode: TransitionMode): void {
    this.transitionMode = mode;
  }

  public setSize(size: number): void {
    this.svg.setAttribute("width", String(size));
    this.svg.setAttribute("height", String(size));
  }

  public setColor(color: string): void {
    for (const el of this.dotEls) el.setAttribute("fill", color);
  }

  public getState(): DotState {
    return this.currentState;
  }

  public getQueuedState(): DotState | null {
    return this.queuedState;
  }

  public getPhase(): number {
    return this.phase - Math.floor(this.phase);
  }

  public getTransitionPhase(): TransitionPhase {
    return this.transitionPhase;
  }

  public start(): void {
    if (this.destroyed || this.reducedMotion) return;
    this.stopped = false;
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - this.lastTs) / 1000);
      this.lastTs = now;
      this.step(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    this.stopped = true;
    this.cancelFrame();
  }

  public destroy(): void {
    this.destroyed = true;
    this.stop();
    this.motionQuery?.removeEventListener?.("change", this.onMotionChange);
    this.svg.remove();
  }

  public step(dt: number): void {
    let remaining = Number.isFinite(dt) ? Math.max(0, dt) * this.speed : 0;

    for (;;) {
      if (this.transitionPhase === "loop") {
        const { period, seams } = STATE_CONFIGS[this.currentState];
        const end = this.phase + remaining / period;
        if (this.queuedState === null) {
          this.phase = end;
          break;
        }
        const start = this.queuedImmediate ? this.phase : nextSeamAfter(this.phase, seams);
        if (start > end + 1e-9) {
          this.phase = end;
          break;
        }
        remaining = Math.max(0, remaining - (start - this.phase) * period);
        this.phase = start;
        const cut = this.transitionMode === "cut";
        this.beginTransition();
        if (cut) break;
      } else {
        const duration = this.transitionPhase === "out" ? this.outDuration : this.inDuration;
        const left = duration - this.elapsed;
        if (remaining < left) {
          this.elapsed += remaining;
          break;
        }
        remaining -= left;
        if (this.transitionPhase === "out") this.enterIn();
        else this.enterLoop();
      }
    }

    this.render();
  }

  private cancelFrame(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly onMotionChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
    if (!event.matches) {
      if (!this.stopped) this.start();
    } else if (this.rafId !== null) {
      this.cancelFrame();
      this.showStatic(this.queuedState ?? this.currentState);
    }
  };

  private beginTransition(): void {
    const next = this.queuedState;
    if (next === null) return;
    this.queuedImmediate = false;

    if (this.transitionMode === "cut") {
      this.queuedState = null;
      this.currentState = next;
      this.phase = 0;
      this.announceState();
      return;
    }

    this.elapsed = 0;
    this.transitionPhase = "out";
    this.onPhaseChange?.("out");
  }

  private enterIn(): void {
    const next = this.queuedState ?? this.currentState;
    const changed = next !== this.currentState;
    this.currentState = next;
    this.queuedState = null;
    this.queuedImmediate = false;
    this.phase = 0;
    this.elapsed = 0;
    this.transitionPhase = "in";
    if (changed) this.announceState();
    this.onPhaseChange?.("in");
  }

  private enterLoop(): void {
    this.phase = 0;
    this.elapsed = 0;
    this.transitionPhase = "loop";
    this.onPhaseChange?.("loop");
  }

  private showStatic(state: DotState): void {
    const changed = state !== this.currentState;
    const wasTransitioning = this.transitionPhase !== "loop";
    this.currentState = state;
    this.queuedState = null;
    this.queuedImmediate = false;
    this.phase = 0;
    this.elapsed = 0;
    this.transitionPhase = "loop";
    this.render();
    if (changed) this.announceState();
    if (wasTransitioning) this.onPhaseChange?.("loop");
  }

  private announceState(): void {
    this.onStateChange?.(this.currentState);
  }

  private currentPose(): DotSample[] {
    if (this.transitionPhase === "loop") {
      return evaluateState(this.currentState, this.phase);
    }
    const duration = this.transitionPhase === "out" ? this.outDuration : this.inDuration;
    const progress = duration > 0 ? this.elapsed / duration : 1;
    return evaluateHubTransition(this.currentState, this.transitionPhase, progress, this.phase);
  }

  private render(): void {
    const pose = this.currentPose().sort((a, b) => a.rx - b.rx);
    const unused = this.dotEls.length - pose.length;

    for (let i = 0; i < this.dotEls.length; i++) {
      const el = this.dotEls[i];
      if (!el) continue;
      const sample = i < unused ? { ...HUB, rx: 0, ry: 0, opacity: 0 } : pose[i - unused];
      if (!sample) continue;
      el.setAttribute("cx", sample.cx.toFixed(2));
      el.setAttribute("cy", sample.cy.toFixed(2));
      el.setAttribute("rx", sample.rx.toFixed(2));
      el.setAttribute("ry", sample.ry.toFixed(2));
      el.setAttribute("opacity", sample.opacity.toFixed(3));
    }
  }
}
