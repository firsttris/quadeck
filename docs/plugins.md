---
description: >-
  Write a Quadeck plugin: a folder with plugin.json that puts your own widgets on the start page from a command or a URL.
---

# Plugins

A plugin adds widgets to the start page: the state of a UPS, the numbers of Pi-hole, anything a
program on the server or an address in the network can report as JSON. A plugin is a folder with a
`plugin.json`; no build step, no code in the browser.

## Where plugins live

Each plugin is a folder in `/var/lib/quadeck/plugins/` (with another data directory:
`<data dir>/plugins`, or `QUADECK_PLUGINS_DIR`). The folder name is lower case letters, digits,
`.`, `-` or `_`.

A new plugin is **off**. *Settings › Plugins* lists every plugin with what each of its widgets
reads or runs; switching one on needs Quadeck unlocked, like any other change to the server. On the
start page, *Customize › Add widget › Plugin* places a widget of a plugin that is on.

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

| Key | Meaning |
|---|---|
| `name`, `version`, `description` | shown in *Settings › Plugins* |
| `widgets[].id` | lower case letters, digits, `-`, `_`; unique within the plugin |
| `widgets[].title` | the widget's heading (default: the plugin's name) |
| `widgets[].source` | where the data comes from, see below; `every` is the interval (`30s`, `5m`, `1h`; at least 10 s, default 60 s) |
| `widgets[].view` | `stats` (default): single values · `list`: a list |
| `fields[]` (stats) | `label`, `value` (a JSON path), `format` (`text`, `number`, `percent`, `bytes`), `unit`, `meter` (a bar: a share from 0 to 1, or 0 to 100 with `percent`) |
| `list` (list) | `items` (path to an array), `label` and `value` (paths inside each item), `format`, `max` (default 8, at most 50) |

JSON paths start at `$`: `$.queries.total`, `$.disks[0].temp`.

## Sources

| Source | What happens |
|---|---|
| `{ "http": "https://…" }` | the server fetches the address (GET, 10 s timeout) and reads the answer as JSON |
| `{ "file": "status.json" }` | the server reads a JSON file inside the plugin folder |
| `{ "exec": "status.sh" }` | the server runs a program inside the plugin folder (working directory: the folder, 10 s timeout) and reads what it prints as JSON |

Paths for `file` and `exec` stay inside the plugin folder: no absolute paths, no `..`, no hidden
files; links that point outside are refused.

## Safety

- Plugins run on the server; the browser only gets the finished values and draws them with
  Quadeck's own components. A plugin cannot run code in the page or use your session.
- `exec` runs as Quadeck's web user (the normal install) and never as root: when Quadeck itself
  runs as root, script widgets refuse to run.
- The server keeps the last answer for the widget's interval, so several open browsers do not ask
  more often.
