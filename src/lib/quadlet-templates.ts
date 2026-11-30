import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import type { QuadletType } from '~/shared/quadlets'

export interface Template {
  id: string
  label: string
  type: QuadletType
  content: (name: string) => string
}

/** Starting points for new Quadlet files (a function: labels follow the viewer's language). */
export const templates = (): Template[] => [
  {
    id: 'web',
    label: msg(m.quadlets_template_webService),
    type: 'container',
    content: (n) => `[Unit]
Description=${n}
After=network-online.target

[Container]
Image=docker.io/library/nginx:latest
ContainerName=${n}
AutoUpdate=registry
PublishPort=8080:80
Volume=/srv/${n}:/usr/share/nginx/html:Z
Environment=TZ=Europe/Berlin

[Service]
Restart=always
TimeoutStartSec=900

[Install]
WantedBy=multi-user.target
`,
  },
  {
    id: 'postgres',
    label: msg(m.quadlets_template_postgres),
    type: 'container',
    content: (n) => `[Unit]
Description=${n} (PostgreSQL)

[Container]
Image=docker.io/library/postgres:16
ContainerName=${n}
AutoUpdate=registry
Volume=/srv/${n}/data:/var/lib/postgresql/data:Z
Environment=POSTGRES_USER=app
Environment=POSTGRES_DB=app
# Better keep the password in a Podman secret: Secret=${n}-password,type=env,target=POSTGRES_PASSWORD
Environment=POSTGRES_PASSWORD=change-me
HealthCmd=pg_isready -U app
HealthInterval=30s

[Service]
Restart=always

[Install]
WantedBy=multi-user.target
`,
  },
  {
    id: 'container',
    label: msg(m.quadlets_template_empty),
    type: 'container',
    content: (n) => `[Unit]
Description=${n}

[Container]
Image=
ContainerName=${n}

[Service]
Restart=always

[Install]
WantedBy=multi-user.target
`,
  },
  { id: 'network', label: msg(m.network_title), type: 'network', content: (n) => `[Network]\nNetworkName=${n}\n` },
  { id: 'volume', label: 'Volume', type: 'volume', content: (n) => `[Volume]\nVolumeName=${n}\n` },
  { id: 'pod', label: 'Pod', type: 'pod', content: (n) => `[Pod]\nPodName=${n}\nPublishPort=8080:80\n\n[Install]\nWantedBy=multi-user.target\n` },
  {
    id: 'build',
    label: msg(m.quadlets_template_build),
    type: 'build',
    content: (n) => `# Builds localhost/${n}:latest from /srv/${n}/Containerfile.
# Rebuild on the service page with "Rebuild …"; a container uses it with Image=${n}.build
[Build]
ImageTag=localhost/${n}:latest
SetWorkingDirectory=/srv/${n}
File=Containerfile
`,
  },
  {
    id: 'from-build',
    label: msg(m.quadlets_template_fromBuild),
    type: 'container',
    content: (n) => `[Unit]
Description=${n}

[Container]
# The image of ${n}.build; it is built before the container starts.
Image=${n}.build
ContainerName=${n}
# podman auto-update restarts the container when the image was rebuilt
AutoUpdate=local

[Service]
Restart=always

[Install]
WantedBy=multi-user.target
`,
  },
]
