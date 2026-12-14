import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { estimate, gramsPerView, rating, treesFor } from '../shared/carbon'
import { METHOD_VERSION } from '../shared/types'
import { analyzePage, normaliseUrl } from './analyze'
import { openBrowser, publicAddress } from './measure'
import { findRecent, getAnalysis, listHistory, saveAnalysis } from './store'

process.env.CARBONSCOPE_GREEN_CHECK = '0'
process.env.CARBONSCOPE_DB = ':memory:'

test('Carbon formula: worked example, green hosting, rating, trees', () => {
  // 1/1024 GB × 0.30 kWh/GB × 494 g/kWh = 0.145 g for 1 MB
  assert.equal(gramsPerView(1024 ** 2, false).toFixed(3), '0.145')
  const green = gramsPerView(1024 ** 2, true)
  // Green host: operational data-centre energy (0.055 of 0.30 kWh/GB) at 33.4 instead of 494 g/kWh → 17 % less
  assert.equal((1 - green / gramsPerView(1024 ** 2, false)).toFixed(2), '0.17')
  assert.deepEqual([0.03, 0.04, 0.05, 0.1, 0.2, 0.25, 0.3, 0.5].map(rating), ['A+', 'A+', 'A', 'B', 'C', 'D', 'E', 'F'])
  assert.equal(estimate(1024 ** 2, null).grams, gramsPerView(1024 ** 2, false), 'unknown hosting counts as standard')
  assert.equal(treesFor(120), 2)
  assert.equal(normaliseUrl('example.com/page#top').href, 'https://example.com/page')
  assert.throws(() => normaliseUrl('ftp://example.com'))
})

/** 1 × 1 PNG; served at several URLs. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')

async function serve(handler: http.RequestListener) {
  const server = http.createServer(handler)
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => { server.closeAllConnections(); await new Promise<void>(ok => server.close(() => ok())) },
  }
}

test('Chromium measures executed modules, API calls, CSS images, lazy images, frames, redirects and compressed bytes', async () => {
  const api = gzipSync(JSON.stringify({ data: 'abcdef'.repeat(10000) }))
  const bigScript = `window.used = () => 1; window.used();\n${Array.from({ length: 400 }, (_, i) => `function unused${i}() { return ${i} * Math.random() + 'padding text to make the function longer'; }`).join('\n')}`
  const site = await serve((req, res) => {
    const path = req.url ?? '/'
    if (path === '/redirect') { res.writeHead(302, { location: '/' }); return res.end() }
    if (path === '/api') { res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' }); return res.end(api) }
    if (path === '/module.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end("import '/child.js'; fetch('/api'); fetch('/missing'); fetch('/pending')") }
    if (path === '/child.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end('window.moduleLoaded = true') }
    if (path === '/big.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(bigScript) }
    if (path === '/pending') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return void res.write('data: ongoing\n\n') }
    if (path.endsWith('.png')) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG) }
    if (path === '/style.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end("body{background-image:url('/background.png')} .space{height:2200px} .never-used{color:red}") }
    if (path === '/frame') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<img src="/frame.png">') }
    if (path === '/missing') { res.writeHead(404); return res.end('not found') }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<!doctype html><title>Fixture</title><link rel="stylesheet" href="/style.css"><script type="module" src="/module.js"></script><script src="/big.js"></script><img width="40" src="/visible.png"><div class="space"></div><img width="10" height="10" loading="lazy" src="/lazy.png"><iframe src="/frame"></iframe><a href="/other#x">Other</a>')
  })
  const browser = await openBrowser(true)
  try {
    const page = await browser.measure(`${site.url}/redirect`)
    const find = (path: string) => page.resources.find(r => r.url === site.url + path)
    for (const path of ['/redirect', '/', '/module.js', '/child.js', '/api', '/background.png', '/visible.png', '/lazy.png', '/frame', '/frame.png', '/missing']) {
      assert.ok(find(path), `missing request: ${path}`)
      assert.ok(find(path)!.bytes! > 0, `no bytes: ${path}`)
    }
    assert.ok(find('/api')!.bytes! > api.length && find('/api')!.bytes! < api.length + 1000, 'compressed body + headers, not the decoded JSON')
    assert.equal(find('/missing')!.status, 404, 'HTTP errors still transfer bytes')
    assert.equal(find('/pending')!.bytes, null, 'an unfinished stream is not a measured zero')
    assert.ok(find('/big.js')!.unusedBytes! > find('/big.js')!.bytes! * 0.5, 'coverage finds the unused functions')
    assert.ok(find('/big.js')!.gzipBytes! < find('/big.js')!.bytes!, 'uncompressed script gets its gzip size')
    assert.ok(find('/style.css')!.unusedBytes! > 0, 'CSS coverage')
    assert.equal(find('/visible.png')!.image?.displayWidth, 40)
    assert.equal(find('/visible.png')!.image?.format, 'png')
    assert.equal(page.title, 'Fixture')
    const again = await browser.measure(site.url)
    assert.ok(again.resources.find(r => r.url === `${site.url}/style.css`)!.bytes! > 0, 'each page starts without cache')
  } finally {
    await browser.close()
    await site.close()
  }
})

test('Private addresses are blocked, including mapped IPv6', async () => {
  for (const host of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
    await assert.rejects(publicAddress(host, false), /privée/)
  }
  assert.equal(await publicAddress('127.0.0.1', true), '127.0.0.1')
  const site = await serve((_, res) => res.end('<title>secret</title>'))
  const browser = await openBrowser(false)
  try {
    await assert.rejects(browser.measure(site.url))
  } finally {
    await browser.close()
    await site.close()
  }
})

test('Page analysis: totals, breakdown, recommendations, saved result', async () => {
  const unused = Array.from({ length: 1500 }, (_, i) => `function f${i}() { return ${i} + 'unused code padding'; }`).join('\n')
  const site = await serve((req, res) => {
    if (req.url === '/app.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(unused) }
    if (req.url === '/favicon.ico') { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<title>Home</title><script src="/app.js"></script>')
  })
  try {
    const stages: string[] = []
    const a = await analyzePage(site.url, { allowPrivate: true, onStage: s => stages.push(s) })
    assert.equal(a.title, 'Home')
    assert.equal(a.methodVersion, METHOD_VERSION)
    assert.match(a.engine, /^Chromium /)
    assert.equal(a.greenHosting, null)
    assert.equal(Object.values(a.breakdown).reduce((t, b) => t + b, 0), a.bytes)
    assert.equal(a.estimate.grams, gramsPerView(a.bytes, false))
    assert.ok(a.recommendations.some(r => r.kind === 'unused-code'), 'unused JavaScript found')
    assert.ok(a.recommendations.some(r => r.kind === 'compression'), 'uncompressed script found')
    assert.ok(a.target.bytes < a.bytes && a.target.reduction > 0)
    assert.deepEqual(stages.filter(s => s !== 'visit'), ['browser', 'compute'])

    saveAnalysis(a)
    assert.equal(getAnalysis(a.id)?.url, a.url)
    assert.equal(findRecent(a.requestedUrl)?.id, a.id)
    assert.equal(listHistory()[0].id, a.id)
  } finally {
    await site.close()
  }
})

test('Cancellation stops the analysis', async () => {
  const site = await serve((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Slow</title>') })
  const controller = new AbortController()
  try {
    const running = analyzePage(site.url, { allowPrivate: true, signal: controller.signal })
    setTimeout(() => controller.abort(), 500)
    await assert.rejects(running)
  } finally {
    await site.close()
  }
})
