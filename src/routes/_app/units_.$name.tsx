import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { actionBusyLabel, useActions } from '~/components/Actions'
import { BuildFacts, RebuildButton, useBuildInfo } from '~/components/BuildPanel'
import { BusyButton } from '~/components/Busy'
import { ContainerUsageView } from '~/components/ContainerUsage'
import { Glyph } from '~/components/Glyph'
import { LiveJournal, type Prio } from '~/components/LiveJournal'
import { PageTabs } from '~/components/PageTabs'
import { QuadletEditor, RemoveQuadletDialog } from '~/components/QuadletEditor'
import { RowMenu } from '~/components/RowMenu'
import { kindGlyph, kindLabel, rowDetail, rowStatus, StartCell, useServiceMenu } from '~/components/ServiceParts'
import { Pill } from '~/components/Status'
import { UnitConfig } from '~/components/UnitConfig'
import { age, bytes, num, relative } from '~/lib/format'
import { useLiveState } from '~/lib/live'
import { buildRows, failed, findRow, type Row, rowKind, rowName, rowSlug } from '~/lib/unit-rows'
import { m } from '~/paraglide/messages'
import type { BuildInfo, Revision } from '~/shared/quadlets'

type Tab = 'overview' | 'config' | 'log' | 'usage'

export const Route = createFileRoute('/_app/units_/$name')({
  validateSearch: (s: Record<string, unknown>): { tab?: Exclude<Tab, 'overview'> } => ({
    tab: s.tab === 'config' || s.tab === 'log' || s.tab === 'usage' ? s.tab : undefined,
  }),
  head: ({ params }) => ({ meta: [{ title: `${params.name} · Quadeck` }] }),
  component: ServicePage,
})

/** One service: what it is and how it starts, its configuration, its log and its usage, in one place. */
function ServicePage() {
  const { name } = Route.useParams()
  const tab: Tab = Route.useSearch().tab ?? 'overview'
  const { snapshot } = useLiveState()
  const row = findRow(buildRows(snapshot.units, snapshot.containers), name)
  const buildFile = row?.unit?.quadlet?.type === 'build' ? row.unit.quadlet.file : undefined
  const build = useBuildInfo(buildFile)
  // A unit file systemd does not list (yet): just created, or not loaded. Its files can still be edited.
  if (!row && tab === 'config' && /^[\w:.@-]{1,250}$/.test(name))
    return (
      <>
        <Crumbs name={name} />
        <h1 className="m-0 font-mono text-[22px] font-semibold">{name}</h1>
        <p className="m-0 text-[13px] text-muted">{m.service_notLoaded()}</p>
        <UnitConfig unit={/\.(service|socket|timer|target|mount|path)$/.test(name) ? name : `${name}.service`} />
      </>
    )
  if (!row)
    return (
      <>
        <Crumbs name={name} />
        <section className="panel flex flex-col items-start gap-3 p-5">
          <h1 className="m-0 font-cond text-[24px] font-semibold">{name}</h1>
          <p className="m-0 text-muted">{m.service_notFound()}</p>
          <Link to="/units" className="btn sm">
            {m.service_backToList()}
          </Link>
        </section>
      </>
    )
  const c = row.container
  const tabs = [
    { key: 'overview', label: m.service_tab_overview(), link: { to: '/units/$name' as const, params: { name }, search: {} } },
    ...(row.unit ? [{ key: 'config', label: m.service_tab_config(), link: { to: '/units/$name' as const, params: { name }, search: { tab: 'config' as const } } }] : []),
    ...(row.unit ? [{ key: 'log', label: m.service_tab_log(), link: { to: '/units/$name' as const, params: { name }, search: { tab: 'log' as const } } }] : []),
    ...(c ? [{ key: 'usage', label: m.service_tab_usage(), link: { to: '/units/$name' as const, params: { name }, search: { tab: 'usage' as const } } }] : []),
  ]
  return (
    <>
      <Crumbs name={rowName(row)} />
      <ServiceHeader row={row} build={build} />
      <PageTabs label={m.service_tabs()} current={tab} tabs={tabs} />
      {tab === 'config' && row.unit ? (
        row.unit.quadlet ? (
          <QuadletConfig file={row.unit.quadlet.file} />
        ) : (
          <UnitConfig unit={row.unit.name} />
        )
      ) : tab === 'log' && row.unit ? (
        <ServiceLog unit={row.unit.name} />
      ) : tab === 'usage' && c ? (
        <ContainerUsageView open={c.name} />
      ) : (
        <>
          {buildFile && <BuildFacts file={buildFile} info={build} />}
          <Overview row={row} />
        </>
      )}
    </>
  )
}

