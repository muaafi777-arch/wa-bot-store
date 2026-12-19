const TIME_ZONE = 'Asia/Jakarta';

/**
 * Get date/time parts in WIB.
 * @param {Date} date
 */
function wibParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return { year: get('year'), month: get('month'), day: get('day'), hour, minute: get('minute') };
}

/** "2026-12-19" (WIB) */
export function wibDateKey(date = new Date()) {
  const p = wibParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "261219" (WIB) */
export function wibCompactDate(date = new Date()) {
  const p = wibParts(date);
  return `${p.year.slice(-2)}${p.month}${p.day}`;
}

/** "19/12/2026 18:30 WIB" */
export function formatWibDateTime(date = new Date()) {
  const p = wibParts(date);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute} WIB`;
}

/** 5000 -> "Rp5.000" */
export function formatRupiah(amount) {
  const n = Math.round(Number(amount) || 0);
  return `Rp${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export function helpMessage(storeName) {
  return [
    `*BANTUAN - ${storeName}*`,
    '',
    'Daftar perintah yang bisa kamu gunakan:',
    '',
    '1. *help*',
    '   Menampilkan pesan bantuan ini.',
    '   Contoh: help',
    '',
    '2. *menu* / *list*',
    '   Menampilkan daftar layanan premium yang tersedia.',
    '   Contoh: menu',
    '',
    '3. *<nama aplikasi>*',
    '   Menampilkan jenis akun dan harga layanan tersebut.',
    '   Contoh: netflix',
    '',
    '4. *payment* / *bayar* / *pay*',
    '   Menampilkan link saluran pembayaran.',
    '   Contoh: payment',
    '',
    'Setelah membayar, kirim bukti transfer di chat ini lalu tunggu admin memproses pesananmu.',
  ].join('\n');
}

/**
 * @param {string} storeName
 * @param {string[]} appNames sorted names
 */
export function menuMessage(storeName, appNames) {
  if (appNames.length === 0) {
    return `*KATALOG ${storeName}*\n\nMaaf, katalog layanan belum tersedia saat ini. Silakan cek kembali nanti.`;
  }
  const lines = appNames.map((name, i) => `${i + 1}. ${name.toUpperCase()}`);
  return [
    `*KATALOG ${storeName}*`,
    '',
    ...lines,
    '',
    'Ketik *nama aplikasi* untuk cek jenis akun & harga (contoh: *' + appNames[0] + '*).',
    'Ketik *payment* untuk melakukan pembayaran.',
  ].join('\n');
}

export function productMessage(content) {
  return `${content}\n\nKetik *payment* untuk melakukan pembayaran.`;
}

export function paymentMessage(storeName, link) {
  return [
    `*PEMBAYARAN - ${storeName}*`,
    '',
    'Silakan lakukan pembayaran melalui saluran berikut:',
    link,
    '',
    'Setelah transfer, kirim *bukti pembayaran* ke chat ini dan admin akan segera memproses pesananmu.',
  ].join('\n');
}

export function setlistGuide() {
  return [
    '*Format .setlist salah.*',
    '',
    'Gunakan:',
    '.setlist <nama_app>',
    '<baris isi jenis akun dan harga>',
    '',
    'Contoh:',
    '.setlist spotify',
    '*SPOTIFY PREMIUM*',
    '- Individual 1 Bulan : Rp25.000 (Ready)',
    '- Family Plan 1 Bulan : Rp15.000 (Ready)',
  ].join('\n');
}

export function adminHelpMessage(storeName) {
  return [
    `*PERINTAH ADMIN - ${storeName}*`,
    '',
    '*.setlist <nama_app>* + isi di baris berikutnya',
    '  Tambah/update layanan.',
    '  Contoh:',
    '  .setlist spotify',
    '  *SPOTIFY PREMIUM*',
    '  - Individual 1 Bulan : Rp25.000 (Ready)',
    '',
    '*.dellist <nama_app>*',
    '  Hapus layanan. Contoh: .dellist spotify',
    '',
    '*.setpayment <url>*',
    '  Ubah link saluran pembayaran.',
    '  Contoh: .setpayment https://whatsapp.com/channel/xxxx',
    '',
    '*.close* / *.open*',
    '  Tutup/buka grup (bot harus admin grup).',
    '',
    '*.idgc*',
    '  Tampilkan ID grup untuk ALLOWED_GROUPS di .env.',
    '',
    '*P <produk> <nominal>* (reply bukti bayar)',
    '  Kirim struk transaksi diproses.',
    '  Contoh: P canva 5000 | P netflix 1p1u 35000',
    '',
    '*d* (reply struk/pesan pembeli) atau *d <kode>*',
    '  Kirim struk transaksi selesai.',
    '  Contoh: d | d TRX-261219-001',
    '',
    '*.adminhelp*',
    '  Tampilkan pesan ini.',
  ].join('\n');
}

/**
 * Receipt for PROSES status.
 * @param {string} storeName
 * @param {{code:string, product:string, amount:number, createdAt:string}} order
 */
export function processReceipt(storeName, order) {
  return [
    `*TRANSAKSI DIPROSES - ${storeName}*`,
    `Kode Antrean : ${order.code}`,
    `Produk       : ${order.product}`,
    `Nominal      : ${formatRupiah(order.amount)}`,
    `Waktu        : ${formatWibDateTime(new Date(order.createdAt))}`,
    'Status       : PROSES',
    '',
    'Mohon ditunggu, pesanan Anda sedang diproses oleh admin.',
  ].join('\n');
}

/**
 * Receipt for SELESAI status.
 * @param {string} storeName
 * @param {{code:string, product:string, amount:number, completedAt:string}} order
 */
export function doneReceipt(storeName, order) {
  return [
    `*TRANSAKSI SELESAI - ${storeName}*`,
    `Kode Antrean : ${order.code}`,
    `Produk       : ${order.product}`,
    `Nominal      : ${formatRupiah(order.amount)}`,
    `Waktu Selesai: ${formatWibDateTime(new Date(order.completedAt))}`,
    'Status       : SELESAI',
    '',
    `Terima kasih telah berbelanja di ${storeName}. Simpan kode antrean untuk keperluan garansi.`,
  ].join('\n');
}
