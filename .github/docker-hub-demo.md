# Quadeck demo

[Quadeck](https://github.com/firsttris/quadeck) is a web interface for a server with Podman Quadlets and
systemd: containers, updates, disks, backups, shares and network in one place.

This image is **the demo**: a made-up server to click through. It sees nothing of your machine and needs
no rights.

```bash
docker run --rm -p 8484:8484 tristanteu/quadeck-demo
```

The log shows the link to open. Choose any password there; the same one unlocks changes.

![Quadeck start page](https://raw.githubusercontent.com/firsttris/quadeck/main/docs/screenshot-dashboard.png)

To manage a real server, install Quadeck on the host:
[Installation](https://firsttris.github.io/quadeck/installation.html).

Tags: `latest`, the version (`x.y.z`), `next` for pre-releases. For amd64 and arm64, also on
`ghcr.io/firsttris/quadeck-demo`.
