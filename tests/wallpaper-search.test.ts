import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'quadeck-pictures-'))
process.env.QUADECK_DATA_DIR = dir
const { choosePicture, forgetCredit, isPublic, parseCommons, parseOpenverse, parseWallhaven, plain, previewResponse, searchPictures, searchUrl, wallpaperCredit } = await import(
  '~/server/wallpaper-search'
)

const fixture = (name: string) => JSON.parse(readFileSync(`fixtures/demo/wallpapers/${name}.json`, 'utf8'))
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
let asked: string[] = []
const answering = (answer: () => Response) => async (url: string) => {
  asked.push(url)
  return answer()
}
beforeEach(() => {
  asked = []
})

describe('what the sources answer', () => {
  it('Wallhaven: safe pictures of a size that can be stored', () => {
    const body = fixture('wallhaven')
    const [first] = body.data
    body.data.push({ ...first, id: 'nsfw', purity: 'nsfw' }, { ...first, id: 'huge', file_size: 13 * 1024 * 1024 }, { ...first, id: 'inside', path: 'https://router.lan/x.jpg' }, null)
    const { items, more } = parseWallhaven(body)
    expect(items.map((it) => it.id)).toEqual(['demo1a', 'demo2b', 'demo3c', 'demo4d', 'demo5e', 'demo6f'])
    expect(items[0]).toMatchObject({ width: 3840, height: 2160, page: 'https://wallhaven.cc/w/demo1a' })
    expect(more).toBe(false)
    expect(parseWallhaven({ data: [], meta: { current_page: 1, last_page: 3 } }).more).toBe(true)
  })

  it('Openverse: with author and license, at most as many pages as it gives without an account', () => {
    const body = fixture('openverse')
    expect(parseOpenverse(body, 1).items[0]).toMatchObject({ title: 'Mountain lake', author: 'Demo Photographer', license: 'CC BY 2.0' })
    body.results[0] = { ...body.results[0], license: 'cc0', license_version: '1.0', title: null }
    expect(parseOpenverse(body, 1).items[0]).toMatchObject({ title: 'Openverse', license: 'CC0' })
    expect(parseOpenverse({ ...body, page_count: 500 }, 11).more).toBe(true)
    expect(parseOpenverse({ ...body, page_count: 500 }, 12).more).toBe(false)
  })

  it('Commons: in the order of the search, a copy instead of a huge original, no scalable drawings', () => {
    const body = fixture('commons')
    body.query.pages.reverse()
    const info = body.query.pages[0].imageinfo[0]
    body.query.pages.push(
      { ...body.query.pages[0], pageid: 7, index: 7, imageinfo: [{ ...info, mime: 'image/svg+xml' }] },
      { ...body.query.pages[0], pageid: 8, index: 8, imageinfo: [{ ...info, width: 3000, height: 2000, size: 1000 }] },
      { ...body.query.pages[0], pageid: 9, index: 9, imageinfo: [{ ...info, width: 3000, height: 4000 }] },
    )
    const { items, more } = parseCommons(body)
    expect(items.map((it) => it.id)).toEqual(['101', '102', '103', '8'])
    expect(items[0]).toMatchObject({
      title: 'Alpine valley',
      author: 'Demo & Co',
      license: 'CC BY-SA 4.0',
      full: 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/Demo_1.jpg/3840px-Demo_1.jpg',
    })
    expect(items[3]!.full).toBe(info.url)
    expect(more).toBe(false)
    expect(parseCommons({ ...body, continue: { gsroffset: 24 } }).more).toBe(true)
  })

  it('anything unexpected is no result, not a crash', () => {
    for (const body of [null, undefined, {}, [], 'x', { data: {}, results: 5, query: { pages: [{}] } }]) {
      expect(parseWallhaven(body).items).toEqual([])
      expect(parseOpenverse(body, 1).items).toEqual([])
      expect(parseCommons(body).items).toEqual([])
    }
  })

  it('HTML becomes text', () => {
    expect(plain('<a href="x">A &amp; B</a> &#39;C&#x27; <b>&unknown;</b>')).toBe("A & B 'C' &unknown;")
    expect(plain('<br>')).toBeUndefined()
  })

  it('only addresses on the public internet', () => {
    for (const ok of ['https://live.staticflickr.com/1/2.jpg', 'https://a.b.co.uk/']) expect(isPublic(ok), ok).toBe(true)
    for (const no of [
      'http://example.com/',
      'https://127.0.0.1/',
      'https://[::1]/',
      'https://localhost/',
      'https://nas.local/',
      'https://x.internal/',
      'https://example.com:8443/',
      'https://u:p@example.com/',
      'file:///etc/passwd',
      '',
      undefined,
    ])
      expect(isPublic(no), String(no)).toBe(false)
  })
})

