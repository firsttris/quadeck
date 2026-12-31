---
title: Weboberfläche für Podman Quadlets und systemd auf deinem Heimserver
description: >-
  Quadeck ist Dashboard und Serverkonsole für einen Podman-Heimserver: Container, Quadlets, systemd, Updates,
  Festplatten, Backups, Freigaben, SSH und Netzwerk an einem Ort. Ein Binary auf dem Host.
hide:
  - navigation
  - toc
---

<div class="showcase-hero" markdown>

<p class="showcase-kicker">Podman Quadlets und systemd, selbst gehostet</p>

# Ein Desktop für deinen Server { #a-desktop-for-your-server }

<p class="showcase-claim">Verwalte Container, Updates, Festplatten, Backups und dein Netzwerk im Browser. Aufgebaut auf
Podman Quadlets und systemd, auf der Linux-Distribution, die du schon nutzt.</p>

[Loslegen](../installation.md){ .md-button .md-button--primary } [Quellcode auf GitHub](https://github.com/firsttris/quadeck){ .md-button }

<p class="showcase-hinweis" markdown>Open Source, ein Binary auf dem Host. [Alle Seiten auf einen Blick](overview.md)</p>

</div>

<div class="showcase-shot showcase-shot--hero" markdown>
![Startseite von Quadeck: die über Caddy und Quadlets gefundenen Apps auf dem Hintergrundbild, Anzeigen für CPU, RAM, Temperatur und Netzwerk mit Verlauf, die Widgets Updates und Backups, das Dock mit Quadecks eigenen Apps](../screenshot-dashboard.png){ width="1440" height="900" }
</div>

<div class="showcase-center" markdown>

## Apps, Widgets und ein Dock { #apps-widgets-and-a-dock }

<p class="showcase-claim" markdown>Deine Apps als Symbole auf der Startseite, Widgets für Last, Updates und Backups und ein Dock mit
Quadecks eigenen Apps. Ordne alles an, wie du magst; auf dem Handy wird daraus ein Home-Bildschirm. [Startseite und Apps](../dashboard.md)</p>

</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Dienste</span>

## Alles, was systemd ausführt, in einer Liste { #everything-systemd-runs-in-one-list }

Quadlet-Units mit ihrem Container, gewöhnliche Dienste, geplante Aufgaben und Container ohne Unit, mit Status,
Arbeitsspeicher und CPU. Je Dienst eine Seite mit Konfiguration, Protokoll und Auslastung über 30 Tage. Der
Healthcheck eines Containers erscheint unter dem Namen des Containers, nicht als Hash.

[Units und Quadlets](../quadlets.md)
</div>
<div class="showcase-shot" markdown>
![Dienste in Quadeck: Container aus Quadlets, Systemdienste und geplante Aufgaben, mit Autostart, Status, CPU und RAM](../screenshot-services.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Quadlet-Editor</span>

## Von Podman geprüft, bevor gespeichert wird { #checked-by-podman-before-it-is-saved }

Formular und Text auf derselben Datei, jede Änderung läuft durch Podmans eigenen Quadlet-Generator, dazu ein Verlauf
jeder Datei, Vorlagen und ein Import von `docker-compose.yml`. Jede andere Unit bearbeitest du über Overrides, die vor
dem Speichern geprüft werden.

[Quadlet-Editor](../quadlets.md#quadlet-editor)
</div>
<div class="showcase-shot" markdown>
![Quadlet-Editor in Quadeck: jellyfin.container als Formular mit Image, Ports, Volumes und Umgebung](../screenshot-quadlets.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Updates</span>

## Pakete und Images als Live-Aufgaben { #packages-and-images-as-live-jobs }

pacman mit AUR, apt, dnf, zypper, apk, rpm-ostree und Container-Images, mit Hinweis auf einen nötigen Neustart und den
Arch-News. Einmal in einen anderen Eintrag starten, systemd-boot-Einträge bearbeiten, jeder Kernel-Parameter erklärt.

[Updates und Pakete](../updates.md)
</div>
<div class="showcase-shot" markdown>
![Updates in Quadeck: Arch-News, Updates aus pacman und AUR mit Neustart-Hinweis, Container-Images](../screenshot-system.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Festplatten</span>

## SMART in klaren Worten { #smart-in-plain-words }

Ein Urteil und ein Rat je Festplatte mit einem Jahr Verlauf, Standby-Zeit und Anläufen, Belegung mit 30-Tage-Trend und
eine Warnung, bevor eine Platte voll ist. Ein fstab-Editor, der jede Änderung prüft, und ein Dateimanager mit zwei
Spalten.

[Festplatten und Dateien](../disks.md)
</div>
<div class="showcase-shot" markdown>
![Festplatten in Quadeck: SMART-Urteil und Rat je Platte](../screenshot-disks.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Backups</span>

## restic, ohne Kommandozeile { #restic-without-the-command-line }

Auf eine zweite Platte, ein NAS, B2/S3 oder einen REST-Server, mit einer Aufbewahrung, die du danach wählst, wie weit du
zurückwillst, und Snapshots zum Durchsehen und Wiederherstellen. Deine anderen Linux-Rechner sichern auf den Server, mit
einer Warnung, wenn einer zurückfällt.

[Backups](../backups.md)
</div>
<div class="showcase-shot" markdown>
![Backups in Quadeck: letzter und nächster Lauf, Größe und Ziel des Repositorys, was mit welchen Ausnahmen gesichert wird, die letzten Läufe und die Snapshots](../screenshot-backups.png){ width="1440" height="1835" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Netzwerk</span>

## Domains für deine Apps in einem Dialog { #domains-for-your-apps-in-a-dialog }

Caddy-Domains mit ihren Optionen, Schnittstellen, Geräte im LAN mit Wake-on-LAN, Ports mit dem Container dahinter und
die Firewall. Ein Speedtest von deinem Gerät aus und ins Internet, auf Wunsch täglich.

[Netzwerk](../network.md)
</div>
<div class="showcase-shot" markdown>
![Reverse Proxy in Quadeck: Caddy-Domains und ihre Ziele](../screenshot-proxy.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Benachrichtigungen</span>

## Eine Nachricht, wenn etwas ausfällt { #a-message-when-something-fails }

ntfy, Gotify, Telegram, E-Mail oder Webhook, wenn ein Dienst ausfällt, eine Platte vollläuft, ein Backup zu alt ist, das
Internet langsam ist oder Updates warten. Jedes Problem einmal, dann eine Entwarnung, in der Sprache, in der du Quadeck
nutzt.

[Benachrichtigungen](../notifications.md)
</div>
<div class="showcase-shot" markdown>
![Benachrichtigungen in Quadeck: Kanäle und die Regeln für ausgefallene Dienste, nicht erreichbare Webdienste, ungesunde Container, SMART, volle Platten, langsames Internet und Backups](../screenshot-notifications.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-center" markdown>

<span class="showcase-kicker">Läuft auf</span>

## Auf der Distribution, die du schon hast { #on-the-distribution-you-already-have }

</div>

<div class="showcase-cards" markdown>
<div markdown>
**Arch Linux**

Alles, inklusive Kernel-Verwaltung; auch Manjaro und EndeavourOS.
[Läuft auf](../installation.md#feature-matrix)
</div>
<div markdown>
**Fedora und RHEL**

Fedora, RHEL, AlmaLinux und Rocky ab 9.2; Fedora Atomic mit rpm-ostree.
[Läuft auf](../installation.md#feature-matrix)
</div>
<div markdown>
**Debian und Ubuntu**

Debian ab 13 und Ubuntu ab 24.04; auch ein 64-Bit-Raspberry-Pi.
[Läuft auf](../installation.md#feature-matrix)
</div>
<div markdown>
**openSUSE**

Tumbleweed sowie MicroOS oder Aeon über `transactional-update`.
[Läuft auf](../installation.md#feature-matrix)
</div>
</div>

<div class="showcase-center" markdown>

## Warum Quadeck? { #why-quadeck }

<p class="showcase-claim">Podman Quadlets sind ein sauberer Weg, Container auf einem Server zu betreiben. Quadeck gibt ihnen
eine Oberfläche, und dem Rest des Servers auch.</p>

</div>

<div class="showcase-cards showcase-cards--sechs" markdown>
<div markdown>
**Darunter normales Linux**

Änderungen landen in den üblichen Units und Konfigurationsdateien, deine Container und Dienste laufen also auch ohne
Quadeck weiter.
</div>
<div markdown>
**Getrennte Rechte**

Eine Web-App ohne Rechte und ein kleiner Root-Helfer; jede Änderung braucht das Passwort eines Linux-Administrators.
[Sicherheit](../security.md)
</div>
<div markdown>
**Ein Binary**

Zwei systemd-Dienste auf dem Host, x64 oder arm64, glibc oder musl. Kein Container, keine Socket-Mounts.
</div>
<div markdown>
**Findet deine Apps selbst**

Dienste, ihre Adressen und Symbole kommen aus Caddy, Podman und den Quadlet-Dateien.
</div>
<div markdown>
**Englisch und Deutsch**

Oberfläche und Benachrichtigungen in beiden, fünf Farbschemata, auf dem Handy installierbar.
</div>
<div markdown>
**Open Source**

AGPL-3.0; Issues und Pull Requests sind willkommen. [Entwicklung](../development.md)
</div>
</div>

<div class="showcase-hero" markdown>

## Dein Server. <span class="showcase-akzent">Auf deinem Desktop.</span> { #your-server-on-your-desktop }

<p class="showcase-claim">Installiere mit einem Skript, öffne dann den angezeigten Link und lege dein Admin-Passwort fest:</p>

```bash
sudo systemctl enable --now podman.socket
curl -fsSL https://raw.githubusercontent.com/firsttris/quadeck/main/install.sh | sudo sh
```

[Installieren](../installation.md){ .md-button .md-button--primary } [Quellcode auf GitHub](https://github.com/firsttris/quadeck){ .md-button }

</div>
