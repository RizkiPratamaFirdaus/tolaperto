-- ============================================================
-- TO, LAPER TO — UPDATE UI/MEAL/NOTIFICATION v5.2 (NETLIFY)
-- Aman dijalankan ulang; jalankan bila update v5 sebelumnya belum diterapkan di Supabase SQL Editor.
-- Aman dijalankan ulang. Tidak menghapus order, payment, profile, device, atau menu.
-- ============================================================

begin;

-- 1) Tambah sesi Makan Sore.
alter table public.orders drop constraint if exists orders_meal_type_check;
alter table public.orders add constraint orders_meal_type_check
check (meal_type in ('breakfast','lunch','afternoon'));

-- 2) Karyawan tetap hanya bisa edit pesanan sendiri yang masih pending,
--    sekarang sesi afternoon juga valid.
create or replace function public.validate_employee_order_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  current_price bigint;
  current_restaurant uuid;
  menu_enabled boolean;
  restaurant_enabled boolean;
  actor_is_yanto boolean;
begin
  select exists(select 1 from public.profiles where id=auth.uid() and role='yanto') into actor_is_yanto;
  if actor_is_yanto then return new; end if;

  if old.user_id <> auth.uid() or old.status <> 'pending' then
    raise exception 'Pesanan sudah diproses Yanto dan tidak dapat diedit.';
  end if;

  new.user_id := old.user_id;
  new.status := 'pending';
  new.order_date := old.order_date;
  new.created_at := old.created_at;

  if new.quantity < 1 or new.quantity > 20 then
    raise exception 'Jumlah pesanan harus 1 sampai 20.';
  end if;
  if new.meal_type not in ('breakfast','lunch','afternoon') then
    raise exception 'Sesi pesanan tidak valid.';
  end if;

  if new.order_kind = 'menu' then
    select m.price,m.restaurant_id,m.is_active,r.is_active
      into current_price,current_restaurant,menu_enabled,restaurant_enabled
    from public.menu_items m
    join public.restaurants r on r.id=m.restaurant_id
    where m.id=new.menu_item_id;

    if current_price is null then raise exception 'Menu tidak ditemukan.'; end if;
    if not menu_enabled or not restaurant_enabled then raise exception 'Menu atau tempat sedang nonaktif.'; end if;

    new.unit_price := current_price;
    new.restaurant_id := current_restaurant;
    new.custom_item := null;
    new.custom_place := null;
  else
    if nullif(trim(coalesce(new.custom_item,'')),'') is null then
      raise exception 'Nama item request khusus wajib diisi.';
    end if;
    if nullif(trim(coalesce(new.custom_place,'')),'') is null then
      raise exception 'Tempat beli request khusus wajib diisi.';
    end if;
    new.restaurant_id := null;
    new.menu_item_id := null;
  end if;

  return new;
end;
$$;

-- 3) Helper nama item untuk notifikasi background.
create or replace function public.push_order_item_name(p_order public.orders)
returns text
language plpgsql
stable
set search_path=public
as $$
declare v_name text;
begin
  if p_order.order_kind='custom' then
    return coalesce(nullif(trim(p_order.custom_item),''),'Request khusus');
  end if;
  select m.name into v_name from public.menu_items m where m.id=p_order.menu_item_id;
  return coalesce(v_name,'Menu');
end;
$$;

-- 4) Wording background push dibuat lebih ramah dengan "mas mba".
create or replace function public.queue_order_push_notification()
returns trigger
language plpgsql
security definer
set search_path=public
as $$
declare
  v_employee text;
  v_item text;
  v_actor_yanto boolean := false;
  v_yanto record;
  v_old_price text;
  v_new_price text;
