export function isNeighborReachable(state: string): boolean {
  return state.trim().toLowerCase() === 'reachable'
}

export function speedMbps(bytes: number, elapsedMilliseconds: number): number {
  if (!Number.isFinite(bytes) || !Number.isFinite(elapsedMilliseconds) || bytes <= 0 || elapsedMilliseconds <= 0) return 0
  return (bytes * 8) / (elapsedMilliseconds / 1000) / 1_000_000
}

export function averageJitter(samples: number[]): number {
  if (samples.length < 2) return 0
  const gaps = samples.slice(1).map((value, index) => Math.abs(value - samples[index]!))
  return gaps.reduce((sum, value) => sum + value, 0) / gaps.length
}
