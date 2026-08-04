/**
 * The state an agent turn can be in, as far as an onlooker can tell.
 *
 * Deliberately coarse: these are the only distinctions a viewer can actually
 * perceive in ambient motion, and inventing more would just produce animations
 * nobody can tell apart.
 */
export type OrbState = 'idle' | 'thinking' | 'streaming' | 'done' | 'error'

export interface OrbsOptions {
  /** @default 3 */
  readonly count?: number
  /** Edge length in CSS pixels. @default 160 */
  readonly size?: number
  /** Multiplier on every duration. @default 1 */
  readonly speed?: number
  /** @default 'idle' */
  readonly state?: OrbState
}

export interface OrbSpec {
  /** Fraction of `size`. */
  readonly radius: number
  /** Orbit radius as a fraction of `size`. */
  readonly orbit: number
  /** Seconds for one revolution. */
  readonly period: number
  /** Radians. */
  readonly phase: number
  readonly opacity: number
  /** Blur radius as a fraction of `size`, so orbs read the same at any scale. */
  readonly blur: number
}

interface StateShape {
  readonly orbit: number
  readonly period: number
  readonly opacity: number
  readonly blur: number
  readonly pulse: number
}

/**
 * How each state *feels*, before any orb-specific variation.
 *
 * `thinking` is tight and quick — energy with nowhere to go yet. `streaming`
 * opens up and slows down, because output is now flowing. `done` collapses
 * inward and dims. `error` stops orbiting entirely: motion implies progress, and
 * a failed turn is not progressing.
 */
const SHAPES: Readonly<Record<OrbState, StateShape>> = {
  idle: { orbit: 0.1, period: 14, opacity: 0.35, blur: 0.1625, pulse: 0.02 },
  thinking: { orbit: 0.22, period: 3.2, opacity: 0.85, blur: 0.1125, pulse: 0.16 },
  streaming: { orbit: 0.3, period: 6, opacity: 0.7, blur: 0.1375, pulse: 0.08 },
  done: { orbit: 0.04, period: 20, opacity: 0.3, blur: 0.1875, pulse: 0.01 },
  error: { orbit: 0, period: 0, opacity: 0.5, blur: 0.0875, pulse: 0 },
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/**
 * Lays out `count` orbs for a state.
 *
 * Phases are spaced by the golden angle so no two orbs ever line up for long,
 * whatever the count — evenly dividing the circle makes 2 or 4 orbs pulse in
 * lockstep, which reads as a machine rather than as thought.
 */
export const planOrbs = (options: OrbsOptions = {}): readonly OrbSpec[] => {
  const count = Math.max(1, Math.min(8, options.count ?? 3))
  const speed = options.speed ?? 1
  const shape = SHAPES[options.state ?? 'idle']

  return Array.from({ length: count }, (_, index) => {
    // Later orbs are slightly larger, slower and dimmer, which reads as depth.
    const depth = index / count
    return {
      radius: 0.26 + depth * 0.12,
      orbit: shape.orbit * (1 - depth * 0.35),
      period: shape.period === 0 ? 0 : (shape.period * (1 + depth * 0.45)) / speed,
      phase: index * GOLDEN_ANGLE,
      opacity: shape.opacity * (1 - depth * 0.3),
      blur: shape.blur * (1 + depth * 0.25),
    }
  })
}

export const pulseOf = (state: OrbState): number => SHAPES[state].pulse

export const isOrbState = (value: string): value is OrbState => value in SHAPES
