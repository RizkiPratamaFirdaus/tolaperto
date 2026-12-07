-- ============================================================
-- TO, LAPER TO — REALTIME AUTO SYNC v5.5
-- Jalankan SEKALI di Supabase SQL Editor.
-- Aman dijalankan ulang. Tidak menghapus data.
--
-- Tujuan:
-- Dashboard Yanto & karyawan otomatis ter-update saat ada:
-- - order baru / update / delete
-- - pembayaran baru / update / delete
-- - perubahan restoran / foto menu
-- - perubahan menu / harga / aktif-nonaktif
-- - perubahan profil
-- ============================================================

do $$
declare
  t text;
begin
  foreach t in array array['orders','payments','restaurants','menu_items','profiles']
  loop
    if exists (
      select 1 from information_schema.tables
      where table_schema='public' and table_name=t
    ) and not exists (
      select 1 from pg_publication_tables
      where pubname='supabase_realtime'
        and schemaname='public'
        and tablename=t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Verifikasi: idealnya muncul 5 tabel di bawah.
select schemaname, tablename
from pg_publication_tables
where pubname='supabase_realtime'
  and schemaname='public'
  and tablename in ('orders','payments','restaurants','menu_items','profiles')
order by tablename;
