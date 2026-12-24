// The browser and system behind a user agent, for the list of sessions. A guess is enough: it only
// has to help recognise one's own devices.

const first = (ua: string, list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1]

export function deviceName(ua: string | null): string | undefined {
  if (!ua) return undefined
  // the order matters: Edge and Opera also say Chrome, Chrome also says Safari, Android also says Linux
  const browser = first(ua, [
    [/Edg/, 'Edge'],
    [/OPR\//, 'Opera'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
    [/^curl/, 'curl'],
  ])
  const system = first(ua, [
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Macintosh/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ])
  return [browser, system].filter(Boolean).join(' · ') || undefined
}
