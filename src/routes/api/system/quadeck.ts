import { createFileRoute } from '@tanstack/react-router'
import { authed } from '~/server/http'
import { releaseChecker } from '~/server/update'

// Quadeck itself: running version and newest release (checked at most hourly). POST: check now.
export const Route = createFileRoute('/api/system/quadeck')({
  server: {
    handlers: {
      GET: authed(async () => Response.json(await releaseChecker().report(false))),
      POST: authed(async () => Response.json(await releaseChecker().report(true))),
    },
  },
})
