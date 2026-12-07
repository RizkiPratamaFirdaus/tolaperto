# To, Laper To v5.9 — Perbaikan saldo & notifikasi

## Isi perubahan
- Fungsi nominal pesanan/pembayaran divalidasi dan dipakai bersama oleh saldo harian, saldo sepanjang waktu, dan rekap bulanan.
- Sarapan: 07.00 WIB Senin–Jumat. Yanto dapat mulai memesan sekitar 07.30 WIB.
- Yanto menerima update saldo setiap karyawan pukul 06.45 dan 19.00 WIB pada Senin–Jumat. Saldo minus berarti kekurangan pembayaran; saldo plus berarti kelebihan pembayaran.
- Pukul 19.00, pesan kekurangan menekankan agar segera transfer ke Yanto.
- Sabtu/Minggu pukul 09.00 WIB hanya mengirim pesan untuk karyawan yang masih kurang bayar. Saldo pas atau lebih tidak dikirim.
- Jadwal server memakai Asia/Jakarta untuk validasi hari, sehingga tidak salah akibat zona waktu UTC.

## Wajib dilakukan di Supabase
1. Buka Supabase Dashboard → SQL Editor.
2. Jalankan seluruh isi `supabase_update_v59_finance_notifications.sql`.
3. Periksa hasil jadwal dengan query verifikasi di bagian bawah file SQL. Pastikan enam job `tlt-*` aktif.
4. Pastikan Edge Function/backend `push-dispatch` yang saat ini digunakan masih aktif dan memproses `push_queue`. SQL hanya memasukkan antrean notifikasi; pengiriman push tetap dilakukan oleh dispatcher yang sudah ada.
5. Pastikan akun Yanto sudah mengizinkan notifikasi dan perangkat Yanto tercatat aktif di `push_devices`. Karyawan juga harus mengaktifkan notifikasi untuk reminder pesanan.

## Deploy frontend
Upload seluruh isi folder hasil ekstrak ZIP ke Cloudflare Pages (atau lakukan deploy production di host yang dipilih). Jangan hanya upload file yang berubah.

## Penting tentang validasi keuangan
Saldo yang dihitung aplikasi adalah: total pembayaran yang tercatat dikurangi total pesanan yang tidak berstatus `cancelled`. Jika transaksi lama salah tanggal, salah nominal, atau belum dicatat, angka tetap perlu direkonsiliasi dari data sumber di menu Pembayaran/Riwayat. Migration ini tidak mengubah transaksi historis secara otomatis.
