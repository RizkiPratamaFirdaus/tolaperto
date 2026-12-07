# Deploy To, Laper To v5.9 ke Cloudflare Pages (gratis)

Cloudflare Pages menyediakan hosting static HTTPS dan domain `*.pages.dev`. Untuk paket aplikasi ini, tidak diperlukan build command karena file HTML/CSS/JS langsung di-host. Permintaan asset statis pada Free plan tidak dikenakan biaya dan tidak terbatas menurut dokumentasi Cloudflare. Logo/badge Netlify yang muncul dari antarmuka Netlify tidak akan ditampilkan pada domain Cloudflare Pages.

## A. Deploy
1. Buat/login akun di https://dash.cloudflare.com/.
2. Buka **Workers & Pages** → **Create** → **Pages** → **Upload assets** (Direct Upload).
3. Beri nama project, misalnya `to-laper-to`.
4. Upload ZIP langsung (dashboard mendukung ZIP) atau ekstrak lalu upload seluruh isi folder sebagai root website. Pastikan `index.html`, `app.js`, `config.js`, `sw.js`, `manifest.webmanifest`, folder `icons/`, `assets/`, dan `ios-splash/` berada langsung pada root/folder yang di-upload, bukan terbungkus satu folder tambahan.
5. Klik **Deploy site**. Cloudflare akan memberikan alamat seperti `https://to-laper-to.pages.dev`.
6. Buka alamat tersebut dan tambahkan `/pwa-check-final.html`. Pastikan manifest valid dan service worker aktif.

**Catatan:** Direct Upload cocok untuk deploy manual seperti ini. Dokumentasi Cloudflare menyebut project Direct Upload tidak dapat diubah menjadi Git integration; jika nanti ingin auto-deploy dari GitHub, perlu membuat project Pages baru. Batas Free saat ini jauh di atas ukuran aplikasi ini (20.000 file per site, 25 MiB per file).

## B. Perbarui URL Supabase Auth
Di Supabase Dashboard → **Authentication** → **URL Configuration**:
- Site URL: `https://NAMA-PROJECT.pages.dev/`
- Redirect URLs: tambahkan `https://NAMA-PROJECT.pages.dev/**`
- Jangan hapus URL produksi lama sampai domain baru selesai diuji.

## C. Migrasi notifikasi dan perhitungan saldo
1. Di Supabase Dashboard → **SQL Editor**, jalankan `supabase_update_v59_finance_notifications.sql`.
2. Jalankan query verifikasi di bagian bawah file SQL. Pastikan enam job `tlt-*` aktif.
3. Pastikan Edge Function `push-dispatch` yang sudah digunakan aplikasi tetap aktif dan memproses `push_queue`. Migration SQL membuat antrean terjadwal; ia tidak menggantikan dispatcher pengiriman push.
4. Pastikan akun Yanto sudah login, mengizinkan notifikasi, dan perangkatnya tercatat aktif pada `push_devices`. Semua karyawan juga perlu mengaktifkan notifikasi untuk reminder pemesanan.

## D. Uji sebelum dibagikan
- Login sebagai Yanto dan satu akun karyawan uji.
- Buat pesanan uji, catat pembayaran sebagian, lalu cocokkan saldo: **pembayaran kumulatif − pesanan aktif kumulatif**.
- Catat pembayaran yang melunasi kekurangan dan pastikan saldo menjadi nol. Catat pembayaran berlebih dan pastikan saldo menjadi positif.
- Periksa bahwa pesanan `cancelled` tidak ikut dihitung.
- Periksa notifikasi melalui pemanggilan fungsi SQL manual (komentar query di akhir migration) dan tabel `push_queue`. Jangan menguji notifikasi massal ke seluruh karyawan tanpa pemberitahuan terlebih dahulu.
- Setiap user harus membuka domain baru, login, lalu mengaktifkan push sekali lagi karena subscription Web Push terikat ke domain/origin.

## E. PWA di perangkat
- Android: buka domain `pages.dev` di Chrome → menu browser → **Install app / Tambahkan ke layar utama**.
- iPhone/iPad: buka di Safari → **Bagikan** → **Add to Home Screen / Tambahkan ke Layar Utama**.

## Keamanan
- `config.js` boleh berisi Supabase URL dan anon/public key.
- Jangan pernah memasukkan `service_role` key, Firebase Admin service-account JSON, private VAPID key, atau secret Edge Function ke folder website publik.
- ZIP ini tidak berisi kode sumber Edge Function `push-dispatch`; backend yang sudah ada tetap diperlukan.
