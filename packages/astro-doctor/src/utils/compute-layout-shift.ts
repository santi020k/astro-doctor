import { LAYOUT_SHIFT_GAP_MS, LAYOUT_SHIFT_PRECISION_DIGITS, LAYOUT_SHIFT_WINDOW_MS } from '../constants.js'

interface LayoutShift {
  readonly startTime: number
  readonly value: number
}

export const computeLayoutShift = (shifts: readonly LayoutShift[]): number => {
  let first = 0
  let previous = 0
  let score = 0
  let maximum = 0

  for (const { startTime, value } of shifts) {
    if (score === 0 || startTime - previous >= LAYOUT_SHIFT_GAP_MS || startTime - first >= LAYOUT_SHIFT_WINDOW_MS) {
      first = startTime
      score = 0
    }

    score += value
    previous = startTime
    maximum = Math.max(score, maximum)
  }

  return Number(maximum.toFixed(LAYOUT_SHIFT_PRECISION_DIGITS))
}
