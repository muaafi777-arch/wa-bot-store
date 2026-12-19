import 'dotenv/config';

/**
 * Parse boolean env value.
 * @param {string | undefined} value
 * @param {boolean} fallback
 */
function parseBool(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return ['true', '1', 'yes', 'y', 'on'].includes(String(value).trim().toLowerCase());
}

/**
 * Parse comma separated list.
 * @param {string | undefined} value
 */
function parseList(value) {
  if (!value) return [];
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Keep digits only (6281234567890). */
function normalizeNumber(value) {
  return String(value || '').replace(/\D/g, '');
}

const adminNumbers = parseList(process.env.ADMIN_NUMBERS).map(normalizeNumber).filter(Boolean);
const allowedGroups = parseList(process.env.ALLOWED_GROUPS).map((g) => g.toLowerCase());
const usePairingCode = parseBool(process.env.USE_PAIRING_CODE, false);
const phoneNumber = normalizeNumber(process.env.PHONE_NUMBER);

const warnings = [];
if (adminNumbers.length === 0) {
  warnings.push('ADMIN_NUMBERS kosong: tidak ada nomor admin yang bisa menjalankan perintah admin.');
}
for (const group of allowedGroups) {
  if (!group.endsWith('@g.us')) {
    warnings.push(`ALLOWED_GROUPS berisi ID tidak valid (harus diakhiri @g.us): ${group}`);
  }
}
if (usePairingCode && !phoneNumber) {
  throw new Error('USE_PAIRING_CODE=true membutuhkan PHONE_NUMBER (format internasional tanpa +, contoh 6281234567890).');
}

export const env = Object.freeze({
  storeName: (process.env.STORE_NAME || '').trim() || 'ARTHETIC STORE',
  adminNumbers,
  allowSelfAdmin: parseBool(process.env.ALLOW_SELF_ADMIN, true),
  allowPrivate: parseBool(process.env.ALLOW_PRIVATE, true),
  allowedGroups,
  usePairingCode,
  phoneNumber,
  dataDir: (process.env.DATA_DIR || '').trim() || 'data',
  authDir: (process.env.AUTH_DIR || '').trim() || 'auth_info',
  logLevel: (process.env.LOG_LEVEL || '').trim() || 'silent',
  warnings,
});
