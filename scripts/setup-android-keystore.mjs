import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const appDir = path.join(androidDir, 'app');
const keystoreFilename = 'stockview360-upload.jks';
const keystorePath = path.join(appDir, keystoreFilename);
const propsPath = path.join(androidDir, 'keystore.properties');
const keyAlias = process.env.ANDROID_KEY_ALIAS || 'stockview360';
const forceOverwrite = process.argv.includes('--force');

if (!fs.existsSync(appDir)) {
  console.error('Error: android/app directory not found. Run from the repository root.');
  process.exit(1);
}

if (fs.existsSync(keystorePath) && !forceOverwrite) {
  console.log(`Keystore already exists at: ${keystorePath}`);
  console.log('Pass --force ONLY if you intentionally want to create a brand-new upload key.');
  process.exit(0);
}

const password =
  process.env.ANDROID_KEYSTORE_PASSWORD ||
  crypto.randomBytes(18).toString('base64url').slice(0, 24);

try {
  execFileSync(
    'keytool',
    [
      '-genkeypair',
      '-noprompt',
      '-keystore',
      keystorePath,
      '-storetype',
      'PKCS12',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-alias',
      keyAlias,
      '-storepass',
      password,
      '-keypass',
      password,
      '-dname',
      'CN=Stock View 360, OU=Mobile App, O=StockView360, L=Mumbai, ST=Maharashtra, C=IN',
    ],
    { stdio: 'inherit' }
  );
} catch (err) {
  console.error(
    'Failed to run keytool. Ensure JDK 21 (or Android Studio JDK) is installed and on PATH.'
  );
  process.exit(1);
}

const propsContent = [
  '# Local Android Release Signing (gitignored — NEVER commit this file)',
  `storeFile=${keystoreFilename}`,
  `storePassword=${password}`,
  `keyAlias=${keyAlias}`,
  `keyPassword=${password}`,
  '',
].join('\n');

fs.writeFileSync(propsPath, propsContent, { mode: 0o600 });

const listOutput = execFileSync(
  'keytool',
  ['-list', '-v', '-keystore', keystorePath, '-alias', keyAlias, '-storepass', password],
  { encoding: 'utf8' }
);

const sha1Match = listOutput.match(/SHA1:\s*([A-F0-9:]+)/i);
const sha256Match = listOutput.match(/SHA256:\s*([A-F0-9:]+)/i);
const keystoreBase64 = fs.readFileSync(keystorePath).toString('base64');

console.log('\n==============================================================');
console.log('Stock View 360 Android Upload Keystore Created Successfully');
console.log('==============================================================');
console.log(`Keystore File (gitignored): ${keystorePath}`);
console.log(`Properties File (gitignored): ${propsPath}`);
if (sha1Match?.[1]) console.log(`SHA-1 Fingerprint:   ${sha1Match[1]}`);
if (sha256Match?.[1]) console.log(`SHA-256 Fingerprint: ${sha256Match[1]}`);
console.log('\nTo enable Play Store Signed APK & AAB in GitHub Actions, add these 4');
console.log('Repository Secrets under GitHub -> Settings -> Secrets -> Actions:');
console.log('--------------------------------------------------------------');
console.log(`ANDROID_KEY_ALIAS=${keyAlias}`);
console.log(`ANDROID_KEYSTORE_PASSWORD=${password}`);
console.log(`ANDROID_KEY_PASSWORD=${password}`);
console.log(`ANDROID_KEYSTORE_BASE64=${keystoreBase64}`);
console.log('--------------------------------------------------------------');
console.log('Keep a secure offline backup of stockview360-upload.jks & password!');
console.log('==============================================================\n');
