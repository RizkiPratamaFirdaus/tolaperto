-- ============================================================
-- TO, LAPER TO v5.9 — FINANCE REMINDERS & WEEKDAY SCHEDULE
-- Jalankan sekali di Supabase SQL Editor setelah migration v5.2/v5.8.
-- Tidak mengubah atau menghapus data pesanan/pembayaran.
-- ============================================================

begin;

-- Reminder makanan hanya Senin–Jumat (berdasarkan kalender Asia/Jakarta).
create or replace function public.queue_meal_reminders(p_meal_type text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
  v_title text;
  v_body text;
  v_count integer := 0;
  r record;
begin
  if extract(isodow from v_date) not between 1 and 5 then return 0; end if;
  if p_meal_type not in ('breakfast','lunch','afternoon') then
    raise exception 'Sesi reminder tidak valid.';
  end if;
  if to_regclass('public.push_queue') is null then return 0; end if;

  if p_meal_type='breakfast' then
    v_title := 'Waktunya sarapan, mas mba ☀️';
    v_body := 'Sudah waktunya sarapan mas mba. Segera pesan ya agar Yanto bisa mulai memesan pukul 07.30 dan makanan cepat datang.';
  elsif p_meal_type='lunch' then
    v_title := 'Waktunya makan siang, mas mba 🍱';
    v_body := 'Sudah waktunya makan siang mas mba, segera pesan sebelum jam 11 agar makanan cepat datang.';
  else
    v_title := 'Waktunya makan sore, mas mba 🌤️';
    v_body := 'Sudah waktunya makan sore mas mba, segera pesan sebelum jam 3 agar makanan cepat datang.';
  end if;

  for r in
    select p.id from public.profiles p
    where p.role='employee'
      and not exists (
        select 1 from public.orders o
        where o.user_id=p.id and o.order_date=v_date
          and o.meal_type=p_meal_type and o.status <> 'cancelled'
      )
  loop
    insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
    values(r.id,v_title,v_body,
      jsonb_build_object('type','meal_reminder','meal_type',p_meal_type,'date',v_date::text,'url','/'),
      'meal-reminder:'||v_date::text||':'||p_meal_type||':'||r.id::text)
    on conflict(dedupe_key) do nothing;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

-- Kirim ringkasan saldo per karyawan kepada setiap akun Yanto.
-- Saldo = total pembayaran - total pesanan aktif. Negatif berarti karyawan masih kurang bayar.
create or replace function public.queue_yanto_balance_updates(p_slot text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
  v_dow integer := extract(isodow from (now() at time zone 'Asia/Jakarta'))::integer;
  v_balance numeric;
  v_amount text;
  v_title text;
  v_body text;
  v_count integer := 0;
  y record;
  e record;
begin
  if p_slot not in ('morning','evening','weekend') then
    raise exception 'Slot notifikasi saldo tidak valid.';
  end if;
  if to_regclass('public.push_queue') is null then return 0; end if;

  if p_slot in ('morning','evening') and v_dow not between 1 and 5 then return 0; end if;
  if p_slot='weekend' and v_dow not in (6,7) then return 0; end if;

  for y in select id from public.profiles where role='yanto'
  loop
    for e in select id, full_name from public.profiles where role='employee' order by full_name
    loop
      select
        coalesce((select sum(p.amount) from public.payments p where p.user_id=e.id and p.amount > 0),0)
        - coalesce((select sum(o.unit_price * o.quantity) from public.orders o where o.user_id=e.id and o.status <> 'cancelled' and o.unit_price >= 0 and o.quantity > 0),0)
      into v_balance;

      -- Weekend: hanya kirim bila masih ada kekurangan. Saldo pas/lebih tidak dikirim.
      if p_slot='weekend' and v_balance >= 0 then continue; end if;
      -- Hari kerja: jangan mengirim notifikasi yang tidak memuat selisih.
      if p_slot in ('morning','evening') and v_balance = 0 then continue; end if;

      v_amount := replace(to_char(round(abs(v_balance)),'FM999,999,999,999,990'),',','.');
      if v_balance < 0 then
        v_title := case when p_slot='evening' or p_slot='weekend'
          then '⚠️ Pengingat kekurangan pembayaran' else 'Update saldo karyawan' end;
        if p_slot='evening' then
          v_body := e.full_name||' masih memiliki kekurangan pembayaran Rp'||v_amount||'. Mohon segera transfer ke Yanto malam ini dan kirim bukti transfer.';
        elsif p_slot='weekend' then
          v_body := e.full_name||' masih memiliki kekurangan pembayaran Rp'||v_amount||'. Mohon segera transfer ke Yanto.';
        else
          v_body := 'Update saldo '||e.full_name||': masih kurang Rp'||v_amount||' dari total transaksi. Mohon ditindaklanjuti.';
        end if;
      else
        v_title := 'Update saldo karyawan';
        v_body := 'Update saldo '||e.full_name||': terdapat uang lebih Rp'||v_amount||' (pembayaran melebihi total pesanan).';
      end if;

      insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
      values(y.id,v_title,v_body,
        jsonb_build_object('type','employee_balance_update','slot',p_slot,'date',v_date::text,
          'employee_id',e.id::text,'employee_name',e.full_name,'balance',v_balance,'url','/'),
        'balance-update:'||v_date::text||':'||p_slot||':'||e.id::text||':'||y.id::text)
      on conflict(dedupe_key) do nothing;
      if found then v_count := v_count + 1; end if;
    end loop;
  end loop;
  return v_count;
end;
$$;

commit;

-- pg_cron memakai UTC. Fungsi di atas memvalidasi hari berdasarkan WIB.
create extension if not exists pg_cron;
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname in (
    'tlt-reminder-breakfast','tlt-reminder-lunch','tlt-reminder-afternoon',
    'tlt-balance-morning','tlt-balance-evening','tlt-balance-weekend'
  ) loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 07.00 WIB = 00.00 UTC (fungsi hanya mengirim Senin–Jumat)
select cron.schedule('tlt-reminder-breakfast','0 0 * * *',$$select public.queue_meal_reminders('breakfast');$$);
-- 10.30 WIB = 03.30 UTC
select cron.schedule('tlt-reminder-lunch','30 3 * * *',$$select public.queue_meal_reminders('lunch');$$);
-- 14.30 WIB = 07.30 UTC
select cron.schedule('tlt-reminder-afternoon','30 7 * * *',$$select public.queue_meal_reminders('afternoon');$$);
-- 06.45 WIB = 23.45 UTC; fungsi hanya mengirim Senin–Jumat WIB
select cron.schedule('tlt-balance-morning','45 23 * * *',$$select public.queue_yanto_balance_updates('morning');$$);
-- 19.00 WIB = 12.00 UTC; fungsi hanya mengirim Senin–Jumat WIB
select cron.schedule('tlt-balance-evening','0 12 * * *',$$select public.queue_yanto_balance_updates('evening');$$);
-- 09.00 WIB = 02.00 UTC; fungsi hanya mengirim Sabtu–Minggu WIB dan hanya untuk saldo minus
select cron.schedule('tlt-balance-weekend','0 2 * * *',$$select public.queue_yanto_balance_updates('weekend');$$);

notify pgrst, 'reload schema';

-- Verifikasi jadwal:
-- select jobname, schedule, active from cron.job where jobname like 'tlt-%' order by jobname;
-- Tes manual (akan membuat push_queue jika memenuhi syarat):
-- select public.queue_yanto_balance_updates('morning');
-- select public.queue_yanto_balance_updates('evening');
-- select public.queue_yanto_balance_updates('weekend');
