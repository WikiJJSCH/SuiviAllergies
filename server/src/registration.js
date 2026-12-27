const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const action = process.argv[2];
if (action !== 'open' && action !== 'close') throw new Error('Action attendue : open ou close');

const directory = path.resolve(__dirname, '..');
const envPath = path.join(directory, '.env');
const codePath = path.join(directory, 'registration-code.txt');
const current = fs.readFileSync(envPath, 'utf8');
if (!/^REGISTRATION_CODE=.*$/m.test(current)) throw new Error('REGISTRATION_CODE absent de .env');

const code = action === 'open' ? crypto.randomBytes(24).toString('hex') : 'disabled';
const updated = current.replace(/^REGISTRATION_CODE=.*$/m, `REGISTRATION_CODE=${code}`);
const temporary = `${envPath}.tmp`;
fs.writeFileSync(temporary, updated, { mode: 0o600 });
fs.renameSync(temporary, envPath);
fs.chmodSync(envPath, 0o600);

if (action === 'open') {
  fs.writeFileSync(codePath, `${code}\n`, { mode: 0o600 });
  fs.chmodSync(codePath, 0o600);
  console.log('Code de création du compte enregistré dans server/registration-code.txt. Redémarrer le service.');
} else {
  fs.rmSync(codePath, { force: true });
  console.log('Inscriptions fermées. Redémarrer le service.');
}
