import { normalizeMessageContent, getContentType } from '@whiskeysockets/baileys';
import { env } from '../config/env.js';
import { isAdminMessage, isGroupJid } from '../utils/auth.js';
import { handleAdminCommand, isAdminCommandText } from '../commands/adminCommands.js';
import { handleUserCommand } from '../commands/userCommands.js';

/**
 * Extract text from a Baileys message content.
 * @param {any} content normalized message content
 */
export function extractText(content) {
  if (!content) return '';
  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    ''
  );
}

/**
 * Extract quoted (replied) message info.
 * @param {any} content normalized message content
 */
export function extractQuoted(content) {
  if (!content) return null;
  const type = getContentType(content);
  const contextInfo = type ? content[type]?.contextInfo : null;
  if (!contextInfo?.quotedMessage) return null;
  const quotedContent = normalizeMessageContent(contextInfo.quotedMessage);
  return {
    stanzaId: contextInfo.stanzaId || null,
    participant: contextInfo.participant || null,
    message: contextInfo.quotedMessage,
    text: extractText(quotedContent),
  };
}

/**
 * Bounded set of message ids sent by the bot (prevents reply loops).
 */
export class SentMessageTracker {
  constructor(limit = 500) {
    this.limit = limit;
    this.ids = new Set();
    this.messages = new Map();
  }

  add(sent) {
    const id = sent?.key?.id;
    if (!id) return;
    this.ids.add(id);
    if (sent.message) this.messages.set(id, sent.message);
    if (this.ids.size > this.limit) {
      const oldest = this.ids.values().next().value;
      this.ids.delete(oldest);
      this.messages.delete(oldest);
    }
  }

  has(id) {
    return Boolean(id) && this.ids.has(id);
  }

  getMessage(id) {
    return this.messages.get(id);
  }
}

/**
 * Build the messages.upsert handler for a socket.
 * @param {any} sock Baileys socket
 * @param {{ logger?: any, tracker?: SentMessageTracker }} [options]
 */
export function createMessageHandler(sock, { logger = console, tracker = new SentMessageTracker() } = {}) {
  async function send(jid, content, options) {
    const sent = await sock.sendMessage(jid, content, options);
    tracker.add(sent);
    return sent;
  }

  /** @param {any} msg */
  async function handleMessage(msg) {
    const remoteJid = msg?.key?.remoteJid;
    if (!remoteJid || !msg.message) return;
    if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@broadcast') || remoteJid.endsWith('@newsletter')) return;

    const content = normalizeMessageContent(msg.message);
    const text = extractText(content);
    if (!text || !text.trim()) return;

    const quoted = extractQuoted(content);
    const fromMe = Boolean(msg.key.fromMe);

    // Own messages: only admin commands (when allowed); never the bot's own replies.
    if (fromMe) {
      if (!env.allowSelfAdmin) return;
      if (tracker.has(msg.key.id)) return;
      if (!isAdminCommandText(text, Boolean(quoted))) return;
    }

    const isGroup = isGroupJid(remoteJid);
    const isAdmin = await isAdminMessage(msg, sock);
    const firstToken = text.trim().split(/\s+/)[0].toLowerCase();

    const reply = (replyText, opts = {}) => {
      const jid = remoteJid;
      let quotedMsg;
      if (opts.quoteOriginal && quoted?.stanzaId) {
        quotedMsg = {
          key: { remoteJid: jid, id: quoted.stanzaId, fromMe: false, participant: quoted.participant || undefined },
          message: quoted.message,
        };
      } else if (isGroup) {
        quotedMsg = msg;
      }
      return send(jid, { text: replyText }, quotedMsg ? { quoted: quotedMsg } : undefined);
    };

    const ctx = { text, remoteJid, quoted, reply, sock, logger, msg };

    // Group filter (ALLOWED_GROUPS). Admin may still use .idgc anywhere.
    if (isGroup && !env.allowedGroups.includes(remoteJid.toLowerCase())) {
      if (isAdmin && firstToken === '.idgc') await handleAdminCommand(ctx);
      return;
    }

    // Private chat filter.
    if (!isGroup && !env.allowPrivate && !isAdmin) return;

    if (isAdmin) {
      const handled = await handleAdminCommand(ctx);
      if (handled || fromMe) return;
      if (text.trim().startsWith('.')) return; // unknown dot command: silent
      if (!isGroup && !env.allowPrivate) return; // DM disabled: admin commands only
    } else if (text.trim().startsWith('.')) {
      return; // non-admin dot command: ignore
    }

    await handleUserCommand(ctx);
  }

  /** @param {{ messages: any[], type: string }} upsert */
  return async function onMessagesUpsert({ messages, type }) {
    for (const msg of messages || []) {
      // 'append' carries history/own-device messages; accept only fresh own messages.
      if (type !== 'notify') {
        const ts = Number(msg?.messageTimestamp || 0) * 1000;
        if (!(type === 'append' && msg?.key?.fromMe && Date.now() - ts < 60_000)) continue;
      }
      try {
        await handleMessage(msg);
      } catch (err) {
        logger.error?.('[handler] Gagal memproses pesan:', err);
      }
    }
  };
}
