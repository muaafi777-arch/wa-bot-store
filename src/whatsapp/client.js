import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { env } from '../config/env.js';
import { createMessageHandler, SentMessageTracker } from '../handlers/messageHandler.js';

const RECONNECT_DELAY_MS = 3000;
const baileysLogger = pino({ level: env.logLevel });
const tracker = new SentMessageTracker();

let reconnectTimer = null;

/**
 * Start WhatsApp connection with auto-reconnect.
 */
export async function startWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState(env.authDir);

  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    version = undefined; // fall back to Baileys bundled version
  }

  const sock = makeWASocket({
    version,
    auth: state,
    logger: baileysLogger,
    browser: Browsers.macOS('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async (key) => tracker.getMessage(key.id),
  });

  sock.ev.on('creds.update', saveCreds);

  let pairingRequested = false;

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && !sock.authState.creds.registered) {
      if (env.usePairingCode) {
        if (!pairingRequested) {
          pairingRequested = true;
          try {
            const code = await sock.requestPairingCode(env.phoneNumber);
            const pretty = code?.match(/.{1,4}/g)?.join('-') || code;
            console.log('\n==============================');
            console.log(` PAIRING CODE: ${pretty}`);
            console.log('==============================');
            console.log('Buka WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon, lalu masukkan kode di atas.\n');
          } catch (err) {
            pairingRequested = false;
            console.error('[wa] Gagal meminta pairing code:', err?.message || err);
          }
        }
      } else {
        console.log('\nScan QR berikut di WhatsApp > Perangkat tertaut > Tautkan perangkat:\n');
        qrcode.generate(qr, { small: true });
      }
    }

    if (connection === 'open') {
      console.log(`[wa] Terhubung sebagai ${sock.user?.id || '-'} | Toko: ${env.storeName}`);
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        console.error('[wa] Sesi logout dari WhatsApp. Hapus folder "' + env.authDir + '/" lalu jalankan ulang bot (npm start) untuk login kembali.');
        process.exit(1);
      }
      console.warn(`[wa] Koneksi terputus (kode: ${statusCode ?? 'unknown'}). Reconnect dalam ${RECONNECT_DELAY_MS / 1000} detik...`);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        startWhatsApp().catch((err) => console.error('[wa] Reconnect gagal:', err));
      }, RECONNECT_DELAY_MS);
    }
  });

  sock.ev.on('messages.upsert', createMessageHandler(sock, { logger: console, tracker }));

  return sock;
}
