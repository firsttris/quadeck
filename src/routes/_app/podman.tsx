import { createFileRoute } from '@tanstack/react-router'
import { PageTabs } from '~/components/PageTabs'
import { PodmanSecretsCard } from '~/components/PodmanSecrets'
import { PodmanSettingsView } from '~/components/PodmanSettings'
import { PodmanStorageCard } from '~/components/PodmanStorage'
import { m } from '~/paraglide/messages'

type Tab = 'storage' | 'secrets' | 'settings'

export const Route = createFileRoute('/_app/podman')({
  validateSearch: (s: Record<string, unknown>): { tab?: Exclude<Tab, 'storage'> } => ({ tab: s.tab === 'secrets' || s.tab === 'settings' ? s.tab : undefined }),
  head: () => ({ meta: [{ title: 'Podman · Quadeck' }] }),
  component: PodmanPage,
})

/** What all containers share: images and volumes, secrets, auto-update and Podman's own configuration. Single containers are under Services. */
function PodmanPage() {
  const tab: Tab = Route.useSearch().tab ?? 'storage'
  return (
    <>
      <h1 className="sr-only">Podman</h1>
      <PageTabs
        label={m.podman_page_tabs()}
        current={tab}
        tabs={[
          { key: 'storage', label: m.podman_page_storage(), link: { to: '/podman', search: {} } },
          { key: 'secrets', label: m.podman_page_secrets(), link: { to: '/podman', search: { tab: 'secrets' } } },
          { key: 'settings', label: m.podman_page_settings(), link: { to: '/podman', search: { tab: 'settings' } } },
        ]}
      />
      {tab === 'storage' ? <PodmanStorageCard /> : tab === 'secrets' ? <PodmanSecretsCard /> : <PodmanSettingsView />}
    </>
  )
}
