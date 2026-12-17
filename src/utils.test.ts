import { describe, expect, it } from 'vitest'
import { averageJitter, isNeighborReachable, speedMbps } from './utils'

describe('neighbor status interpretation', () => {
  it('confirms only a reachable neighbor as online', () => {
    expect(isNeighborReachable('Reachable')).toBe(true)
    expect(isNeighborReachable('Stale')).toBe(false)
    expect(isNeighborReachable('Offline')).toBe(false)
  })
})

describe('speed test calculations', () => {
  it('converts measured bytes and elapsed time to Mbps', () => {
    expect(speedMbps(1_000_000, 1_000)).toBe(8)
    expect(speedMbps(10, 0)).toBe(0)
  })

  it('calculates mean absolute deviation between latency samples', () => {
    expect(averageJitter([10, 15, 12])).toBe(4)
    expect(averageJitter([12])).toBe(0)
  })
})
