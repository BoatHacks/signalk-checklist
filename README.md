# signalk-checklist

A SignalK plugin + webapp for generic, user-defined checklists (pre-departure,
maintenance, docking procedures, or anything else you define yourself).

<p>
  <img src="docs/screenshots/checklist-light.png" width="320" alt="Checklist mode, light theme" />
  <img src="docs/screenshots/checklist-dark.png" width="320" alt="Checklist mode, dark theme" />
  <img src="docs/screenshots/edit-light.png" width="320" alt="Edit mode, light theme" />
  <img src="docs/screenshots/edit-dark.png" width="320" alt="Edit mode, dark theme" />
</p>

## Features

- Multiple named checklists, each with ordered items and optional section
  headers for grouping.
- Touch-friendly run mode: tap to check items off (they stay in place,
  dimmed/struck-through), progress counter, manual reset button.
- Full list editing (create/rename/reorder/delete lists and items) directly
  in the webapp — no need to touch the SignalK admin plugin config.
- Live sync across every open device/tab via SignalK's own delta/WebSocket
  stream — no separate sync server.
- Keeps working when the server connection drops: run-state changes are
  stored in the browser and synced on reconnect (see below).
- Import/export individual checklists as JSON files.
- Optional plugin setting to also publish checklist summaries
  (checked/total counts, complete flag) onto the wider SignalK data tree for
  other plugins or automations to react to.

## Data model

Each checklist is stored as its own JSON file. A checklist has a name and an
ordered list of items, where each item is either:

- `{ type: 'item', label, checked }` — a checkable item
- `{ type: 'section', label }` — a section header/divider (not checkable)

## Storage & persistence

Lists are persisted server-side by the plugin (one JSON file per list, using
atomic write-then-rename), not in browser storage — so checklist state is
available from any device on the boat and survives a browser reset or a
SignalK restart.

## Access levels

With SignalK security enabled (signalk-server 2.38 or newer):

| Level | Can |
|---|---|
| read only | view lists and history, export Markdown and JSON |
| read/write | also check items, enter values, reset, sync, dismiss review marks |
| admin | also create, edit, duplicate, delete and import lists, and use action buttons |

If the server allows read-only access without login, anyone on the network
can read the checklists and their history. Older servers limit every route
to admins.

## Offline use

While the server is unreachable, an open page can still run lists: check
items, enter values and reset. Editing, creating, duplicating, history,
export and action buttons are disabled. Changes are kept in the browser's
localStorage and sent when the server is reachable again.

There is no service worker, so the page itself cannot be loaded or reloaded
while offline. Unsent changes survive a reload once the server is back.

On sync the offline device's run state replaces the server's for that list.
An item is marked for review when this takes it from checked to unchecked,
or when it was changed on the server in the meantime and the two disagree.
Checking, unchecking, resetting or "Dismiss" clears the mark. A list is not
archived to history while any item is marked, and a run completed offline is
dated when it syncs.

## Live sync

The plugin always publishes the full state of a checklist under
`checklists.<id>.state` as a SignalK delta whenever it changes. The webapp
subscribes to this via SignalK's `/signalk/v1/stream` WebSocket, so every
open client sees changes immediately. This always happens, independent of
the optional "publish summary" plugin setting described below.

## Plugin configuration

- **Publish checklist summary** (off by default): when enabled, also
  publishes lightweight numeric paths per list —
  `checklists.<id>.checkedCount`, `checklists.<id>.totalCount`, and
  `checklists.<id>.complete` — so other plugins/automations can react to
  checklist progress without parsing the full state object.

## Development

```sh
npm install
npm test
```

The webapp (`public/`) uses [Preact](https://preactjs.com/) and
[htm](https://github.com/developit/htm) as vendored ES modules — see
`public/vendor/VERSIONS.md` for versions and how to refresh them. No CDN
dependency and no build step.

The root `assets/` copy of the icon is what npm CDNs serve at the
`signalk.appIcon` path; the server serves the copy under `public/`.
