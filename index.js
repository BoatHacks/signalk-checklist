const express = require('express')
const { ChecklistStore, isSettled } = require('./lib/store')
const { RunHistoryStore } = require('./lib/run-history')
const { buildStateDelta, buildSummaryDeltas } = require('./lib/delta')
const { renderChecklistMarkdown } = require('./lib/markdown')
const { computeThemeRecommendation } = require('./lib/theme')
const { triggerAction } = require('./lib/actions')

module.exports = function (app) {
  const plugin = {}

  plugin.id = 'signalk-checklist'
  plugin.name = 'Checklist'
  plugin.description = 'Generic, user-defined checklists with a touch-friendly webapp and live cross-device sync'

  plugin.schema = {
    type: 'object',
    properties: {
      publishSummary: {
        type: 'boolean',
        title: 'Publish checklist summary (checked/total counts, complete flag) to the wider SignalK data tree',
        description: 'Internal live-sync between webapp clients always happens regardless of this setting.',
        default: false
      },
      autoTheme: {
        type: 'boolean',
        title: 'Automatically switch light/dark theme based on sun position',
        description: 'Webapp follows vessels.self.environment.sun (preferred — dawn/sunrise/day/sunset/dusk/night) or vessels.self.environment.mode (simpler day/night fallback) instead of the manual light/dark toggle. Needs a plugin like signalk-derived-data publishing one of those paths.',
        default: false
      }
    }
  }

  let store
  let runHistory
  let currentOptions = {}
  let dataDir

  function broadcast (list) {
    app.handleMessage(plugin.id, buildStateDelta(plugin.id, list))
    if (currentOptions && currentOptions.publishSummary) {
      app.handleMessage(plugin.id, buildSummaryDeltas(plugin.id, list))
    }
  }

  // If a run-state change just pushed the list to complete with no item
  // flagged for review, archive a snapshot into that list's run history, then
  // sweep out anything past that list's configured retention window.
  async function maybeArchive (wasSettled, list) {
    if (!wasSettled && isSettled(list)) {
      await runHistory.archiveRun(list)
      await runHistory.pruneExpiredRuns(list.id, list.retentionDays)
    }
  }

  plugin.start = function (options) {
    currentOptions = options || {}
    dataDir = app.getDataDirPath ? app.getDataDirPath() : './data'
    store = new ChecklistStore(dataDir)
    runHistory = new RunHistoryStore(dataDir)

    store.init()
      .then(() => store.needsSeeding())
      .then((needsSeeding) => {
        if (needsSeeding) return store.seedExampleChecklist()
      })
      .then(() => store.listAll())
      .then((lists) => Promise.all(lists.map(async (summary) => {
        const list = await store.get(summary.id)
        if (list) await runHistory.pruneExpiredRuns(list.id, list.retentionDays)
      })))
      .catch((err) => {
        app.error(`signalk-checklist: failed to initialize storage: ${err.message}`)
      })
  }

  // The server creates a router mounted at /plugins/<plugin.id> and hands it
  // to us here — we add routes onto it directly, we don't create our own.
  plugin.registerWithRouter = function (router) {
    // The server enforces access. Routes registered directly are admin-only;
    // access() (signalk-server 2.38+) opens one to lower levels. Older
    // servers have no access(), so everything stays admin-only there.
    const open = (level) => router.access ? router.access(level) : router
    const read = open('readonly')
    const run = open('readwrite')
    router.use(express.json({ limit: '2mb' }))

    const asyncHandler = (fn) => (req, res) => {
      Promise.resolve(fn(req, res)).catch((err) => {
        app.debug(`signalk-checklist error: ${err.message}`)
        res.status(400).json({ error: err.message })
      })
    }

    read.get('/lists', asyncHandler(async (req, res) => {
      res.json(await store.listAll())
    }))

    router.post('/lists', asyncHandler(async (req, res) => {
      const list = await store.create({ name: req.body && req.body.name })
      res.status(201).json(list)
    }))

    router.post('/lists/:id/duplicate', asyncHandler(async (req, res) => {
      const list = await store.duplicate(req.params.id)
      res.status(201).json(list)
    }))

    read.get('/lists/:id', asyncHandler(async (req, res) => {
      const list = await store.get(req.params.id)
      if (!list) return res.status(404).json({ error: 'not found' })
      res.json(list)
    }))

    // Replace list structure (name/items, including each item's optional
    // valueType, the list's run-history retention window, and the
    // collapse-checked-items display setting). Last-write-wins, no locking.
    router.put('/lists/:id', asyncHandler(async (req, res) => {
      const list = await store.saveStructure(req.params.id, {
        name: req.body && req.body.name,
        items: req.body && req.body.items,
        retentionDays: req.body && req.body.retentionDays,
        collapseChecked: req.body && req.body.collapseChecked
      })
      broadcast(list)
      res.json(list)
    }))

    router.delete('/lists/:id', asyncHandler(async (req, res) => {
      await store.remove(req.params.id)
      await runHistory.removeAllRuns(req.params.id)
      res.status(204).end()
    }))

    run.post('/lists/:id/reset', asyncHandler(async (req, res) => {
      const list = await store.reset(req.params.id)
      broadcast(list)
      res.json(list)
    }))

    run.post('/lists/:id/items/:itemId/check', asyncHandler(async (req, res) => {
      const before = await store.get(req.params.id)
      if (!before) return res.status(404).json({ error: 'not found' })
      const wasSettled = isSettled(before)
      const checked = Boolean(req.body && req.body.checked)
      const value = req.body ? req.body.value : undefined
      const list = await store.setItemChecked(req.params.id, req.params.itemId, checked, value)
      await maybeArchive(wasSettled, list)
      broadcast(list)
      res.json(list)
    }))

    // Record a per-item value (free-text note or number) while running a
    // list. Only valid for items whose structure defines a valueType.
    run.post('/lists/:id/items/:itemId/value', asyncHandler(async (req, res) => {
      const before = await store.get(req.params.id)
      if (!before) return res.status(404).json({ error: 'not found' })
      const wasSettled = isSettled(before)
      const list = await store.setItemValue(req.params.id, req.params.itemId, req.body && req.body.value)
      await maybeArchive(wasSettled, list)
      broadcast(list)
      res.json(list)
    }))

    // Run-state recorded by a device while it couldn't reach the server.
    run.post('/lists/:id/sync', asyncHandler(async (req, res) => {
      const before = await store.get(req.params.id)
      if (!before) return res.status(404).json({ error: 'not found' })
      const wasSettled = isSettled(before)
      const list = await store.syncRunState(req.params.id, req.body || {})
      await maybeArchive(wasSettled, list)
      broadcast(list)
      res.json(list)
    }))

    run.delete('/lists/:id/items/:itemId/review', asyncHandler(async (req, res) => {
      const before = await store.get(req.params.id)
      if (!before) return res.status(404).json({ error: 'not found' })
      const wasSettled = isSettled(before)
      const list = await store.clearReview(req.params.id, req.params.itemId)
      await maybeArchive(wasSettled, list)
      broadcast(list)
      res.json(list)
    }))

    // Fire an item's configured action (a REST call or a SignalK delta
    // publish) — triggered by its own button, entirely independent of the
    // checkbox/value. Runs server-side: for 'rest' this sidesteps CORS
    // (many boat-local device APIs don't send CORS headers) and works no
    // matter which device's browser clicked the button; for 'delta' it has
    // to run server-side regardless, since only the plugin backend can
    // publish onto the SignalK bus.
    router.post('/lists/:id/items/:itemId/trigger', asyncHandler(async (req, res) => {
      const list = await store.get(req.params.id)
      if (!list) return res.status(404).json({ error: 'not found' })
      const item = list.items.find((i) => i.id === req.params.itemId)
      if (!item || item.type !== 'item') return res.status(404).json({ error: 'item not found' })
      const result = await triggerAction(item.action, { app, pluginId: plugin.id, dataDir })
      res.json(result)
    }))

    read.get('/lists/:id/export', asyncHandler(async (req, res) => {
      const list = await store.get(req.params.id)
      if (!list) return res.status(404).json({ error: 'not found' })
      res.setHeader('Content-Disposition', `attachment; filename="${list.id}.json"`)
      res.json(list)
    }))

    // Manual Markdown export of the list's current (live) state.
    read.get('/lists/:id/export/markdown', asyncHandler(async (req, res) => {
      const list = await store.get(req.params.id)
      if (!list) return res.status(404).json({ error: 'not found' })
      const markdown = renderChecklistMarkdown(list, { timestampLabel: 'Exported', timestamp: new Date().toISOString() })
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${list.id}.md"`)
      res.send(markdown)
    }))

    router.post('/lists/import', asyncHandler(async (req, res) => {
      const list = await store.importList(req.body)
      broadcast(list)
      res.status(201).json(list)
    }))

    // Run history: completed snapshots, auto-archived whenever a list hits 100%.
    read.get('/lists/:id/runs', asyncHandler(async (req, res) => {
      const list = await store.get(req.params.id)
      if (list) await runHistory.pruneExpiredRuns(list.id, list.retentionDays)
      res.json(await runHistory.listRuns(req.params.id))
    }))

    read.get('/lists/:id/runs/:runId', asyncHandler(async (req, res) => {
      const run = await runHistory.getRun(req.params.id, req.params.runId)
      if (!run) return res.status(404).json({ error: 'not found' })
      res.json(run)
    }))

    read.get('/lists/:id/runs/:runId/export/markdown', asyncHandler(async (req, res) => {
      const run = await runHistory.getRun(req.params.id, req.params.runId)
      if (!run) return res.status(404).json({ error: 'not found' })
      const markdown = renderChecklistMarkdown(
        { name: run.listName, items: run.items },
        { timestampLabel: 'Completed', timestamp: run.completedAt }
      )
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${run.listId}-${run.id}.md"`)
      res.send(markdown)
    }))

    // Sun-position-based theme recommendation for the webapp's optional
    // "Automatically switch theme" setting. Read fresh on every call rather
    // than pushed via delta — the webapp only polls this every ~60s, so a
    // separate push mechanism would add complexity without adding
    // responsiveness that matters for something as slow-changing as sun
    // position.
    read.get('/theme', (req, res) => {
      res.set('Cache-Control', 'no-store')
      res.json({
        autoTheme: Boolean(currentOptions.autoTheme),
        recommendation: computeThemeRecommendation(app, currentOptions)
      })
    })
  }

  plugin.stop = function () {
    store = undefined
    runHistory = undefined
    dataDir = undefined
  }

  return plugin
}
