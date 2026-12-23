const test = require('node:test')
const assert = require('node:assert/strict')
const plugin = require('../index')

test('routes are opened to the intended access levels, the rest stay admin-only', () => {
  const levels = {}
  const router = { use () {} }
  const registrar = (level) => Object.fromEntries(['get', 'post', 'put', 'delete']
    .map((m) => [m, (path) => { levels[`${m.toUpperCase()} ${path}`] = level }]))
  Object.assign(router, registrar('admin'), { access: registrar })
  plugin({}).registerWithRouter(router)

  const at = (level) => Object.keys(levels).filter((k) => levels[k] === level).sort()
  assert.deepEqual(at('admin'), ['DELETE /lists/:id', 'POST /lists', 'POST /lists/:id/duplicate',
    'POST /lists/:id/items/:itemId/trigger', 'POST /lists/import', 'PUT /lists/:id'])
  assert.deepEqual(at('readwrite'), ['DELETE /lists/:id/items/:itemId/review', 'POST /lists/:id/items/:itemId/check',
    'POST /lists/:id/items/:itemId/value', 'POST /lists/:id/reset', 'POST /lists/:id/sync'])
  assert.equal(at('readonly').length, 8)
})
