# Changelog

All notable changes to this project are documented here. Format loosely
follows [Keep a Changelog](https://keepachangelog.com/).

## [0.6.0] - 2026-12-23

### Added

- Lists can be run while the server is unreachable. Changes are stored in
  the browser and synced on reconnect. The page cannot be reloaded offline.
- Items that conflict on sync are marked for review.
- Read-only users can view checklists, and read/write users can run them
  (signalk-server 2.38+). Editing and action buttons stay admin-only.

### Fixed

- The App Store icon path now exists in the published package.
- Actions calling the SignalK API request a token only after the server
  rejects the call, instead of reading the server's security settings.

## [0.5.0] - 2026-09-23

### Added

- Optional per-item notes: longer, author-written free-text instructions set
  per item in edit mode, shown as a collapsed "Notes" disclosure while
  running the list. Meant for information a first-timer needs (e.g. where
  the fuel shutoff is, how to start the engine) that a seasoned crew member
  can skip past without it cluttering the view. Separate from the existing
  per-item value field, which records a runtime reading rather than static
  instructions.

## [0.4.0] - 2026-09-21

### Added

- Duplicate a checklist: a "Duplicate" button next to each list's "Edit"
  on the overview copies its structure (items, retention setting) under
  a new id and name ("`<name>` (copy)"), with fresh item ids and every
  item reset to unchecked/no value. The original list and its run-state
  are untouched — a quick way to turn a checklist you've dialed in into
  a template for another one.

## [0.3.2] - 2026-09-21

### Added

- Collapse checked items in run mode: new per-list `collapseChecked`
  setting (off by default), toggled in the create/edit dialog next to
  retention. When on, checked items render as a dimmed single line
  instead of the full row — still tappable to uncheck.
- Deep-link to a specific checklist: the URL hash (`#list/<id>` for run
  mode, `#list/<id>/edit` for edit mode) tracks whatever's open, so the
  address bar is always a valid link back to it, and a pasted/bookmarked
  link opens straight there. An unknown or deleted list id falls back to
  the overview with an error banner.

## [0.3.1] - 2026-07-31

### Added

- Live SignalK input for text/number value fields: an item with a value
  type can optionally be given a SignalK path to read from. While running
  the list, the value field continuously mirrors that path's live
  readings (read-only) instead of being manually typed into. The moment
  the item is checked off, the current live reading is snapshotted as the
  item's recorded value — not updated continuously — so it becomes a
  fixed record for that run, available in export/history the same way a
  manually-entered value always was. Unchecking preserves the last
  recorded value; a manual list Reset clears it, same as any other value.

### Fixed

- Deleting a checklist now also deletes its archived run history. Previously
  the run history was left on disk, so a new list created with the same slug
  (e.g. the same name) as a deleted one would silently inherit the deleted
  list's completed-run history.

## [0.3.0] - 2026-07-27

### Added

- SignalK authentication support, for boats running with SignalK security
  enabled:
  - The webapp now handles a 401 by showing a sign-in screen (posting to
    SignalK's own `/signalk/v1/auth/login`) instead of a confusing error
    banner, and signs both REST calls and the live-sync WebSocket with the
    resulting session — via the cookie SignalK sets automatically, and,
    belt-and-suspenders, an explicit bearer token for browsers (some MFD/
    chartplotter browsers) that restrict cookies more than Web Storage.
    A sign-out button is available once signed in.
  - The plugin's own REST routes additionally check
    `req.skIsAuthenticated`/`req.skPrincipal` directly (rejecting
    unauthenticated requests, and read-only principals' writes) as
    defense-in-depth — signalk-server already gates all of `/plugins/*`
    behind full admin auth on its own once security is enabled, but this
    doesn't rely on that staying true.
  - Item actions that fire a REST call *against this same SignalK
    server's own API* (URLs under `/signalk/v1/`) now automatically
    authenticate themselves via SignalK's standard device access request
    flow — requesting access once, persisting the resulting token after a
    human approves it in Security → Access Requests, and reusing it from
    then on. Never attaches this token to unrelated third-party URLs.

- Per-item actions: any item can optionally be wired to a trigger button
  (to the right of its checkbox/value) that fires a REST call (PUT or
  POST, with an optional body) or publishes a SignalK delta
  (path + value), configured per item in edit mode. Runs server-side —
  REST calls sidestep CORS entirely and work regardless of which device's
  browser clicked the button; delta publishing has to run server-side
  regardless, since only the plugin backend can put something onto the
  SignalK bus. Entirely independent of the item's checked state and
  value — clicking the trigger button never checks the item off.

## [0.2.0] - 2026-07-25

### Added

- Per-item notes/values: any item can optionally carry a value field (chosen
  per item in edit mode — free text or a number), recorded while running the
  list (e.g. a fuel reading or a quick note), separate from its checked
  state.
- Markdown export, both for the live state of a list (manual "Export
  Markdown" button) and for a specific historical run.
- Run history: a completed run (every item checked) is automatically
  archived as an append-only snapshot per list — visible from a new
  "History" view with per-run Markdown export. Archiving triggers only on
  the incomplete-to-complete transition, so re-checking an already-complete
  list doesn't create duplicate archive entries. Resetting a list clears
  checked state and any recorded values, ready for the next run.
- Per-list retention for completed runs (set in edit mode, in days; blank
  means keep forever). Old runs are pruned automatically — right after a
  new run is archived, whenever a list's history is viewed, and on plugin
  startup — so retention takes effect without a background scheduler.
- Light/dark theme, matching signalk-dead-mans-switch's convention: a
  manual toggle (remembered per browser, falling back to the OS's
  prefers-color-scheme), plus an optional "Automatically switch theme"
  plugin setting that instead follows the boat's sun position
  (`vessels.self.environment.sun`, falling back to `environment.mode`) —
  the manual toggle is hidden while that's on, same as dead-mans-switch.

## [0.1.0] - 2026-07-24

### Added

- Initial release: SignalK plugin + webapp for generic, user-defined
  checklists.
- Multiple named checklists, each with ordered items and optional section
  headers for grouping.
- Touch-first run mode: tap to check items off (dimmed in place, no
  strikethrough, for readability when scanning back through a list),
  progress counter, manual reset button.
- Full list editing (create/rename/reorder/delete lists and items) directly
  in the webapp.
- Live sync across every open device/tab via SignalK's own delta/WebSocket
  stream (`checklists.<id>.state`), always on.
- Optional plugin setting to also publish checklist summaries
  (`checklists.<id>.checkedCount` / `.totalCount` / `.complete`) onto the
  wider SignalK data tree.
- Import/export individual checklists as JSON files.
- Example checklist ("Familiarizing yourself with the checklist plugin")
  seeded automatically on a fresh install, walking through the app's own
  features.
- Frontend built with vendored Preact + htm (no CDN, no build step).
- App icon and `signalk.displayName`/`signalk.appIcon` metadata.
