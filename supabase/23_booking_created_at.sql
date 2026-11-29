-- =====================================================================
-- PART 23: BOOKING CREATED DATE (for the "Download Excel" screen)
--   The bookings table already stores created_at, but the app never received it.
--   This only ADDS one field ('created_at') to the booking JSON. Nothing else changes.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================
create or replace function public._bk_json(bid bigint, detail boolean default false) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', b.id, 'tenant_id', b.tenant_id, 'property_id', b.property_id, 'room_id', b.room_id, 'bed_id', b.bed_id,
    'start_date', b.start_date, 'end_date', b.end_date, 'status', b.status,
    'notice_date', b.notice_date, 'leave_date', b.leave_date, 'out_date', b.out_date,
    'deposit', b.deposit, 'advance', b.advance, 'written_off', b.written_off,
    'settle_mode', b.settle_mode, 'agreement_file_key', b.agreement_file_key,
    'created_at', b.created_at,
    'balance', public._bk_balance(b.id),
    'tenant',   jsonb_build_object('id', t.id, 'name', t.name, 'phone', t.phone),
    'property', jsonb_build_object('id', p.id, 'name', p.name, 'type', p.type),
    'room',     jsonb_build_object('id', r.id, 'room_no', r.room_no),
    'bed',      case when bd.id is null then null else jsonb_build_object('id', bd.id, 'label', bd.label) end)
  || case when detail then jsonb_build_object('summary', public._bk_summary(b.id)) else '{}'::jsonb end
  from bookings b join tenants t on t.id = b.tenant_id join rooms r on r.id = b.room_id
  join properties p on p.id = b.property_id left join beds bd on bd.id = b.bed_id
  where b.id = bid
$$;
