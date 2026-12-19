import * as store from '../storage/jsonStore.js';
import { isGroupJid } from '../utils/auth.js';
import {
  adminHelpMessage,
  setlistGuide,
  processReceipt,
  doneReceipt,
  wibDateKey,
  wibCompactDate,
} from '../utils/formatter.js';
import { getStoreName } from './userCommands.js';

const TRX_PATTERN = /TRX-\d{6}-\d{3,}/i;

/**
 * Parse `P <produk> <nominal>` (case-insensitive).
 * @returns {{ product: string, amount: number } | null}
 */
export function parseProcessCommand(text) {
  const tokens = text.trim().split(/\s+/);
  if (tokens.length < 3 || tokens[0].toLowerCase() !== 'p') return null;
  const rawAmount = tokens[tokens.length - 1];
  if (!/^\d{1,3}([.,]\d{3})+$|^\d+$/.test(rawAmount)) return null;
  const amount = Number(rawAmount.replace(/[.,]/g, ''));
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  const product = tokens.slice(1, -1).join(' ').toLowerCase();
  if (!product) return null;
  return { product, amount };
}

/**
 * Parse `d` / `d <kode>` (case-insensitive).
 * @returns {{ code: string | null } | null}
 */
export function parseDoneCommand(text) {
  const tokens = text.trim().split(/\s+/);
  if (tokens[0]?.toLowerCase() !== 'd') return null;
  if (tokens.length === 1) return { code: null };
  if (tokens.length === 2 && TRX_PATTERN.test(tokens[1]) && tokens[1].match(TRX_PATTERN)[0].length === tokens[1].length) {
    return { code: tokens[1].toUpperCase() };
  }
  return null;
}

/**
 * Whether the text looks like an admin command (used for fromMe filter).
 * @param {string} text
 * @param {boolean} hasQuoted
 */
export function isAdminCommandText(text, hasQuoted) {
  const t = text.trim();
  if (t.startsWith('.')) return true;
  if (hasQuoted && parseProcessCommand(t)) return true;
  const done = parseDoneCommand(t);
  if (done && (done.code || hasQuoted)) return true;
  return false;
}

/** Generate next queue code, mutating orders data. */
function nextOrderCode(data, now) {
  const today = wibDateKey(now);
  if (data.lastDate !== today) {
    data.lastDate = today;
    data.dailyCounter = 0;
  }
  data.dailyCounter = (Number(data.dailyCounter) || 0) + 1;
  return `TRX-${wibCompactDate(now)}-${String(data.dailyCounter).padStart(3, '0')}`;
}

async function cmdSetlist(ctx, rawText) {
  const newlineIdx = rawText.indexOf('\n');
  const firstLine = newlineIdx === -1 ? rawText : rawText.slice(0, newlineIdx);
  const body = newlineIdx === -1 ? '' : rawText.slice(newlineIdx + 1);
  const name = firstLine.trim().split(/\s+/).slice(1).join(' ').trim().toLowerCase();
  const content = body.replace(/^\s*\n/, '').replace(/\s+$/, '');

  if (!name || !content.trim()) {
    await ctx.reply(setlistGuide());
    return;
  }

  const existed = await store.update('lists', (lists) => {
    const had = Object.hasOwn(lists, name);
    lists[name] = { content, updatedAt: new Date().toISOString() };
    return had;
  });

  await ctx.reply(existed ? `Berhasil memperbarui list: ${name}` : `Berhasil menambahkan list baru: ${name}`);
}

async function cmdDellist(ctx, args) {
  const name = args.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!name) {
    await ctx.reply('Format: .dellist <nama_app>\nContoh: .dellist spotify');
    return;
  }
  const removed = await store.update('lists', (lists) => {
    if (!Object.hasOwn(lists, name)) return false;
    delete lists[name];
    return true;
  });
  await ctx.reply(removed ? `Berhasil menghapus list: ${name}` : `List "${name}" tidak ditemukan.`);
}

async function cmdSetpayment(ctx, args) {
  const url = args.trim().split(/\s+/)[0] || '';
  if (!/^https?:\/\/\S+$/i.test(url)) {
    await ctx.reply('Format: .setpayment <url>\nURL wajib diawali http:// atau https://\nContoh: .setpayment https://whatsapp.com/channel/xxxx');
    return;
  }
  await store.update('config', (config) => {
    config.paymentLink = url;
  });
  await ctx.reply(`Link pembayaran berhasil diperbarui:\n${url}`);
}

async function cmdGroupSetting(ctx, mode) {
  if (!isGroupJid(ctx.remoteJid)) {
    await ctx.reply('Perintah ini hanya bisa digunakan di dalam grup.');
    return;
  }
  try {
    await ctx.sock.groupSettingUpdate(ctx.remoteJid, mode);
    await ctx.reply(
      mode === 'announcement'
        ? 'Grup ditutup. Hanya admin yang dapat mengirim pesan.'
        : 'Grup dibuka. Semua anggota dapat mengirim pesan.'
    );
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message }, 'groupSettingUpdate gagal');
    await ctx.reply('Gagal mengubah pengaturan grup. Pastikan nomor bot sudah dijadikan admin grup.');
  }
}