describe('searching and choosing', () => {
  it('asks for safe landscape pictures; the words stay words', () => {
    const wh = new URL(searchUrl('wallhaven', 'sea&purity=111', 2)).searchParams
    expect([wh.get('q'), wh.getAll('purity'), wh.get('page')]).toEqual(['sea&purity=111', ['100'], '2'])
    expect(new URL(searchUrl('wallhaven', '', 1)).searchParams.get('sorting')).toBe('toplist')
    expect(new URL(searchUrl('openverse', '', 1)).searchParams.get('q')).toBe('landscape')
    expect(new URL(searchUrl('commons', 'sea', 3)).searchParams.get('gsroffset')).toBe('48')
  })

  it('the same search is asked once, and the addresses stay on the server', async () => {
    const get = answering(() => Response.json(fixture('openverse')))
    const first = await searchPictures('openverse', ' Lake  view ', 1, get)
    expect(await searchPictures('openverse', 'lake view', 1, get)).toEqual(first)
    expect(asked).toHaveLength(1)
    expect(first.items).toHaveLength(4)
    expect(JSON.stringify(first)).not.toMatch(/staticflickr|thumb/)
  })

  it('a refusal is not kept: the next search asks again', async () => {
    const refusing = answering(() => new Response('', { status: 429 }))
    await expect(searchPictures('commons', 'limit', 1, refusing)).rejects.toThrow('Wikimedia Commons')
    await expect(searchPictures('commons', 'limit', 1, refusing)).rejects.not.toThrow('Openverse')
    await expect(
      searchPictures(
        'openverse',
        'limit',
        1,
        answering(() => new Response('', { status: 429 })),
      ),
    ).rejects.toMatchObject({ status: 503 })
    await expect(
      searchPictures(
        'openverse',
        'limit',
        1,
        answering(() => new Response('<html>')),
      ),
    ).rejects.toMatchObject({ status: 502 })
    await expect(searchPictures('openverse', 'limit', 1, () => Promise.reject(new Error('offline')))).rejects.toMatchObject({ status: 502 })
    expect(
      (
        await searchPictures(
          'openverse',
          'limit',
          1,
          answering(() => Response.json(fixture('openverse'))),
        )
      ).items,
    ).toHaveLength(4)
  })

  it('a found picture is stored with who made it; nothing else can be fetched', async () => {
    await searchPictures(
      'commons',
      'valley',
      1,
      answering(() => Response.json(fixture('commons'))),
    )
    asked = []
    const get = answering(() => new Response(JPEG))
    expect((await previewResponse('commons', '101', get)).headers.get('content-type')).toBe('image/jpeg')
    await choosePicture('commons', '101', get)
    expect(asked).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/Demo_1.jpg/500px-Demo_1.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/Demo_1.jpg/3840px-Demo_1.jpg',
    ])
    expect(new Uint8Array(readFileSync(join(dir, 'wallpaper')))).toEqual(JPEG)
    expect(wallpaperCredit()).toMatchObject({ source: 'commons', title: 'Alpine valley', author: 'Demo & Co' })

    asked = []
    await expect(choosePicture('commons', 'https://router.lan/', get)).rejects.toMatchObject({ status: 404 })
    await expect(choosePicture('wallhaven', '101', get)).rejects.toMatchObject({ status: 404 })
    expect(asked).toEqual([])
  })

  it('what is no picture, or too big, leaves the wallpaper and its author alone', async () => {
    await searchPictures(
      'commons',
      'valley',
      1,
      answering(() => Response.json(fixture('commons'))),
    )
    await choosePicture(
      'commons',
      '101',
      answering(() => new Response(JPEG)),
    )
    await expect(
      choosePicture(
        'commons',
        '102',
        answering(() => new Response('<svg/>')),
      ),
    ).rejects.toMatchObject({ status: 502 })
    await expect(
      choosePicture(
        'commons',
        '102',
        answering(() => new Response(JPEG, { headers: { 'content-length': String(99 * 1024 * 1024) } })),
      ),
    ).rejects.toMatchObject({ status: 413 })
    expect(new Uint8Array(readFileSync(join(dir, 'wallpaper')))).toEqual(JPEG)
    expect(wallpaperCredit()?.title).toBe('Alpine valley')
    forgetCredit()
    expect(wallpaperCredit()).toBeUndefined()
  })
})

const raw = (name: string) => JSON.stringify(fixture(name))
describe('refusals', () => {
  it('Commons reports its errors with status 200: they are a refusal, not "nothing found" for a day', async () => {
    const refused = async () => Response.json({ error: { code: 'ratelimited', info: "You've exceeded your rate limit." } })
    await expect(searchPictures('commons', 'refused', 1, refused)).rejects.toMatchObject({ status: 502 })
    expect((await searchPictures('commons', 'refused', 1, async () => new Response(raw('commons')))).items).toHaveLength(3)
  })

  it('a picture host that refuses is not the end of the searches of the day at Openverse', async () => {
    const { items } = await searchPictures('openverse', 'host', 1, async () => new Response(raw('openverse')))
    const refusal = await choosePicture('openverse', items[0]!.id, async () => new Response('', { status: 429 })).catch((e: Error) => e.message)
    expect(refusal).not.toMatch(/zehn Suchen|ten searches/)
  })

  it('lines of an author stay separate words', () => {
    expect(plain('Jane Doe<br>Berlin')).toBe('Jane Doe Berlin')
  })
})
