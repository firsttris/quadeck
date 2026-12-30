---
description: >-
  Write a Quadeck plugin: a folder with plugin.json that puts your own widgets on the start page from a command or a URL.
---

# Plugins

Put your own widgets on the start page: the state of a UPS, the numbers of Pi-hole, anything a
program on the server or a network address reports as JSON. A plugin is a folder with a
`plugin.json`; no build step, no code in the browser.

## Where plugins live

One folder per plugin in `/var/lib/quadeck/plugins/` (with another data directory:
`<data dir>/plugins`, or set `QUADECK_PLUGINS_DIR`). Folder names use lower case letters, digits,
`.`, `-` or `_`.

1. Put the folder there.
2. Switch it on in *Settings › Plugins*. A new plugin is **off**; the page lists what each widget
   reads or runs, and switching on needs Quadeck unlocked.
3. On the start page, add it with *Customize › Add widget › Plugin*.

## plugin.json

```json
{
  "name": "UPS",
  "version": "1.0.0",
  "description": "State of the UPS from apcupsd.",
  "widgets": [
    {
      "id": "status",
      "title": "UPS",
      "source": { "exec": "status.sh", "every": "60s" },
      "view": "stats",
      "fields": [
        { "label": "Status", "value": "$.status" },
        { "label": "Battery", "value": "$.battery.charge", "format": "percent", "meter": true },
        { "label": "Runtime", "value": "$.battery.runtime_min", "format": "number", "unit": "min" }
      ]
    }
  ]
}
```

Up to 20 widgets per plugin.

| Key | Meaning |
|---|---|
| `name`, `version`, `description` | shown in *Settings › Plugins* |
| `widgets[].id` | lower case letters, digits, `-`, `_`; unique within the plugin |
| `widgets[].title` | the widget's heading (default: the plugin's name) |
| `widgets[].source` | where the data comes from, see below; `every` is the interval (`30s`, `5m`, `1h`; at least 10 s, default 60 s) |
| `widgets[].view` | `stats` (default): single values · `list`: a list |
| `fields[]` (stats) | 1 to 12; `label`, `value` (a JSON path), `format` (`text`, `number`, `percent`, `bytes`), `unit`, `meter` (a bar: a share from 0 to 1, or 0 to 100 with `percent`) |
| `list` (list) | `items` (path to an array), `label` and `value` (paths inside each item), `format`, `max` (default 8, at most 50) |

JSON paths start at `$`: `$.queries.total`, `$.disks[0].temp`.

## Sources

| Source | What happens |
|---|---|
| `{ "http": "https://…" }` | the server fetches the address (GET, 10 s timeout) and reads the answer as JSON |
| `{ "file": "status.json" }` | the server reads a JSON file inside the plugin folder |
| `{ "exec": "status.sh" }` | the server runs a program inside the plugin folder (working directory: the folder, 10 s timeout) and reads what it prints as JSON |

- `file` and `exec` paths stay inside the plugin folder: no absolute paths, no `..`, no hidden
  files; links that point outside are refused.
- An answer may be at most 512 KiB; `http` redirects are not followed.

## Safety

- Plugins run on the server; the browser only draws the finished values. A plugin cannot run code in
  the page or use your session.
- A widget's source is asked at most once per interval, however many browsers are open.
- `exec` runs as Quadeck's web user and never as root: if Quadeck itself runs as root, script widgets
  refuse to run.
