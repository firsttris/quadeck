/**
 * How often a collector runs: at its own pace while a browser is connected, less often while nobody
 * is looking. The notifications and the history still get their data, only at longer intervals.
 */
export class Pace {
  private last = Number.NEGATIVE_INFINITY

  constructor(
    /** The timer's interval, with someone watching. */
    private readonly ms: number,
    private readonly idleMs: number,
  ) {}

  /** Whether the timer that just fired should do its work. */
  due(watched: boolean, now = Date.now()): boolean {
    // half an interval of slack: timers fire a little early or late
    if (!watched && now - this.last < this.idleMs - this.ms / 2) return false
    this.last = now
    return true
  }
}
