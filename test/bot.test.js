import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bot-test-'));
const ADMIN = '6281111111111';
const BUYER = '6282222222222';
const ADMIN_JID = `${ADMIN}@s.whatsapp.net`;
const BUYER_JID = `${BUYER}@s.whatsapp.net`;
const GROUP_OK = '120363000000000001@g.us';
const GROUP_NO = '120363000000000002@g.us';
const ADMIN_LID = '99999999999999@lid';

Object.assign(process.env, {
  DATA_DIR: TMP,
  STORE_NAME: 'ARTHETIC STORE',
  ADMIN_NUMBERS: ADMIN,
  ALLOW_SELF_ADMIN: 'true',
  ALLOW_PRIVATE: 'true',
  ALLOWED_GROUPS: GROUP_OK,
  USE_PAIRING_CODE: 'false',
});

let store;
let handler;
let sock;
let idSeq = 0;

function makeSock() {
  const s = {
    sent: [],
    groupCalls: [],
    failGroup: false,
    signalRepository: {
      lidMapping: { getPNForLID: async (lid) => (lid === ADMIN_LID ? `${ADMIN}:0@s.whatsapp.net` : null) },
    },
    async sendMessage(jid, content, options) {
      const id = `BOT${++idSeq}`;
      const entry = { jid, text: content.text, options, key: { id, remoteJid: jid, fromMe: true } };
      s.sent.push(entry);
      return { key: entry.key, message: { conversation: content.text } };
    },
    async groupSettingUpdate(jid, mode) {
      if (s.failGroup) throw new Error('not-authorized');
      s.groupCalls.push({ jid, mode });
    },
  };
  return s;
}

/** Build an incoming message. */
function msg({ chat = BUYER_JID, from, text, fromMe = false, quoted, image = false }) {
  const key = { remoteJid: chat, id: `IN${++idSeq}`, fromMe };
  if (chat.endsWith('@g.us')) key.participant = from;
  const contextInfo = quoted
    ? {
        stanzaId: quoted.id,
        participant: quoted.participant,
        quotedMessage: quoted.image
          ? { imageMessage: { caption: quoted.text || '' } }
          : { conversation: quoted.text || '' },
      }
    : undefined;
  let message;
  if (image) message = { imageMessage: { caption: text, contextInfo } };
  else if (contextInfo) message = { extendedTextMessage: { text, contextInfo } };
  else message = { conversation: text };
  return { key, message, messageTimestamp: Math.floor(Date.now() / 1000) };
}

async function send(m) {
  const before = sock.sent.length;
  await handler({ messages: [m], type: 'notify' });
  return sock.sent.slice(before);
}

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(TMP, `${name}.json`), 'utf8'));

before(async () => {
  store = await import('../src/storage/jsonStore.js');
  await store.initStorage();
  const { createMessageHandler } = await import('../src/handlers/messageHandler.js');
  sock = makeSock();
  handler = createMessageHandler(sock, { logger: { error: console.error, warn() {} } });
});

after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('AC3: data files auto-created with defaults', () => {
  for (const f of ['config', 'lists', 'orders']) assert.ok(fs.existsSync(path.join(TMP, `${f}.json`)), f);
  assert.equal(readJson('config').storeName, 'ARTHETIC STORE');
  assert.ok(readJson('lists').netflix);
  assert.deepEqual(readJson('orders').orders, []);
});

test('AC4: help lists user commands only, even for admin', async () => {
  for (const from of [BUYER_JID, ADMIN_JID]) {
    const [r] = await send(msg({ chat: from, text: '  HELP ' }));
    assert.ok(r, 'reply expected');
    for (const cmd of ['help', 'menu', 'list', 'payment', 'bayar', 'pay']) assert.match(r.text, new RegExp(cmd));
    for (const adm of ['.setlist', '.dellist', '.setpayment', '.adminhelp', '.close', '.open', '.idgc']) {
      assert.ok(!r.text.includes(adm), `help leaks ${adm}`);
    }
  }
});

test('AC5/AC6/AC7/AC8: menu, product, payment, silence', async () => {
  let [r] = await send(msg({ text: 'menu' }));
  assert.match(r.text, /NETFLIX/);
  [r] = await send(msg({ text: 'List' }));
  assert.match(r.text, /NETFLIX/);

  [r] = await send(msg({ text: 'NETFLIX' }));
  assert.match(r.text, /NETFLIX PREMIUM/);
  assert.ok(r.text.endsWith('\n\nKetik *payment* untuk melakukan pembayaran.'));

  for (const t of ['payment', 'Bayar', 'PAY']) {
    [r] = await send(msg({ text: t }));
    assert.match(r.text, /https:\/\/whatsapp\.com\/channel\/CONTOH_LINK_SALURAN/);
  }

  assert.equal((await send(msg({ text: 'halo kak, ready?' }))).length, 0);
  assert.equal((await send(msg({ text: 'netflix murah' }))).length, 0);
});

