/** Applied on every start, so each statement must be safe to repeat. */
export const schemaSql = `
begin;
select pg_advisory_xact_lock(746100);
create schema if not exists starnex;

create table if not exists starnex.users (
  id bigint primary key,
  username text,
  first_name text,
  balance bigint not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists starnex.orders (
  id uuid primary key,
  user_id bigint not null references starnex.users(id),
  kind text not null check (kind in ('stars','balance')),
  method text not null check (method in ('card','balance')),
  recipient text not null default '',
  quantity integer not null default 0 check (quantity >= 0),
  unit_price bigint not null default 0,
  total bigint not null check (total > 0),
  payment_amount bigint not null check (payment_amount > 0),
  cashback_percent integer not null default 0,
  status text not null check (status in ('awaiting_payment','paid','completed','expired','cancelled','refunded')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  paid_at timestamptz,
  completed_at timestamptz,
  closed_by bigint
);
create unique index if not exists orders_open_amount on starnex.orders(payment_amount) where status = 'awaiting_payment';
create index if not exists orders_user on starnex.orders(user_id, created_at desc);
create index if not exists orders_status on starnex.orders(status, created_at desc);
create index if not exists orders_amount on starnex.orders(payment_amount, created_at desc);

create table if not exists starnex.ledger (
  id bigint generated always as identity primary key,
  key text not null unique,
  user_id bigint not null references starnex.users(id),
  order_id uuid references starnex.orders(id),
  type text not null check (type in ('topup','purchase','refund','cashback','weekly_bonus')),
  amount bigint not null,
  created_at timestamptz not null default now()
);
alter table starnex.ledger add column if not exists note text;
alter table starnex.ledger add column if not exists admin_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ledger_type_v2') then
    alter table starnex.ledger drop constraint if exists ledger_type_check;
    alter table starnex.ledger add constraint ledger_type_v2 check (type in ('topup','purchase','refund','cashback','weekly_bonus','adjustment'));
  end if;
end $$;
create index if not exists ledger_user on starnex.ledger(user_id, created_at desc);

create table if not exists starnex.receipts (
  key text primary key,
  order_id uuid not null unique references starnex.orders(id),
  amount bigint not null,
  paid_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists starnex.settings (
  name text primary key,
  value bigint not null,
  updated_by bigint not null,
  updated_at timestamptz not null default now()
);

create table if not exists starnex.last_notice (
  id boolean primary key default true check (id),
  received_at timestamptz not null,
  result text not null check (result in ('matched','no_order','unreadable'))
);
commit;
`;
