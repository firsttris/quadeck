import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { api } from '~/lib/api'
import { choosePicture } from '~/lib/wallpaper'
import { m } from '~/paraglide/messages'
import { type FoundPicture, PICTURE_SOURCE_NAMES, PICTURE_SOURCES, type PictureResults, type PictureSource } from '~/shared/wallpapers'
import { BusyButton } from './Busy'
import { Glyph } from './Glyph'
import { Modal } from './Modal'
import { useToast } from './Toast'

/** Topics to start from: what is asked (the sources know English best) and what it is called here. */
const TOPICS = [
  ['', m.wallpaper_search_popular],
  ['mountains', m.wallpaper_search_mountains],
  ['sea', m.wallpaper_search_sea],
  ['forest', m.wallpaper_search_forest],
  ['city', m.wallpaper_search_city],
  ['night', m.wallpaper_search_night],
  ['space', m.wallpaper_search_space],
  ['minimal', m.wallpaper_search_minimal],
] as const

/** Looks for a wallpaper at the free sources on the internet. A click on a picture makes it the wallpaper. */
export function PictureSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [setting, setSetting] = useState(false)
  return (
    <Modal open={open} onClose={onClose} title={m.wallpaper_search_title()} wide busy={setting}>
      <Search onClose={onClose} onSetting={setSetting} />
    </Modal>
  )
}

interface Shown {
  source: PictureSource
  q: string
  page: number
  items: FoundPicture[]
  more: boolean
}

function Search({ onClose, onSetting }: { onClose: () => void; onSetting: (on: boolean) => void }) {
  const say = useToast()
  const [source, setSource] = useState<PictureSource>('wallhaven')
  const [words, setWords] = useState('')
  const [shown, setShown] = useState<Shown>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [chosen, setChosen] = useState<string>()
  const running = useRef<AbortController>(undefined)
  const moreButton = useRef<HTMLButtonElement>(undefined)

  /** Asks for a page; the answer to an earlier question no longer counts. */
  const look = useCallback(async (source: PictureSource, q: string, before?: Shown) => {
    running.current?.abort()
    const mine = new AbortController()
    running.current = mine
    setLoading(true)
    setError(undefined)
    if (!before) setShown(undefined)
    const page = before ? before.page + 1 : 1
    try {
      const r = await api<PictureResults>(`/api/wallpapers/search?${new URLSearchParams({ source, q, page: String(page) })}`, { method: 'GET', signal: mine.signal })
      if (mine.signal.aborted) return
      // pages can overlap when the source has got new pictures in between
      const had = new Set(before?.items.map((it) => it.id))
      setShown({ source, q, page, more: r.more, items: [...(before?.items ?? []), ...r.items.filter((it) => !had.has(it.id))] })
    } catch (e) {
      if (!mine.signal.aborted) setError((e as Error).message)
    }
    if (!mine.signal.aborted) setLoading(false)
  }, [])

  useEffect(() => {
    void look('wallhaven', '')
    return () => running.current?.abort()
  }, [look])

  // disabled while it loads, the button has lost the focus
  useEffect(() => {
    if (loading) return
    if (document.activeElement === document.body) moreButton.current?.focus({ preventScroll: true })
    moreButton.current = undefined
  }, [loading])

  const search = (e: FormEvent) => {
    e.preventDefault()
    void look(source, words)
  }
  const choose = async (it: FoundPicture) => {
    if (chosen) return
    setChosen(it.id)
    onSetting(true)
    try {
      await choosePicture(it)
      say(m.wallpaper_search_done())
      onSetting(false)
      onClose()
    } catch (e) {
      say((e as Error).message, 'bad')
      onSetting(false)
      setChosen(undefined)
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={m.wallpaper_search_source()}>
        {PICTURE_SOURCES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={source === s}
            className={`seg ${source === s ? 'on' : ''}`}
            disabled={!!chosen}
            onClick={() => {
              setSource(s)
              void look(s, words)
            }}
          >
            {PICTURE_SOURCE_NAMES[s]}
          </button>
        ))}
      </div>
      <form className="flex gap-2" onSubmit={search}>
        <input
          className="field min-w-0 grow"
          type="search"
          value={words}
          maxLength={100}
          aria-label={m.wallpaper_search_words()}
          placeholder={m.wallpaper_search_words()}
          onChange={(e) => setWords(e.target.value)}
        />
        <button type="submit" className="btn primary" disabled={!!chosen}>
          <Glyph name="search" size={14} strokeWidth={2} />
          {m.wallpaper_search_go()}
        </button>
      </form>
      <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0" aria-label={m.wallpaper_search_topics()} disabled={!!chosen}>
        {TOPICS.map(([q, label]) => (
          <button
            key={q}
            type="button"
            className={`btn sm ${words === q ? 'primary' : ''}`}
            aria-pressed={words === q}
            onClick={() => {
              setWords(q)
              void look(source, q)
            }}
          >
            {label()}
          </button>
        ))}
      </fieldset>
      <p className="m-0 text-[13px] text-muted">{m.wallpaper_search_hint()}</p>
      {loading && !shown && (
        <p className="m-0 flex items-center gap-2 text-muted" role="status">
          <span className="spinner" aria-hidden="true" />
          {m.wallpaper_search_loading()}
        </p>
      )}
      {shown?.items.length === 0 && <p className="m-0 text-muted">{m.wallpaper_search_none()}</p>}
      {!!shown?.items.length && (
        <ul className="pictures" aria-label={m.wallpaper_search_results()}>
          {shown.items.map((it) => (
            <li key={it.id}>
              <button
                type="button"
                className="picture"
                aria-disabled={!!chosen || undefined}
                aria-busy={chosen === it.id || undefined}
                aria-label={it.title}
                title={it.title}
                onClick={() => void choose(it)}
              >
                <img src={`/api/wallpapers/preview?${new URLSearchParams({ source: it.source, id: it.id })}`} alt="" loading="lazy" decoding="async" />
                {chosen === it.id && (
                  <span className="picture-busy" role="status">
                    <span className="spinner" aria-hidden="true" />
                    {m.wallpaper_search_setting()}
                  </span>
                )}
              </button>
              <a className="block truncate text-[12px] text-muted" href={it.page} target="_blank" rel="noreferrer">
                {[it.author ?? it.title, it.license, it.width ? `${it.width} × ${it.height}` : ''].filter(Boolean).join(' · ')}
              </a>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="notice m-0" role="alert">
          {error}
        </p>
      )}
      {shown?.more && (
        <BusyButton
          className="btn self-center"
          busy={loading}
          busyLabel={m.common_working()}
          disabled={!!chosen}
          onClick={(e) => {
            moreButton.current = e.currentTarget
            void look(shown.source, shown.q, shown)
          }}
        >
          {m.wallpaper_search_more()}
        </BusyButton>
      )}
    </>
  )
}