function Crumbs({ name }: { name: string }) {
  return (
    <nav aria-label={m.service_crumbs()} className="-mb-2 flex items-center gap-1.5 text-[13px] text-muted">
      <Link to="/units" activeOptions={{ exact: true }} className="text-subtle hover:text-fg">
        {m.units_title()}
      </Link>
      <span aria-hidden="true">›</span>
      <span className="truncate text-fg">{name}</span>
    </nav>
  )
}

function ServiceHeader({ row, build }: { row: Row; build: BuildInfo | null }) {
  const { run, busy, busyAction, readonly } = useActions()
  const navigate = useNavigate()
  const [removing, setRemoving] = useState(false)
  const { unit: u, container: c } = row
  const name = u?.name ?? c!.name
  const st = rowStatus(row)
  const kind = rowKind(row)
  const target = u ? { kind: 'unit' as const, name: u.name } : { kind: 'container' as const, name: c!.name }
  const active = u ? u.active === 'active' || u.active === 'activating' : c!.state === 'running'
  const primary: 'restart' | 'start' = active || u?.active === 'failed' ? 'restart' : 'start'
  // The page itself has the log and the configuration; the menu keeps the rest.
  const items = useServiceMenu(row, () => setRemoving(true)).filter((i) => i.label !== m.units_menu_log() && i.label !== m.units_editQuadlet() && i.label !== m.units_editUnit())
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-raised text-accent" aria-hidden="true">
        <Glyph name={kindGlyph(kind)} size={22} />
      </span>
      <div className="min-w-0 grow basis-[260px]">
        <h1 className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 font-cond text-[26px] leading-tight font-semibold">
          <span className="font-mono text-[22px] break-all" title={u?.healthcheck ? u.name : undefined}>
            {rowName(row)}
          </span>
          <Pill tone={st.tone}>{st.label}</Pill>
        </h1>
        <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
          <span className={u?.quadlet ? 'chip q' : 'chip'}>{kindLabel(kind)}</span>
          {u?.quadlet && (
            <>
              <span className="font-mono text-subtle">{u.quadlet.file}</span>
              <span aria-hidden="true">→</span>
            </>
          )}
          {u && <span className="font-mono text-subtle">{u.name}</span>}
          {u?.since !== undefined && <span suppressHydrationWarning>· {m.service_since({ age: age(u.since) })}</span>}
        </p>
      </div>
      {!readonly && (
        <div className="flex flex-wrap gap-2">
          {kind === 'build' && u ? (
            <RebuildButton unit={u.name} info={build} />
          ) : (
            <BusyButton
              className="btn"
              busy={busy === name}
              busyLabel={actionBusyLabel(busyAction ?? primary)}
              onClick={() => run(primary, target)}
              aria-label={primary === 'restart' ? m.units_restartAria({ name }) : m.units_startAria({ name })}
            >
              <Glyph name={primary === 'restart' ? 'restart' : 'start'} size={15} />
              {primary === 'restart' ? m.units_restart() : m.units_start()}
            </BusyButton>
          )}
          {items.length > 0 && <RowMenu label={m.common_actionsFor({ name })} items={items} className="btn !px-2.5" />}
          {u?.quadlet && <RemoveQuadletDialog open={removing} name={u.quadlet.file} onClose={() => setRemoving(false)} onRemoved={() => void navigate({ to: '/units' })} />}
        </div>
      )}
    </header>
  )
}