async function cmdIdgc(ctx) {
  if (!isGroupJid(ctx.remoteJid)) {
    await ctx.reply('Perintah .idgc hanya bisa digunakan di dalam grup.');
    return;
  }
  await ctx.reply(`ID grup ini:\n${ctx.remoteJid}\n\nSalin ke ALLOWED_GROUPS di file .env lalu restart bot.`);
}

async function cmdProcess(ctx, parsed) {
  const { quoted } = ctx;
  const buyerJid = isGroupJid(ctx.remoteJid) ? quoted.participant || ctx.remoteJid : ctx.remoteJid;
  const now = new Date();

  const order = await store.update('orders', (data) => {
    if (!Array.isArray(data.orders)) data.orders = [];
    const entry = {
      code: nextOrderCode(data, now),
      buyerJid,
      chatJid: ctx.remoteJid,
      product: parsed.product,
      amount: parsed.amount,
      status: 'PROSES',
      receiptMsgId: null,
      createdAt: now.toISOString(),
      completedAt: null,
    };
    data.orders.push(entry);
    return { ...entry };
  });

  const sent = await ctx.reply(processReceipt(await getStoreName(), order), { quoteOriginal: true });
  const receiptMsgId = sent?.key?.id || null;
  if (receiptMsgId) {
    await store.update('orders', (data) => {
      const target = data.orders.find((o) => o.code === order.code);
      if (target) target.receiptMsgId = receiptMsgId;
    });
  }
}

async function cmdDone(ctx, parsed) {
  const { quoted } = ctx;
  if (!parsed.code && !quoted) return; // `d` without reply & code: ignore

  const completedAt = new Date().toISOString();
  const order = await store.update('orders', (data) => {
    const orders = Array.isArray(data.orders) ? data.orders : [];
    let target = null;

    if (parsed.code) {
      target = orders.find((o) => o.status === 'PROSES' && String(o.code).toUpperCase() === parsed.code);
    } else {
      // Reply to a receipt: match by message id, then by TRX code in quoted text.
      const byId = quoted.stanzaId ? orders.find((o) => o.receiptMsgId && o.receiptMsgId === quoted.stanzaId) : null;
      const codeInText = quoted.text?.match(TRX_PATTERN)?.[0]?.toUpperCase();
      const byCode = codeInText ? orders.find((o) => String(o.code).toUpperCase() === codeInText) : null;
      const identified = byId || byCode;

      if (identified) {
        target = identified.status === 'PROSES' ? identified : null;
      } else {
        // Reply to any other message: latest PROSES order of this buyer/chat.
        const buyerJid = isGroupJid(ctx.remoteJid) ? quoted.participant || null : ctx.remoteJid;
        const candidates = orders.filter(
          (o) =>
            o.status === 'PROSES' &&
            (buyerJid ? o.buyerJid === buyerJid : false) &&
            (o.chatJid ? o.chatJid === ctx.remoteJid : true)
        );
        target = candidates[candidates.length - 1] || null;
      }
    }

    if (!target) return null;
    target.status = 'SELESAI';
    target.completedAt = completedAt;
    return { ...target };
  });

  if (!order) {
    await ctx.reply('Tidak ditemukan transaksi PROSES untuk diselesaikan.');
    return;
  }
  await ctx.reply(doneReceipt(await getStoreName(), order));
}

/**
 * Handle admin command. Caller must ensure sender is admin.
 * Returns true if handled (reply sent or deliberately consumed).
 * @param {{
 *   text: string,
 *   remoteJid: string,
 *   quoted: null | { stanzaId?: string, participant?: string, text?: string, message?: any },
 *   reply: (text: string, opts?: any) => Promise<any>,
 *   sock: any,
 *   logger?: any,
 * }} ctx
 */
export async function handleAdminCommand(ctx) {
  const rawText = ctx.text.replace(/\r\n/g, '\n').trim();
  const firstLine = rawText.split('\n')[0].trim();
  const lowerFirst = firstLine.toLowerCase();

  if (lowerFirst.startsWith('.')) {
    const [cmd] = lowerFirst.split(/\s+/);
    const args = firstLine.slice(cmd.length);
    switch (cmd) {
      case '.setlist':
        await cmdSetlist(ctx, rawText);
        return true;
      case '.dellist':
        await cmdDellist(ctx, args);
        return true;
      case '.setpayment':
        await cmdSetpayment(ctx, args);
        return true;
      case '.close':
        await cmdGroupSetting(ctx, 'announcement');
        return true;
      case '.open':
        await cmdGroupSetting(ctx, 'not_announcement');
        return true;
      case '.idgc':
        await cmdIdgc(ctx);
        return true;
      case '.adminhelp':
        await ctx.reply(adminHelpMessage(await getStoreName()));
        return true;
      default:
        return false;
    }
  }

  if (ctx.quoted) {
    const parsed = parseProcessCommand(rawText);
    if (parsed) {
      await cmdProcess(ctx, parsed);
      return true;
    }
  }

  const done = parseDoneCommand(rawText);
  if (done && (done.code || ctx.quoted)) {
    await cmdDone(ctx, done);
    return true;
  }

  return false;
}
