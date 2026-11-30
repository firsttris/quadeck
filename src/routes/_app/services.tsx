import { createFileRoute, redirect } from '@tanstack/react-router'

// The apps used to have a page of their own next to the overview; they live on the start page now.
export const Route = createFileRoute('/_app/services')({
  beforeLoad: () => {
    throw redirect({ to: '/' })
  },
})