/** A label and its value in the facts list. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(110px,140px)_minmax(0,1fr)] gap-3 border-b border-line py-2.5 text-[13px] last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </div>
  )
}

function Overview({ row }: { row: Row }) {
  const { snapshot } = useLiveState()
  const { readonly } = useActions()
  const { unit: u, container: c } = row
  const problem = failed(row) ? rowDetail(row) : ''
  // The apps on the start page that are this service.
  const apps = snapshot.services.flatMap((g) => g.items).filter((s) => (u && s.unit === u.name) || (c && s.container === c.name))
  const ports = c?.ports.map((p) => `${p.hostIp && p.hostIp !== '0.0.0.0' ? `${p.hostIp}:` : ''}${p.hostPort} → ${p.containerPort}${p.protocol !== 'tcp' ? `/${p.protocol}` : ''}`) ?? []
  const t = row.timer?.timer
  // CPU and memory only mean something while it runs
  const now = (c && c.state === 'running') || !!u?.memory
  return (
    <>
      {problem && (
        <div role="alert" className="notice bad">
          <Glyph name="bolt" size={16} />
          <div className="grow">
            <div className="font-medium">{m.service_failed()}</div>
            <div className="text-[13px] text-subtle">{problem}</div>
          </div>
          {u && (
            <Link to="/units/$name" params={{ name: rowSlug(row) }} search={{ tab: 'log' }} className="btn sm">
              {m.service_tab_log()}
            </Link>
          )}
        </div>
      )}
      <div className={`grid grid-cols-1 gap-4 ${now ? 'xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]' : 'max-w-[900px]'}`}>
        <section className="panel px-4 py-1.5" aria-label={m.service_facts()}>
          <dl className="m-0">
            {u && u.description !== u.name && <Fact label={m.service_description()}>{u.description}</Fact>}
            <Fact label={m.units_col_start()}>
              <StartCell row={row} readonly={readonly} />
              {t && (
                <div className="mt-1 text-[12px] text-muted" suppressHydrationWarning>
                  {t.next ? m.units_nextRun({ when: relative(t.next) }) : ''}
                  {t.last ? ` · ${m.service_lastRun({ when: relative(t.last) })}` : ''}
                </div>
              )}
            </Fact>
            {apps.length > 0 && (
              <Fact label={m.service_app()}>
                <span className="flex flex-col gap-0.5">
                  {apps.map((a) => (
                    <a key={a.key} href={a.url} target="_blank" rel="noreferrer" className="hover:underline">
                      {a.name} · {a.host}
                    </a>
                  ))}
                </span>
              </Fact>
            )}
            {c && (
              <Fact label={m.service_image()}>
                <span className="font-mono text-[12.5px]">{c.image}</span>
              </Fact>
            )}
            {ports.length > 0 && (
              <Fact label={m.service_ports()}>
                <span className="font-mono text-[12.5px]">{ports.join(', ')}</span>
              </Fact>
            )}
            {c && c.networks.length > 0 && (
              <Fact label={m.service_networks()}>
                <span className="font-mono text-[12.5px]">
                  {c.networks.join(', ')}
                  {c.ips.length > 0 && <span className="text-muted"> · {c.ips.join(', ')}</span>}
                </span>
              </Fact>
            )}
            {u?.type && <Fact label={m.service_type()}>{u.type}</Fact>}
            {row.socket && (
              <Fact label={m.service_socket()}>
                <span className="font-mono text-[12.5px]">{row.socket.socket?.listen.join(', ')}</span>
              </Fact>
            )}
          </dl>
        </section>
        {now && (
          <section className="panel flex flex-col gap-3 p-4" aria-label={m.service_now()}>
            <h2 className="h2">{m.service_now()}</h2>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="CPU" value={c?.cpu !== undefined && c.state === 'running' ? `${num(c.cpu, c.cpu < 10 ? 1 : 0)} %` : '–'} />
              <Stat label={m.units_col_ram()} value={bytes(u?.memory ?? c?.memUsage)} note={u?.memoryMax ? m.service_memoryOf({ max: bytes(u.memoryMax) }) : undefined} />
            </div>
            {u && (
              <p className="m-0 text-[13px] text-muted">
                {m.service_logHint()}{' '}
                <Link to="/units/$name" params={{ name: rowSlug(row) }} search={{ tab: 'log' }} className="text-accent">
                  {m.service_openLog()}
                </Link>
              </p>
            )}
          </section>
        )}
      </div>
    </>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg bg-sunken px-3 py-2.5">
      <div className="label-caps">{label}</div>
      <div className="font-cond text-[22px] font-semibold tabular-nums">{value}</div>
      {note && <div className="text-[12px] text-muted">{note}</div>}
    </div>
  )
}

function ServiceLog({ unit }: { unit: string }) {
  const [prio, setPrio] = useState<Prio>('all')
  return <LiveJournal unit={unit} prio={prio} onPrio={setPrio} />
}

/** The Quadlet file behind the service, in the same editor as before (form or text, check, history). */
function QuadletConfig({ file }: { file: string }) {
  const { readonly } = useActions()
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<{ name: string; content: string; history: Revision[] } | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/quadlets/file?name=${encodeURIComponent(file)}`)
      const d = (await r.json()) as { name: string; content: string; history: Revision[]; error?: string }
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`)
      setLoaded(d)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [file])
  useEffect(() => {
    void load()
  }, [load])
  if (error)
    return (
      <p role="alert" className="m-0 text-[13px] text-warn-fg">
        {error}
      </p>
    )
  if (!loaded) return <p className="m-0 text-muted">{m.service_loading()}</p>
  return (
    <QuadletEditor
      key={loaded.name}
      name={loaded.name}
      initial={loaded.content}
      isNew={false}
      history={loaded.history}
      readonly={readonly}
      onSaved={() => void load()}
      onDeleted={() => void navigate({ to: '/units' })}
    />
  )
}
