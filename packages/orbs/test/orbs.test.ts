import { describe, expect, test } from 'bun:test'
import { isOrbState, planOrbs, pulseOf } from '../src/index'

describe('planOrbs', () => {
  test('produces the requested number of orbs', () => {
    expect(planOrbs({ count: 5 })).toHaveLength(5)
  })

  test('clamps absurd counts rather than melting the compositor', () => {
    expect(planOrbs({ count: 0 })).toHaveLength(1)
    expect(planOrbs({ count: 500 })).toHaveLength(8)
  })

  // Evenly dividing the circle makes 2 or 4 orbs pulse in lockstep, which reads
  // as a machine rather than as thought. The golden angle never repeats.
  test('no two orbs share a phase, for any count', () => {
    for (let count = 2; count <= 8; count++) {
      const phases = planOrbs({ count }).map((orb) => orb.phase % (Math.PI * 2))
      expect(new Set(phases.map((p) => p.toFixed(6))).size).toBe(count)
    }
  })

  test('thinking is tighter and quicker than streaming', () => {
    const thinking = planOrbs({ state: 'thinking' })[0]
    const streaming = planOrbs({ state: 'streaming' })[0]
    expect(thinking?.period).toBeLessThan(streaming?.period ?? 0)
    expect(thinking?.orbit).toBeLessThan(streaming?.orbit ?? 0)
  })

  // Motion implies progress, and a failed turn is not progressing.
  test('error does not orbit at all', () => {
    for (const orb of planOrbs({ state: 'error', count: 4 })) {
      expect(orb.period).toBe(0)
      expect(orb.orbit).toBe(0)
    }
  })

  test('speed scales every period', () => {
    const [normal] = planOrbs({ state: 'thinking' })
    const [fast] = planOrbs({ state: 'thinking', speed: 2 })
    expect(fast?.period).toBeCloseTo((normal?.period ?? 0) / 2)
  })

  test('later orbs read as further away', () => {
    const orbs = planOrbs({ count: 4, state: 'thinking' })
    for (let i = 1; i < orbs.length; i++) {
      expect(orbs[i]?.radius).toBeGreaterThan(orbs[i - 1]?.radius ?? 0)
      expect(orbs[i]?.opacity).toBeLessThan(orbs[i - 1]?.opacity ?? 0)
    }
  })
})

describe('state validation', () => {
  test('recognises every documented state', () => {
    for (const state of ['idle', 'thinking', 'streaming', 'done', 'error']) {
      expect(isOrbState(state)).toBe(true)
    }
  })

  test('rejects anything else, so a typo falls back rather than crashing', () => {
    expect(isOrbState('thinkng')).toBe(false)
    expect(isOrbState('')).toBe(false)
  })

  test('only the active states pulse', () => {
    expect(pulseOf('thinking')).toBeGreaterThan(pulseOf('idle'))
    expect(pulseOf('error')).toBe(0)
  })
})
