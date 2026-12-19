import { env } from '../config/env.js';

/**
 * Extract the phone-number part of a JID.
 * "6281234567890:12@s.whatsapp.net" -> "6281234567890"
 * @param {string | null | undefined} jid
 */
export function jidToNumber(jid) {
  if (!jid || typeof jid !== 'string') return '';
  const [user] = jid.split('@');
  return (user || '').split(':')[0].replace(/\D/g, '');
}

/**
 * Normalize JID: drop device suffix, keep server.
 * "6281:3@s.whatsapp.net" -> "6281@s.whatsapp.net"
 * @param {string | null | undefined} jid
 */
export function normalizeJid(jid) {
  if (!jid || typeof jid !== 'string') return '';
  const [user = '', server = ''] = jid.split('@');
  const cleanUser = user.split(':')[0];
  return server ? `${cleanUser}@${server}` : cleanUser;
}

export const isGroupJid = (jid) => typeof jid === 'string' && jid.endsWith('@g.us');
export const isUserJid = (jid) => typeof jid === 'string' && jid.endsWith('@s.whatsapp.net');
export const isLidJid = (jid) => typeof jid === 'string' && jid.endsWith('@lid');

/**
 * Check whether a phone number belongs to ADMIN_NUMBERS.
 * @param {string} number
 */
export function isAdminNumber(number) {
  const clean = String(number || '').replace(/\D/g, '');
  return clean !== '' && env.adminNumbers.includes(clean);
}

/**
 * Resolve candidate phone numbers for the sender of a message.
 * Handles PN JIDs plus LID (`@lid`) participants via Baileys' alt fields / LID mapping.
 * @param {any} msgKey Baileys WAMessageKey
 * @param {any} [sock]
 * @returns {Promise<string[]>}
 */
export async function resolveSenderNumbers(msgKey, sock) {
  const remoteJid = msgKey?.remoteJid || '';
  const senderJid = msgKey?.participant || remoteJid;
  const candidates = [
    senderJid,
    msgKey?.participantAlt,
    msgKey?.participantPn,
    msgKey?.senderPn,
    isGroupJid(remoteJid) ? null : msgKey?.remoteJidAlt,
  ].filter(Boolean);

  const numbers = new Set();
  for (const jid of candidates) {
    if (isUserJid(jid)) {
      numbers.add(jidToNumber(jid));
    } else if (isLidJid(jid)) {
      const mapping = sock?.signalRepository?.lidMapping;
      if (mapping?.getPNForLID) {
        try {
          const pn = await mapping.getPNForLID(jid);
          if (pn) numbers.add(jidToNumber(pn));
        } catch {
          /* mapping unavailable */
        }
      }
    }
  }
  return [...numbers].filter(Boolean);
}

/**
 * Determine if the message author is an admin.
 * @param {any} msg Baileys WAMessage
 * @param {any} [sock]
 */
export async function isAdminMessage(msg, sock) {
  if (msg?.key?.fromMe) return env.allowSelfAdmin;
  const numbers = await resolveSenderNumbers(msg?.key, sock);
  return numbers.some(isAdminNumber);
}
