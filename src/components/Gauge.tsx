/**
 * The headline of a metric card: name, current value and a line of detail. Above 70 % the value
 * turns yellow, above 85 % red; a thin bar shows the share where 100 % means something.
 */
export function Gauge({ id, label, value, sub, p, bare }: { id: string; label: string; value: string; sub: string; p: number; bare?: boolean }) {
  const clamped = Math.max(0, Math.min(1, p || 0))
  const tone = clamped > 0.85 ? 'text-bad-fg' : clamped > 0.7 ? 'text-warn-fg' : ''
  return (
    <div className={`${bare ? '' : 'panel'} flex flex-col gap-0.5 px-4 pt-3.5 pb-1 @max-[259px]:px-3`} data-testid={`gauge-${id}`} role="group" aria-label={`${label}: ${value}`}>
      <span className="label-caps">{label}</span>
      <span className={`truncate font-cond text-[24px] leading-tight font-semibold tabular-nums @max-[259px]:text-[20px] ${tone}`}>{value}</span>
      <span className="truncate text-[12px] text-muted">{sub}</span>
    </div>
  )
}
