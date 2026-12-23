// Local copy of the checklists plus the changes not yet on the server.
//
// `lists` holds the last server copy of each list. `pending` holds, per list,
// the run-state at the last server contact (`base`) and the run-state on this
// device (`items`). What's on screen is the server copy overlaid with `items`.

export const STORAGE_KEY = 'signalk-checklist-offline'

export function runStateOf (list) {
  return list.items.filter((i) => i.type === 'item')
    .map((i) => ({ id: i.id, checked: Boolean(i.checked), value: i.value ?? null }))
}

export function createOfflineStore (storage) {
  let data = { lists: {}, pending: {} }
  try {
    data = { ...data, ...JSON.parse(storage.getItem(STORAGE_KEY) || '{}') }
  } catch (err) {
    // Storage blocked or corrupt: keep everything in memory.
  }
  // False once a write fails, so the app can warn that a reload would lose it.
  let persisted = true

  function save () {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data))
      persisted = true
    } catch (err) {
      persisted = false
    }
  }

  function view (id) {
    const list = data.lists[id]
    if (!list) return null
    const pending = data.pending[id]
    if (!pending) return list
    const mine = new Map(pending.items.map((i) => [i.id, i]))
    return {
      ...list,
      items: list.items.map((item) => {
        const m = mine.get(item.id)
        return m ? { ...item, checked: m.checked, value: m.value } : item
      })
    }
  }

  function edit (id, change) {
    const list = data.lists[id]
    if (!list) return null
    if (!data.pending[id]) data.pending[id] = { base: runStateOf(list), items: runStateOf(list), rev: 0 }
    const pending = data.pending[id]
    pending.items = pending.items.map(change)
    pending.rev += 1
    save()
    return view(id)
  }

  return {
    view,
    isPersisted: () => persisted,
    isPending: (id) => Boolean(data.pending[id]),
    pendingIds: () => Object.keys(data.pending),
    pending: (id) => data.pending[id],

    summaries () {
      return Object.keys(data.lists).map((id) => {
        const list = view(id)
        const items = list.items.filter((i) => i.type === 'item')
        return { id, name: list.name, total: items.length, checked: items.filter((i) => i.checked).length, updatedAt: list.updatedAt }
      }).sort((a, b) => a.name.localeCompare(b.name))
    },

    putList (list) {
      data.lists[list.id] = list
      save()
      return view(list.id)
    },

    /** Forget lists the server no longer has, except ones with unsent changes. */
    keepOnly (ids) {
      for (const id of Object.keys(data.lists)) {
        if (!ids.includes(id) && !data.pending[id]) delete data.lists[id]
      }
      save()
    },

    setItem (id, itemId, patch) {
      return edit(id, (i) => (i.id === itemId ? { ...i, ...patch } : i))
    },

    reset (id) {
      return edit(id, (i) => ({ ...i, checked: false, value: null }))
    },

    /** The server accepted `sent`; anything changed since then stays pending. */
    synced (id, sent, list) {
      const pending = data.pending[id]
      data.lists[id] = list
      if (pending && pending.rev === sent.rev) delete data.pending[id]
      else if (pending) pending.base = sent.items
      save()
    },

    drop (id) {
      delete data.pending[id]
      delete data.lists[id]
      save()
    }
  }
}
