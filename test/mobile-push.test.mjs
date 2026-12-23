import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import vm from 'node:vm'

test('Web Push selects the direction icon, keeping existing deep links and neutral notices', async () => {
  const handlers = {}
  const self = {
    addEventListener: (key, fn) => { handlers[key] = fn },
    registration: { showNotification: (title, options) => ({ title, ...options }) },
  }
  vm.runInNewContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self })
  for (const [side, icon] of [['buy','buy-up.png'], ['sell','sell-down.png'], [null,'icon-192.png']]) {
    let result
    const payload = { title: 'QQQ', body: 'signal', side, tag: 'test', url: './#/kline' }
    handlers.push({ data: { json: () => payload }, waitUntil: value => { result = value } })
    assert.equal(result.icon, './'+icon)
    assert.equal(result.data.url, payload.url)
    assert.equal(result.tag, payload.tag)
    assert.equal(result.title, payload.title)
    assert.ok(fs.existsSync(new URL('../public/'+icon, import.meta.url)))
  }
})
