import { useCallback, useEffect, useState } from 'react'
import { useBusy } from '~/components/Busy'
import { useToast } from '~/components/Toast'
import { useGuardedApi } from '~/components/Unlock'
import { m } from '~/paraglide/messages'
import type { PluginInfo, PluginSource } from '~/shared/plugins'
import { useActions } from './Actions'
import { Spinner } from './Busy'

const EXAMPLE = `{
  "name": "Pi-hole",
  "version": "1.0.0",
  "widgets": [{
    "id": "summary",
    "title": "Pi-hole heute",
    "source": { "http": "http://pihole.lan/api/stats/summary", "every": "60s" },
    "view": "stats",
    "fields": [
      { "label": "Anfragen", "value": "$.queries.total", "format": "number" },
      { "label": "Blockiert", "value": "$.queries.percent_blocked", "format": "percent", "meter": true }
    ]
  }]
}`

/** What a widget reads or runs, in words: shown before a plugin is switched on. */
function sourceText(s: PluginSource) {
  if (s.kind === 'http') return m.plugins_source_http({ host: new URL(s.url).host })
  if (s.kind === 'file') return m.plugins_source_file({ path: s.path })
  return m.plugins_source_exec({ path: s.path })
}

/** Settings › Plugins: the plugins in the plugins folder, what each may do, on and off. */
export function Plugins() {
  const [state, setState] = useState<{ dir: string; plugins: PluginInfo[] } | null>(null)
  const [error, setError] = useState('')
  const guarded = useGuardedApi()
  const say = useToast()
  const work = useBusy<string>()
  const { readonly } = useActions()
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/plugins')
      const d = (await r.json()) as { dir: string; plugins: PluginInfo[]; error?: string }
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`)
      setState(d)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  const toggle = (p: PluginInfo, enabled: boolean) =>
    work.run(p.dir, async () => {
      try {
        const r = await guarded<{ dir: string; plugins: PluginInfo[] }>('/api/plugins', { body: { name: p.dir, enabled } })
        if (!r) return
        setState(r)
        say(enabled ? m.plugins_enabled({ name: p.manifest?.name ?? p.dir }) : m.plugins_disabled({ name: p.manifest?.name ?? p.dir }))
      } catch (e) {
        say((e as Error).message, 'bad')
      }
    })
  return (
    <div className="grid max-w-[1180px] grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <section className="panel" aria-label={m.plugins_installed()}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line px-4 py-3">
          <h2 className="h2 grow">{m.plugins_installed()}</h2>
          {state && <span className="font-mono text-[12px] text-muted">{state.dir}</span>}
        </div>
        {error && <p className="m-0 px-4 py-3 text-[13px] text-warn-fg">{error}</p>}
        {!state && !error && <p className="m-0 px-4 py-3 text-[13px] text-muted">{m.service_loading()}</p>}
        {state?.plugins.length === 0 && <p className="m-0 px-4 py-3 text-[13px] text-muted">{m.plugins_empty({ dir: state.dir })}</p>}
        {state?.plugins.map((p) => (
          <div key={p.dir} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-0" data-testid="plugin">
            <div className="min-w-[220px] grow basis-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-medium">{p.manifest?.name ?? p.dir}</span>
                {p.manifest && <span className="font-mono text-[12px] text-muted">{p.manifest.version}</span>}
              </div>
              {p.manifest?.description && <p className="m-0 text-[13px] text-subtle">{p.manifest.description}</p>}
              {p.error && <p className="m-0 text-[13px] text-warn-fg">{m.plugins_broken({ error: p.error })}</p>}
              {p.manifest && (
                <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 text-[12px] text-muted">
                  {p.manifest.widgets.map((w) => (
                    <li key={w.id}>
                      <span className="text-subtle">{w.title}</span> · {sourceText(w.source)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <label className="inline-flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label={m.plugins_toggle({ name: p.manifest?.name ?? p.dir })}
                aria-checked={p.enabled}
                checked={p.enabled}
                disabled={readonly || !p.manifest || work.busy === p.dir}
                onChange={(e) => void toggle(p, e.target.checked)}
              />
              {work.busy === p.dir ? <Spinner /> : <span className={p.enabled ? 'text-fg' : 'text-muted'}>{p.enabled ? m.plugins_on() : m.plugins_off()}</span>}
            </label>
          </div>
        ))}
      </section>
      <section className="panel flex flex-col gap-3 p-4" aria-label={m.plugins_howTo()}>
        <h2 className="h2">{m.plugins_howTo()}</h2>
        <p className="m-0 text-[13px] text-subtle">{m.plugins_howToText({ dir: state?.dir ?? '/var/lib/quadeck/plugins' })}</p>
        <pre className="joblog !min-h-0 text-[11.5px]">{EXAMPLE}</pre>
        <p className="m-0 text-[13px] text-subtle">{m.plugins_howToSources()}</p>
        <p className="m-0 text-[13px] text-subtle">{m.plugins_howToSafety()}</p>
      </section>
    </div>
  )
}
