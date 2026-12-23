const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { ChecklistStore, isSettled } = require('../lib/store')

async function setup (count) {
  const store = new ChecklistStore(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')))
  await store.init()
  const { id } = await store.create({ name: 'Test' })
  const list = await store.saveStructure(id, {
    items: Array.from({ length: count }, (_, i) => ({ type: 'item', label: `${i + 1}` }))
  })
  return { store, id, list }
}
const state = (list, checked) => list.items.map((i, n) => ({ id: i.id, checked: checked.includes(n + 1), value: null }))
const flagged = (list) => list.items.filter((i) => i.review).map((i) => i.label)

test('device wins, and only the checked -> unchecked item is flagged', async () => {
  const { store, id, list } = await setup(7)
  for (const item of list.items) await store.setItemChecked(id, item.id, true)
  const synced = await store.syncRunState(id, { base: state(list, []), items: state(list, [1, 2, 3, 4, 5, 7]) })
  assert.deepStrictEqual(synced.items.map((i) => i.checked), [true, true, true, true, true, false, true])
  assert.deepStrictEqual(flagged(synced), ['6'])
  assert.strictEqual(synced.items[5].review.serverChecked, true)
})

test('a check that overrides a reset made on the server is flagged', async () => {
  const { store, id, list } = await setup(2)
  const synced = await store.syncRunState(id, { base: state(list, [1]), items: state(list, [1, 2]) })
  assert.deepStrictEqual(flagged(synced), ['1'])
  assert.strictEqual(isSettled(synced), false)
  assert.strictEqual(isSettled(await store.clearReview(id, list.items[0].id)), true)
})

test('no flags when the server did not change, and a retry adds none', async () => {
  const { store, id, list } = await setup(2)
  const body = { base: state(list, []), items: state(list, [1]) }
  assert.deepStrictEqual(flagged(await store.syncRunState(id, body)), [])
  assert.deepStrictEqual(flagged(await store.syncRunState(id, body)), [])
})

test('checking, reset and duplicate clear the flag', async () => {
  const { store, id, list } = await setup(1)
  const flag = async () => {
    await store.setItemChecked(id, list.items[0].id, true)
    return store.syncRunState(id, { base: state(list, []), items: state(list, []) })
  }
  await flag()
  assert.deepStrictEqual(flagged(await store.duplicate(id)), [])
  assert.deepStrictEqual(flagged(await store.setItemChecked(id, list.items[0].id, true)), [])
  await flag()
  assert.deepStrictEqual(flagged(await store.reset(id)), [])
})

test('a server check and a device value on the same item are not a conflict', async () => {
  const { store, id } = await setup(0)
  const list = await store.saveStructure(id, { items: [{ type: 'item', label: 'Fuel', valueType: 'text' }] })
  const itemId = list.items[0].id
  await store.setItemChecked(id, itemId, true)
  const synced = await store.syncRunState(id, {
    base: [{ id: itemId, checked: false, value: '' }],
    items: [{ id: itemId, checked: true, value: 'half' }]
  })
  assert.deepStrictEqual(flagged(synced), [])
})
