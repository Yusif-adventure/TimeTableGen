const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

const host = 'time-table-gen-omega.vercel.app';
const frontend = 'https://time-table-gen-m1kf.vercel.app';

test('old homepage redirects to Omega while the HTML and assets remain accessible', () => {
  const { redirects } = require('../../frontend/vercel.json');
  const { rewrites } = require('../vercel.json');
  assert.equal(redirects.length, 1);
  assert.equal(redirects[0].source, '/');
  assert.equal(redirects[0].has[0].value, new URL(frontend).host);
  assert.equal(redirects[0].destination, 'https://' + host + '/');
  assert.equal(rewrites.find(rule => rule.source === '/').destination, frontend + '/index.html');
  assert.ok(rewrites.some(rule => rule.source === '/assets/:path*'));
});

test('Express on Omega serves HTML without a redirect when the frontend is built separately', async t => {
  const localIndex = path.resolve(__dirname, '../../frontend/dist/index.html');
  const exists = fs.existsSync;
  const check = t.mock.method(fs, 'existsSync', file => file !== localIndex && exists(file));
  const app = require('../dist/index').default;
  check.mock.restore();

  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');

  function get(requestHost, route = '/') {
    return new Promise((resolve, reject) => {
      http.get({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: route,
        headers: { Host: requestHost, Cookie: 'local-only=1' },
      }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      }).on('error', reject);
    });
  }

  const html = fs.readFileSync(localIndex, 'utf8');
  const fetchPage = t.mock.method(globalThis, 'fetch', async () =>
    new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  const page = await get(host, '/?test=1');
  assert.equal(page.status, 200);
  assert.equal(page.headers.location, undefined);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.equal(page.body, html);
  assert.equal(JSON.parse((await get(host, '/api/health')).body).status, 'ok');
  assert.equal(JSON.parse((await get('localhost')).body).status, 'ok');
  assert.equal(fetchPage.mock.callCount(), 1);
  const [url, options] = fetchPage.mock.calls[0].arguments;
  assert.equal(url, frontend + '/index.html');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers, undefined);

  t.mock.method(console, 'error', () => {});
  fetchPage.mock.mockImplementation(async () => new Response('not found', { status: 404 }));
  const failed = await get(host);
  assert.equal(failed.status, 502);
  assert.equal(failed.headers.location, undefined);
});
