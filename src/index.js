import { env } from './config/env.js';
import { initStorage } from './storage/jsonStore.js';
import { startWhatsApp } from './whatsapp/client.js';

async function main() {
  for (const warning of env.warnings) console.warn(`[env] ${warning}`);

  const dir = await initStorage();
  console.log(`[storage] Data siap di ${dir}`);
  console.log(
    `[env] Admin: ${env.adminNumbers.length} nomor | Grup diizinkan: ${env.allowedGroups.length} | DM: ${env.allowPrivate ? 'aktif' : 'nonaktif'} | Login: ${env.usePairingCode ? 'Pairing Code' : 'QR Code'}`
  );

  await startWhatsApp();
}

process.on('unhandledRejection', (err) => console.error('[process] Unhandled rejection:', err));

main().catch((err) => {
  console.error('[fatal]', err?.message || err);
  process.exit(1);
});
