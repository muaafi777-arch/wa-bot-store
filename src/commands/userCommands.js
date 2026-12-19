import * as store from '../storage/jsonStore.js';
import { env } from '../config/env.js';
import { helpMessage, menuMessage, productMessage, paymentMessage } from '../utils/formatter.js';

export async function getStoreName() {
  const config = await store.read('config');
  return env.storeName || config.storeName || 'ARTHETIC STORE';
}

/**
 * Handle user command. Returns true if a reply was sent.
 * @param {{ text: string, reply: (text: string) => Promise<any> }} ctx
 */
export async function handleUserCommand(ctx) {
  const input = ctx.text.trim().toLowerCase();
  if (!input) return false;

  if (input === 'help') {
    await ctx.reply(helpMessage(await getStoreName()));
    return true;
  }

  if (input === 'menu' || input === 'list') {
    const lists = await store.read('lists');
    const names = Object.keys(lists).sort((a, b) => a.localeCompare(b));
    await ctx.reply(menuMessage(await getStoreName(), names));
    return true;
  }

  if (input === 'payment' || input === 'bayar' || input === 'pay') {
    const config = await store.read('config');
    await ctx.reply(paymentMessage(await getStoreName(), config.paymentLink));
    return true;
  }

  const lists = await store.read('lists');
  if (Object.hasOwn(lists, input) && lists[input]?.content) {
    await ctx.reply(productMessage(lists[input].content));
    return true;
  }

  // Unknown text: stay silent.
  return false;
}
