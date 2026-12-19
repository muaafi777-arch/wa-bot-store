# WhatsApp Bot ARTHETIC STORE

Bot WhatsApp berbasis Node.js + [Baileys](https://github.com/WhiskeySockets/Baileys) untuk katalog dan penjualan akun premium (Netflix, Spotify, Canva, dll.). Pembeli bisa melihat katalog, cek harga, dan meminta link pembayaran. Admin mengelola katalog, link pembayaran, serta struk transaksi langsung dari chat WhatsApp.

## Persyaratan

- **Node.js 20 atau lebih baru** (Baileys v7 membutuhkan Node.js 20+).
- Nomor WhatsApp khusus untuk bot (disarankan bukan nomor pribadi utama).

## Instalasi

```bash
cd wa-premium-bot
npm install
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
```

Edit `.env` sesuai kebutuhan (lihat bagian berikut), lalu jalankan:

```bash
npm start
```

Saat pertama kali dijalankan, bot otomatis membuat folder `data/` beserta `config.json`, `lists.json`, dan `orders.json`.

## Konfigurasi `.env`

| Variabel | Keterangan |
|---|---|
| `STORE_NAME` | Nama toko di header menu & struk. Default `ARTHETIC STORE`. |
| `ADMIN_NUMBERS` | Nomor admin, format internasional tanpa `+`/spasi, pisahkan koma. Contoh `6281234567890,6289876543210`. |
| `ALLOW_SELF_ADMIN` | `true` = perintah admin juga bisa dikirim dari nomor bot sendiri. |
| `ALLOW_PRIVATE` | `true` = bot membalas user di chat pribadi. `false` = DM hanya untuk perintah admin. |
| `ALLOWED_GROUPS` | ID grup yang dilayani bot, pisahkan koma. Kosong = tidak ada grup yang dilayani. |
| `USE_PAIRING_CODE` | `false` = login QR Code, `true` = login Pairing Code. |
| `PHONE_NUMBER` | Nomor bot (format internasional) untuk mode Pairing Code. |

Opsional: `LOG_LEVEL` (log Baileys, default `silent`), `DATA_DIR` (default `data`), `AUTH_DIR` (default `auth_info`).

### Cara mengisi `ALLOWED_GROUPS`

1. Masukkan nomor bot ke grup.
2. Dari nomor admin, kirim `.idgc` di grup tersebut. Perintah ini tetap jalan walau grup belum terdaftar.
3. Bot membalas ID grup, contoh `120363123456789012@g.us`.
4. Salin ke `.env`: `ALLOWED_GROUPS=120363123456789012@g.us` (beberapa grup dipisahkan koma).
5. Restart bot (`Ctrl+C`, lalu `npm start`).

Grup yang tidak terdaftar diabaikan sepenuhnya, kecuali `.idgc` dari admin.

## Login

### QR Code (default)

1. `USE_PAIRING_CODE=false`, lalu `npm start`.
2. QR muncul di terminal.
3. Di HP: **WhatsApp > Perangkat tertaut > Tautkan perangkat**, scan QR.

### Pairing Code

1. `USE_PAIRING_CODE=true` dan isi `PHONE_NUMBER` dengan nomor bot (contoh `6281234567890`).
2. `npm start`, kode 8 karakter muncul di terminal.
3. Di HP: **WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon**, masukkan kode.

Sesi tersimpan di `auth_info/`. Jika koneksi putus, bot reconnect otomatis setelah 3 detik. Jika sesi logout, hapus folder `auth_info/` lalu jalankan ulang `npm start`.

## Daftar Perintah

### User

Tidak peka huruf besar/kecil. Pesan lain yang tidak cocok tidak akan dibalas.

| Perintah | Fungsi |
|---|---|
| `help` | Daftar perintah user. |
| `menu` / `list` | Daftar layanan (urut abjad). |
| `<nama_app>` (contoh `netflix`) | Jenis akun & harga layanan tersebut. |
| `payment` / `bayar` / `pay` | Link saluran pembayaran. |

### Admin

Hanya untuk nomor di `ADMIN_NUMBERS` (dan nomor bot jika `ALLOW_SELF_ADMIN=true`). Non-admin diabaikan.

| Perintah | Fungsi |
|---|---|
| `.setlist <nama_app>` + isi di baris berikutnya | Tambah/update layanan. |
| `.dellist <nama_app>` | Hapus layanan. |
| `.setpayment <url>` | Ubah link pembayaran (wajib `http://`/`https://`). |
| `.close` / `.open` | Tutup/buka grup (bot harus admin grup). |
| `.idgc` | Tampilkan ID grup. |
| `.adminhelp` | Daftar perintah admin. |
| Reply bukti bayar dengan `P <produk> <nominal>` | Kirim struk **DIPROSES** + kode antrean `TRX-YYMMDD-NNN`. |
| Reply struk/pesan pembeli dengan `d`, atau `d <kode>` | Kirim struk **SELESAI**. |

Contoh `.setlist`:

```text
.setlist spotify
*SPOTIFY PREMIUM*
- Individual 1 Bulan : Rp25.000 (Ready)
- Family Plan 1 Bulan : Rp15.000 (Ready)
```

Contoh struk: reply bukti transfer dengan `P netflix 1p1u 35000` → produk `netflix 1p1u`, nominal `Rp35.000`. Setelah akun dikirim manual, reply struk tersebut dengan `d` (atau ketik `d TRX-261219-001`).

## Penyimpanan Data

| File | Isi |
|---|---|
| `data/config.json` | `paymentLink`, `storeName`. |
| `data/lists.json` | Katalog layanan (key = nama app huruf kecil). |
| `data/orders.json` | Counter antrean harian & riwayat transaksi (`PROSES`/`SELESAI`). |

Penulisan file memakai *atomic write* (`.tmp` lalu rename) dan antrean per file agar JSON tidak rusak. Kode antrean memakai tanggal zona WIB.

## Struktur Proyek

```text
wa-premium-bot/
├── .env.example
├── .gitignore
├── package.json
├── README.md
├── auth_info/                 # sesi Baileys (auto)
├── data/                      # config.json, lists.json, orders.json (auto)
├── test/                      # simulasi pesan (npm test)
└── src/
    ├── index.js
    ├── config/env.js
    ├── storage/jsonStore.js
    ├── whatsapp/client.js
    ├── handlers/messageHandler.js
    ├── commands/userCommands.js
    ├── commands/adminCommands.js
    └── utils/auth.js, formatter.js
```

## Pengujian

```bash
npm test
```

Menjalankan simulasi pesan (socket palsu, tanpa koneksi WhatsApp) untuk seluruh kriteria penerimaan: perintah user/admin, struk P/d, filter grup & DM, dan persistensi JSON.