test('AC9: .setlist add, update, guide, multi-word, persistence', async () => {
  let [r] = await send(msg({ chat: ADMIN_JID, text: '.setlist Spotify\n*SPOTIFY PREMIUM*\n- Individual 1 Bulan : Rp25.000 (Ready)' }));
  assert.equal(r.text, 'Berhasil menambahkan list baru: spotify');
  assert.equal(readJson('lists').spotify.content, '*SPOTIFY PREMIUM*\n- Individual 1 Bulan : Rp25.000 (Ready)');

  [r] = await send(msg({ chat: ADMIN_JID, text: '.setlist spotify\n*SPOTIFY*\n- Family : Rp15.000' }));
  assert.equal(r.text, 'Berhasil memperbarui list: spotify');

  [r] = await send(msg({ chat: ADMIN_JID, text: '.setlist youtube premium\n*YT PREMIUM*\n- 1 Bulan : Rp10.000' }));
  assert.equal(r.text, 'Berhasil menambahkan list baru: youtube premium');

  [r] = await send(msg({ chat: ADMIN_JID, text: '.setlist canva' }));
  assert.match(r.text, /Format \.setlist salah/);
  [r] = await send(msg({ chat: ADMIN_JID, text: '.setlist\nisi' }));
  assert.match(r.text, /Format \.setlist salah/);

  [r] = await send(msg({ text: 'menu' }));
  assert.match(r.text, /SPOTIFY/);
  assert.match(r.text, /YOUTUBE PREMIUM/);
  [r] = await send(msg({ text: 'YouTube Premium' }));
  assert.match(r.text, /YT PREMIUM/);
});

test('AC10: .dellist and .setpayment', async () => {
  let [r] = await send(msg({ chat: ADMIN_JID, text: '.dellist youtube premium' }));
  assert.equal(r.text, 'Berhasil menghapus list: youtube premium');
  assert.ok(!readJson('lists')['youtube premium']);
  [r] = await send(msg({ chat: ADMIN_JID, text: '.dellist tidakada' }));
  assert.equal(r.text, 'List "tidakada" tidak ditemukan.');

  [r] = await send(msg({ chat: ADMIN_JID, text: '.setpayment ftp://salah' }));
  assert.match(r.text, /http:\/\/ atau https:\/\//);
  [r] = await send(msg({ chat: ADMIN_JID, text: '.setpayment https://whatsapp.com/channel/BARU' }));
  assert.equal(r.text, 'Link pembayaran berhasil diperbarui:\nhttps://whatsapp.com/channel/BARU');
  assert.equal(readJson('config').paymentLink, 'https://whatsapp.com/channel/BARU');
  [r] = await send(msg({ text: 'pay' }));
  assert.match(r.text, /channel\/BARU/);
});

test('AC11/AC12: P receipt then d completion (by reply, by code, by buyer chat)', async () => {
  // Admin replies buyer's proof (self-admin from bot number, in buyer DM).
  const proof = { id: 'PROOF1', image: true, text: 'bukti tf' };
  let [r] = await send(msg({ chat: BUYER_JID, fromMe: true, text: 'P canva 5.000', quoted: proof }));
  assert.match(r.text, /^\*TRANSAKSI DIPROSES - ARTHETIC STORE\*/);
  const code1 = r.text.match(/TRX-\d{6}-\d{3}/)[0];
  assert.match(r.text, /Produk {7}: canva/);
  assert.match(r.text, /Nominal {6}: Rp5\.000/);
  assert.match(r.text, /Waktu {8}: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} WIB/);
  assert.match(r.text, /Status {7}: PROSES/);
  assert.equal(r.options?.quoted?.key?.id, 'PROOF1');
  let orders = readJson('orders');
  const o1 = orders.orders.find((o) => o.code === code1);
  assert.equal(o1.status, 'PROSES');
  assert.equal(o1.buyerJid, BUYER_JID);
  assert.equal(o1.amount, 5000);
  assert.equal(o1.receiptMsgId, r.key.id);
  assert.match(code1, /-001$/);

  // Multi-word product, admin number in DM context of buyer? Use group with admin participant.
  [r] = await send(
    msg({ chat: GROUP_OK, from: ADMIN_JID, text: 'p Netflix 1P1U 35000', quoted: { id: 'PROOF2', participant: BUYER_JID, image: true } })
  );
  const code2 = r.text.match(/TRX-\d{6}-\d{3}/)[0];
  assert.match(code2, /-002$/);
  assert.match(r.text, /Produk {7}: netflix 1p1u/);
  assert.match(r.text, /Rp35\.000/);
  assert.equal(readJson('orders').orders.find((o) => o.code === code2).buyerJid, BUYER_JID);

  // d by replying the receipt (receiptMsgId match)
  const receipt1 = sock.sent.find((s) => s.text.includes(code1));
  [r] = await send(msg({ chat: BUYER_JID, fromMe: true, text: 'D', quoted: { id: receipt1.key.id, text: receipt1.text } }));
  assert.match(r.text, /^\*TRANSAKSI SELESAI - ARTHETIC STORE\*/);
  assert.match(r.text, new RegExp(code1));
  assert.match(r.text, /Waktu Selesai: .* WIB/);
  assert.match(r.text, /Terima kasih telah berbelanja di ARTHETIC STORE/);
  orders = readJson('orders');
  assert.equal(orders.orders.find((o) => o.code === code1).status, 'SELESAI');
  assert.ok(orders.orders.find((o) => o.code === code1).completedAt);

  // d again on same receipt -> not found (already SELESAI)
  [r] = await send(msg({ chat: BUYER_JID, fromMe: true, text: 'd', quoted: { id: receipt1.key.id, text: receipt1.text } }));
  assert.equal(r.text, 'Tidak ditemukan transaksi PROSES untuk diselesaikan.');

  // d <kode> without reply
  [r] = await send(msg({ chat: ADMIN_JID, text: `d ${code2.toLowerCase()}` }));
  assert.match(r.text, /TRANSAKSI SELESAI/);
  assert.equal(readJson('orders').orders.find((o) => o.code === code2).status, 'SELESAI');

  // d replying another buyer message -> latest PROSES of that buyer
  [r] = await send(msg({ chat: BUYER_JID, fromMe: true, text: 'P spotify 25000', quoted: { id: 'PROOF3', text: 'ini bukti' } }));
  const code3 = r.text.match(/TRX-\d{6}-\d{3}/)[0];
  [r] = await send(msg({ chat: BUYER_JID, fromMe: true, text: 'd', quoted: { id: 'CHAT9', text: 'kak sudah?' } }));
  assert.match(r.text, new RegExp(code3));
  assert.equal(readJson('orders').orders.find((o) => o.code === code3).status, 'SELESAI');

  // d replying with nothing PROSES left
  [r] = await send(msg({ chat: BUYER_JID, fromMe: true, text: 'd', quoted: { id: 'CHAT10', text: 'makasih' } }));
  assert.equal(r.text, 'Tidak ditemukan transaksi PROSES untuk diselesaikan.');
});

