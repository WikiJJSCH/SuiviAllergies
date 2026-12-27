const test = require('node:test');
const assert = require('node:assert/strict');
const webPush = require('web-push');

const keys = webPush.generateVAPIDKeys();
Object.assign(process.env, {
  PUBLIC_API_URL: 'http://localhost:4100',
  ALLOWED_ORIGIN: 'http://localhost:4100',
  REGISTRATION_CODE: 'test',
  VAPID_SUBJECT: 'mailto:test@example.com',
  VAPID_PUBLIC_KEY: keys.publicKey,
  VAPID_PRIVATE_KEY: keys.privateKey,
  DB_PATH: ':memory:',
});

const { app, initSchema } = require('../src/server');

test('le serveur fournit le site web, son manifeste et son service worker', async () => {
  await initSchema();
  const listener = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => listener.once('listening', resolve));
    const { port } = listener.address();
    for (const [file, expected] of [['/', 'Mon suivi allergies'], ['/manifest.json', 'standalone'], ['/sw.js', 'notificationclick']]) {
      const response = await fetch(`http://127.0.0.1:${port}${file}`);
      assert.equal(response.status, 200, file);
      assert.match(await response.text(), new RegExp(expected));
    }
    const config = await fetch(`http://127.0.0.1:${port}/config`);
    assert.equal(config.status, 200);
    assert.equal((await config.json()).vapidPublicKey, keys.publicKey);
    const rejected = await fetch(`http://127.0.0.1:${port}/auth/register`, { method: 'POST', headers: { Origin: 'https://other.example', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(rejected.status, 403);

    const registration = await fetch(`http://127.0.0.1:${port}/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'julien', password: 'mot-de-passe-de-test-2026', code: 'test' }),
    });
    assert.equal(registration.status, 201);
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    const dataResponse = await fetch(`http://127.0.0.1:${port}/data`, { headers: { Cookie: cookie } });
    assert.equal(dataResponse.status, 200);
    const journal = await dataResponse.json();
    assert.equal(journal.version, 0);
    journal.data.jours['2026-12-27'] = { prise: 'faite', symptomes: [], note: 'Test' };
    const write = await fetch(`http://127.0.0.1:${port}/data`, {
      method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: journal.data, version: 0 }),
    });
    assert.equal(write.status, 200);
    assert.equal((await write.json()).version, 1);
    const stale = await fetch(`http://127.0.0.1:${port}/data`, {
      method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: journal.data, version: 0 }),
    });
    assert.equal(stale.status, 409);
    const reloaded = await fetch(`http://127.0.0.1:${port}/data`, { headers: { Cookie: cookie } });
    assert.equal((await reloaded.json()).data.jours['2026-12-27'].prise, 'faite');

    const other = await fetch(`http://127.0.0.1:${port}/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'second', password: 'autre-mot-de-passe-2026', code: 'test' }),
    });
    assert.equal(other.status, 201);
    const otherCookie = other.headers.get('set-cookie').split(';')[0];
    const otherJournal = await fetch(`http://127.0.0.1:${port}/data`, { headers: { Cookie: otherCookie } });
    assert.deepEqual((await otherJournal.json()).data.jours, {});
  } finally {
    await new Promise(resolve => listener.close(resolve));
  }
});
