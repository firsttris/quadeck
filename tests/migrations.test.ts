import { Database } from 'bun:sqlite'
import { expect, it } from 'vitest'
import { migrate } from '~/server/db'

it('heights of groups from before they counted become automatic, once; everything else stays', () => {
  const sqlite = new Database(':memory:')
  migrate(sqlite)
  const add = (bp: string, id: string) => sqlite.run('INSERT INTO layouts (breakpoint, widget_id, x, y, w, h) VALUES (?, ?, 1, 2, 3, 14)', [bp, id])
  const rows = () => sqlite.query<{ widget_id: string; w: number; h: number }, []>('SELECT widget_id, w, h FROM layouts ORDER BY widget_id').all()
  // an installation from before
  sqlite.run("DELETE FROM __quadeck_migrations WHERE tag = '0003_group-heights'")
  add('page|lg', 'group:Media')
  add('page|lg', 'storage')
  add('tiles|md', 'ct:jellyfin')
  migrate(sqlite)
  const after = [
    { widget_id: 'ct:jellyfin', w: 3, h: 14 },
    { widget_id: 'group:Media', w: 3, h: 0 },
    { widget_id: 'storage', w: 3, h: 14 },
  ]
  expect(rows()).toEqual(after)
  add('page|xl', 'group:Pulled')
  migrate(sqlite)
  expect(rows().find((r) => r.widget_id === 'group:Pulled')!.h).toBe(14)
})