test('P/d ignore rules', async () => {
  // `p` alone replying, `d` without reply, P without quote -> silent
  assert.equal((await send(msg({ chat: ADMIN_JID, text: 'p', quoted: { id: 'X1', text: 'halo' } }))).length, 0);
  assert.equal((await send(msg({ chat: ADMIN_JID, text: 'd' }))).length, 0);
  assert.equal((await send(msg({ chat: ADMIN_JID, text: 'P canva 5000' }))).length, 0);
  assert.equal((await send(msg({ chat: ADMIN_JID, text: 'P canva 0', quoted: { id: 'X2' } }))).length, 0);
});

test('Daily counter resets on date change', async () => {
  await store.update('orders', (d) => {
    d.lastDate = '2000-01-01';
    d.dailyCounter = 41;
  });
  const [r] = await send(msg({ chat: ADMIN_JID, text: 'P test 1000', quoted: { id: 'PX' } }));
  assert.match(r.text, /TRX-\d{6}-001/);
});

test('AC13: group filter + .idgc from admin in unlisted group', async () => {
  assert.equal((await send(msg({ chat: GROUP_NO, from: BUYER_JID, text: 'menu' }))).length, 0);
  assert.equal((await send(msg({ chat: GROUP_NO, from: ADMIN_JID, text: 'menu' }))).length, 0);
  assert.equal((await send(msg({ chat: GROUP_NO, from: ADMIN_JID, text: '.adminhelp' }))).length, 0);
  let [r] = await send(msg({ chat: GROUP_NO, from: ADMIN_JID, text: '.idgc' }));
  assert.match(r.text, new RegExp(GROUP_NO));
  assert.equal((await send(msg({ chat: GROUP_NO, from: BUYER_JID, text: '.idgc' }))).length, 0);

  [r] = await send(msg({ chat: GROUP_OK, from: BUYER_JID, text: 'menu' }));
  assert.match(r.text, /KATALOG/);
  assert.equal(r.options?.quoted?.key?.remoteJid, GROUP_OK);

  [r] = await send(msg({ chat: ADMIN_JID, text: '.idgc' }));
  assert.equal(r.text, 'Perintah .idgc hanya bisa digunakan di dalam grup.');
});

