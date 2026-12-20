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
  DB_HOST: '127.0.0.1',
  DB_USER: 'test',
  DB_PASSWORD: 'test',
  DB_NAME: 'test',
});

const { app } = require('../src/server');

test('le serveur fournit le site web, son manifeste et son service worker', async () => {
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
  } finally {
    await new Promise(resolve => listener.close(resolve));
  }
});
