# To, Laper To v5.8

## Perubahan
- Perpindahan menu/halaman dirender langsung dari data di memori, tidak lagi menunggu Supabase sebelum layar berganti.
- Smart Realtime tetap aktif. Jika data sudah lama, refresh berjalan setelah halaman baru tampil dan tidak menghapus input yang sedang diketik.
- Tombol install PWA dipindah ke header, berupa ikon download saja di sebelah Cart.
- Klik ikon download membuka tutorial singkat Android dan iPhone/iPad.
- Wordmark `To, Laper To` diberi ruang kanan tambahan agar huruf terakhir tidak terpotong.
- Riwayat pesanan karyawan memiliki filter tanggal. Jika filter kosong, tampil 12 pesanan terakhir.
- PWA Android/iOS, notifikasi, Cart otomatis, dan realtime v5.7 tetap dipertahankan.

## Deploy
1. Upload seluruh isi ZIP v5.8 ke Netlify sebagai production deploy.
2. Tidak ada SQL baru untuk v5.8. Jika `SUPABASE_REALTIME_SYNC_V55.sql` sudah dijalankan, tidak perlu diulang.
3. Tutup lalu buka ulang PWA / lakukan hard refresh.
4. Inspect harus menunjukkan `app.js?v=20260916-v58`.