test('AC14: .close / .open', async () => {
  let [r] = await send(msg({ chat: GROUP_OK, from: ADMIN_JID, text: '.close' }));
  assert.equal(r.text, 'Grup ditutup. Hanya admin yang dapat mengirim pesan.');
  [r] = await send(msg({ chat: GROUP_OK, from: ADMIN_JID, text: '.open' }));
  assert.equal(r.text, 'Grup dibuka. Semua anggota dapat mengirim pesan.');
  assert.deepEqual(sock.groupCalls.map((c) => c.mode), ['announcement', 'not_announcement']);

  sock.failGroup = true;
  [r] = await send(msg({ chat: GROUP_OK, from: ADMIN_JID, text: '.close' }));
  assert.equal(r.text, 'Gagal mengubah pengaturan grup. Pastikan nomor bot sudah dijadikan admin grup.');
  sock.failGroup = false;

  [r] = await send(msg({ chat: ADMIN_JID, text: '.open' }));
  assert.equal(r.text, 'Perintah ini hanya bisa digunakan di dalam grup.');
});

test('AC15: non-admin admin commands ignored', async () => {
  const listsBefore = JSON.stringify(readJson('lists'));
  const ordersBefore = readJson('orders').orders.length;
  for (const text of ['.setlist hack\nisi', '.dellist netflix', '.setpayment https://evil.com', '.close', '.open', '.idgc', '.adminhelp']) {
    assert.equal((await send(msg({ chat: GROUP_OK, from: BUYER_JID, text }))).length, 0, text);
    assert.equal((await send(msg({ chat: BUYER_JID, text }))).length, 0, text);
  }
  assert.equal((await send(msg({ chat: BUYER_JID, text: 'P canva 5000', quoted: { id: 'Q' } }))).length, 0);
  assert.equal((await send(msg({ chat: BUYER_JID, text: 'd', quoted: { id: 'Q' } }))).length, 0);
  assert.equal(JSON.stringify(readJson('lists')), listsBefore);
  assert.equal(readJson('orders').orders.length, ordersBefore);
  assert.equal(sock.groupCalls.length, 2);
});

test('Admin via LID participant in group is recognized', async () => {
  const [r] = await send(msg({ chat: GROUP_OK, from: ADMIN_LID, text: '.adminhelp' }));
  assert.match(r.text, /PERINTAH ADMIN/);
});

test('Loop guard: bot own replies & non-command fromMe ignored', async () => {
  const last = sock.sent[sock.sent.length - 1];
  const echo = { key: { ...last.key }, message: { conversation: last.text }, messageTimestamp: Math.floor(Date.now() / 1000) };
  assert.equal((await send(echo)).length, 0);
  assert.equal((await send(msg({ chat: BUYER_JID, fromMe: true, text: 'menu' }))).length, 0);
  assert.equal((await send(msg({ chat: BUYER_JID, fromMe: true, text: '*TRANSAKSI DIPROSES - ARTHETIC STORE*\nKode Antrean : TRX-261219-001' }))).length, 0);
  // Simulated echo of a fresh `.adminhelp` reply sent by bot
  const [r] = await send(msg({ chat: ADMIN_JID, text: '.adminhelp' }));
  assert.equal((await send({ key: { ...r.key }, message: { conversation: r.text }, messageTimestamp: Math.floor(Date.now() / 1000) })).length, 0);
});

test('Status broadcast & empty text ignored; caption text processed', async () => {
  assert.equal((await send(msg({ chat: 'status@broadcast', text: 'menu' }))).length, 0);
  assert.equal((await send({ key: { remoteJid: BUYER_JID, id: 'E1', fromMe: false }, message: { imageMessage: {} } })).length, 0);
  const [r] = await send(msg({ text: 'menu', image: true }));
  assert.match(r.text, /KATALOG/);
});

test('Persistence: data survives module reload (restart)', async () => {
  const fresh = await import(`../src/storage/jsonStore.js?reload=${Date.now()}`);
  const lists = await fresh.read('lists');
  assert.ok(lists.spotify);
  const config = await fresh.read('config');
  assert.equal(config.paymentLink, 'https://whatsapp.com/channel/BARU');
});

test('Concurrent updates are serialized (no lost writes)', async () => {
  await Promise.all(
    Array.from({ length: 25 }, (_, i) =>
      store.update('lists', (l) => {
        l[`app${i}`] = { content: `c${i}`, updatedAt: new Date().toISOString() };
      })
    )
  );
  const lists = readJson('lists');
  for (let i = 0; i < 25; i++) assert.ok(lists[`app${i}`], `app${i}`);
  assert.equal(fs.readdirSync(TMP).filter((f) => f.endsWith('.tmp')).length, 0);
});
