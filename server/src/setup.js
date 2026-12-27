const fs = require('node:fs');
const path = require('node:path');
const webPush = require('web-push');

const target = path.resolve(__dirname, '../.env');
const keys = webPush.generateVAPIDKeys();
const values = {
  PORT: '4100',
  DB_PATH: './data/suivi-allergies.sqlite',
  PUBLIC_API_URL: 'https://jjsch.ddns.net/suiviallergies-api',
  ALLOWED_ORIGIN: 'https://jjsch.ddns.net',
  REGISTRATION_CODE: 'disabled',
  VAPID_SUBJECT: 'https://jjsch.ddns.net',
  VAPID_PUBLIC_KEY: keys.publicKey,
  VAPID_PRIVATE_KEY: keys.privateKey,
};

try {
  fs.writeFileSync(target, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  fs.chmodSync(target, 0o600);
  console.log('Configuration privée créée dans server/.env. Inscriptions fermées.');
} catch (error) {
  if (error.code === 'EEXIST') console.log('server/.env existe déjà. Aucun changement.');
  else throw error;
}
