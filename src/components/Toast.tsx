import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react'

const Ctx = createContext<(msg: string, tone?: 'ok' | 'bad') => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'bad' } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const say = useCallback((msg: string, tone: 'ok' | 'bad' = 'ok') => {
    setToast({ msg, tone })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), tone === 'bad' ? 6000 : 3000)
  }, [])
  return (
    <Ctx.Provider value={say}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-[calc(var(--toast-bottom,100px)+env(safe-area-inset-bottom,0px))] left-1/2 z-30 -translate-x-1/2">
        {toast && (
          <div
            className="rounded-[10px] px-[18px] py-[10px] text-[13px] font-medium shadow-[0_10px_30px_rgba(0,0,0,.4)]"
            style={
              toast.tone === 'bad'
                ? { background: 'color-mix(in srgb, var(--color-bad) 18%, var(--color-panel))', color: 'var(--color-bad-fg)', border: '1px solid var(--color-bad-edge)' }
                : { background: 'var(--color-fg)', color: 'var(--color-bg)' }
            }
          >
            {toast.msg}
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)
