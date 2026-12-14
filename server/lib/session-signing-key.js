import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const DEV_SECRET = 'nutritrace-dev-secret-change-in-production';
export function sessionSigningKey(env = process.env) {
  const configured = env.JWT_SECRET;
  if (env.NODE_ENV !== 'production') return configured || DEV_SECRET;
  if (!env.DB_PATH && !env.SESSION_SIGNING_KEY_FILE) throw new Error('Persistent DB_PATH is required for secure session keys');
  const keyFile = env.SESSION_SIGNING_KEY_FILE || path.join(path.dirname(env.DB_PATH),'session-signing.key');
  if (fs.existsSync(keyFile)) {
    const key = fs.readFileSync(keyFile,'utf8').trim();
    if (!/^[a-f0-9]{128}$/.test(key)) throw new Error('Invalid private session-signing key file');
    fs.chmodSync(keyFile,0o600);
    return key;
  }
  if (!env.SESSION_SIGNING_KEY_FILE && configured && configured !== DEV_SECRET && configured.length >= 32) return configured;
  // Upgrade weak legacy session keys without rotating the OAuth encryption seed.
  const key = crypto.randomBytes(64).toString('hex');
  try { fs.writeFileSync(keyFile,key+'\n',{flag:'wx',mode:0o600}); }
  catch (e) { if (e.code !== 'EEXIST') throw e; return sessionSigningKey(env); }
  console.info('[security] created persistent private session-signing key; existing sessions require sign-in');
  return key;
}
export const legacyEncryptionSeed = env => env.JWT_SECRET || DEV_SECRET;