begin
  if to_regclass('public.push_queue') is null then return new; end if;

  select coalesce(p.full_name,'Karyawan') into v_employee
  from public.profiles p where p.id=new.user_id;
  v_employee := coalesce(v_employee,'Karyawan');
  v_item := public.push_order_item_name(new);
  v_actor_yanto := public.is_yanto();

  if tg_op='INSERT' then
    if new.status='pending' then
      for v_yanto in select id from public.profiles where role='yanto' loop
        insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
        values(
          v_yanto.id,
          'Pesanan baru masuk 🍽️',
          'Mas Yanto, '||v_employee||' baru pesan '||v_item||'.',
          jsonb_build_object('type','new_order','order_id',new.id::text,'user_id',new.user_id::text,'url','/'),
          'new-order:'||new.id::text||':'||v_yanto.id::text
        ) on conflict(dedupe_key) do nothing;
      end loop;
    elsif v_actor_yanto then
      insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
      values(
        new.user_id,
        'Pesanan ditambahkan Yanto',
        'Mas mba, Yanto menambahkan '||v_item||' ke pesanan kamu.',
        jsonb_build_object('type','yanto_added_order','order_id',new.id::text,'status',new.status,'url','/'),
        'yanto-added:'||new.id::text
      ) on conflict(dedupe_key) do nothing;
    end if;
    return new;
  end if;

  if old.unit_price is distinct from new.unit_price and v_actor_yanto then
    v_old_price := replace(to_char(coalesce(old.unit_price,0),'FM999,999,999,999,990'),',','.');
    v_new_price := replace(to_char(coalesce(new.unit_price,0),'FM999,999,999,999,990'),',','.');
    insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
    values(
      new.user_id,
      'Ada penyesuaian harga 💰',
      'Mas mba, Yanto menyesuaikan harga '||v_item||' dari Rp'||v_old_price||' menjadi Rp'||v_new_price||'.',
      jsonb_build_object('type','price_adjustment','order_id',new.id::text,'old_price',old.unit_price,'new_price',new.unit_price,'url','/'),
      'price:'||new.id::text||':'||coalesce(new.updated_at,now())::text
    ) on conflict(dedupe_key) do nothing;
  end if;

  if old.status is distinct from new.status and v_actor_yanto then
    insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
    values(
      new.user_id,
      case new.status
        when 'ordered' then 'Pesanan sudah dipesan ✅'
        when 'purchased' then 'Pesanan sudah dibeli 🛍️'
        when 'cancelled' then 'Pesanan dibatalkan'
        else 'Status pesanan diperbarui'
      end,
      case new.status
        when 'ordered' then 'Mas mba, '||v_item||' sudah dikonfirmasi dan dipesan Yanto.'
        when 'purchased' then 'Mas mba, '||v_item||' sudah dibeli. Cek detail pesanan ya.'
        when 'cancelled' then 'Mas mba, '||v_item||' dibatalkan.'
        else 'Mas mba, status '||v_item||' berubah menjadi '||new.status||'.'
      end,
      jsonb_build_object('type','order_status','order_id',new.id::text,'status',new.status,'url','/'),
      'status:'||new.id::text||':'||new.status
    ) on conflict(dedupe_key) do nothing;
  end if;

  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_queue_order_push on public.orders;
create trigger trg_queue_order_push
after insert or update on public.orders
for each row execute procedure public.queue_order_push_notification();

-- 5) Pembayaran: wording background push ikut memakai "mas mba".
create or replace function public.queue_payment_push_notification()
returns trigger
language plpgsql
security definer
set search_path=public
as $$
declare
  v_recorder text := 'Yanto';
  v_method text;
  v_amount text;
begin
  if to_regclass('public.push_queue') is null then return new; end if;

  select coalesce(nullif(trim(p.full_name),''),'Yanto') into v_recorder
  from public.profiles p where p.id=new.recorded_by;
  v_recorder := coalesce(v_recorder,'Yanto');
  v_method := case when new.method='transfer' then 'Transfer' else 'Cash' end;
  v_amount := replace(to_char(new.amount,'FM999,999,999,999,990'),',','.');

  insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
  values(
    new.user_id,
    'Pembayaran masuk 💰',
    'Mas mba, pembayaran Rp'||v_amount||' via '||v_method||' sudah dicatat '||v_recorder||'. Saldo kamu sudah diperbarui.',
    jsonb_build_object('type','payment_received','payment_id',new.id::text,'user_id',new.user_id::text,'amount',new.amount::text,'method',new.method,'recorded_by',new.recorded_by::text,'url','/'),
    'payment:'||new.id::text
  ) on conflict(dedupe_key) do nothing;
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_queue_payment_push on public.payments;
create trigger trg_queue_payment_push
after insert on public.payments
for each row execute procedure public.queue_payment_push_notification();

