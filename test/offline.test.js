const test = require('node:test')
const assert = require('node:assert')

const load = () => import('../public/offline.mjs')

function memory () {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}
const list = () => ({ id: 'a', name: 'A', items: [{ id: 'x', type: 'item', checked: false, value: null }] })

test('unsent changes survive a reload and overlay newer server copies', async () => {
  const { createOfflineStore } = await load()
  const storage = memory()
  const first = createOfflineStore(storage)
  first.putList(list())
  first.setItem('a', 'x', { checked: true })
  const second = createOfflineStore(storage)
  assert.deepStrictEqual(second.pendingIds(), ['a'])
  assert.strictEqual(second.putList(list()).items[0].checked, true)
})

test('a change made while syncing stays pending', async () => {
  const { createOfflineStore } = await load()
  const store = createOfflineStore(memory())
  store.putList(list())
  store.setItem('a', 'x', { checked: true })
  const sent = { ...store.pending('a') }
  store.setItem('a', 'x', { checked: false })
  store.synced('a', sent, list())
  assert.strictEqual(store.isPending('a'), true)
  assert.strictEqual(store.pending('a').base[0].checked, true)
  store.synced('a', { ...store.pending('a') }, list())
  assert.strictEqual(store.isPending('a'), false)
})

test('a failed storage write is reported', async () => {
  const { createOfflineStore } = await load()
  const store = createOfflineStore({ getItem: () => null, setItem: () => { throw new Error('quota') } })
  store.putList(list())
  assert.strictEqual(store.isPersisted(), false)
})
