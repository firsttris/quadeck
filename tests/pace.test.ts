import { expect, it } from 'vitest'
import { Pace } from '~/server/pace'

it('runs every time with someone watching, every idle interval otherwise', () => {
  const run = (watched: (t: number) => boolean) => {
    const pace = new Pace(5000, 15_000)
    const ran: number[] = []
    for (let i = 0; i <= 12; i++) {
      const t = i * 5000 + (i % 2 ? 40 : -40) // timers are never exact
      if (pace.due(watched(t), t)) ran.push(i)
    }
    return ran
  }
  expect(run(() => true)).toHaveLength(13)
  expect(run(() => false)).toEqual([0, 3, 6, 9, 12])
  expect(run((t) => t > 34_000 && t < 41_000)).toEqual([0, 3, 6, 7, 8, 11])
})