-- 6) Reminder 3 sesi. Function akan melewati karyawan yang sudah punya
--    order aktif pada sesi tersebut hari ini.
create or replace function public.queue_meal_reminders(p_meal_type text)
returns integer
language plpgsql
security definer
set search_path=public
as $$
declare
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
  v_title text;
  v_body text;
  v_count integer := 0;
  r record;
begin
  if p_meal_type not in ('breakfast','lunch','afternoon') then
    raise exception 'Sesi reminder tidak valid.';
  end if;

  if to_regclass('public.push_queue') is null then return 0; end if;

  if p_meal_type='breakfast' then
    v_title := 'Waktunya sarapan, mas mba ☀️';
    v_body := 'Sudah waktunya sarapan mas mba, segera pesan ya biar Yanto sempat proses dan makanannya cepat datang.';
  elsif p_meal_type='lunch' then
    v_title := 'Waktunya makan siang, mas mba 🍱';
    v_body := 'Sudah waktunya makan siang mas mba, segera pesan ya sebelum jam 11 biar datengnya cepet.';
  else
    v_title := 'Waktunya makan sore, mas mba 🌤️';
    v_body := 'Sudah waktunya makan sore mas mba, segera pesan ya sebelum jam 3 biar datengnya cepet.';
  end if;

  for r in
    select p.id
    from public.profiles p
    where p.role='employee'
      and not exists (
        select 1 from public.orders o
        where o.user_id=p.id
          and o.order_date=v_date
          and o.meal_type=p_meal_type
          and o.status <> 'cancelled'
      )
  loop
    insert into public.push_queue(recipient_user_id,title,body,data,dedupe_key)
    values(
      r.id,
      v_title,
      v_body,
      jsonb_build_object('type','meal_reminder','meal_type',p_meal_type,'date',v_date::text,'url','/'),
      'meal-reminder:'||v_date::text||':'||p_meal_type||':'||r.id::text
    ) on conflict(dedupe_key) do nothing;
    if found then v_count := v_count + 1; end if;
  end loop;

  return v_count;
end;
$$;

commit;

-- 7) Update jadwal server. pg_cron memakai UTC.
create extension if not exists pg_cron;

do $$
declare j record;
begin
  for j in
    select jobid from cron.job
    where jobname in ('tlt-reminder-breakfast','tlt-reminder-lunch','tlt-reminder-afternoon')
  loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 07:45 WIB = 00:45 UTC
select cron.schedule('tlt-reminder-breakfast','45 0 * * *',$$select public.queue_meal_reminders('breakfast');$$);
-- 10:30 WIB = 03:30 UTC
select cron.schedule('tlt-reminder-lunch','30 3 * * *',$$select public.queue_meal_reminders('lunch');$$);
-- 14:30 WIB = 07:30 UTC
select cron.schedule('tlt-reminder-afternoon','30 7 * * *',$$select public.queue_meal_reminders('afternoon');$$);

notify pgrst, 'reload schema';

-- ============================================================
-- VERIFIKASI OPSIONAL
-- ============================================================
-- select conname, pg_get_constraintdef(oid) from pg_constraint
-- where conrelid='public.orders'::regclass and conname='orders_meal_type_check';
--
-- select jobid,jobname,schedule,active from cron.job
-- where jobname in ('tlt-reminder-breakfast','tlt-reminder-lunch','tlt-reminder-afternoon')
-- order by jobname;
--
-- Tes reminder manual (akan masuk push_queue untuk user yang belum pesan sesi itu):
-- select public.queue_meal_reminders('breakfast');
-- select public.queue_meal_reminders('lunch');
-- select public.queue_meal_reminders('afternoon');
