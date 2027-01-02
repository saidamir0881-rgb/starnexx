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
-- When the sale was posted to the Telegram channel.
alter table starnex.orders add column if not exists posted_at timestamptz;
-- The buyer's picture of the transfer, sent to the bot when no bank notice came. The picture itself stays with Telegram.
alter table starnex.orders add column if not exists check_at timestamptz;
alter table starnex.orders add column if not exists check_key text;
alter table starnex.orders add column if not exists check_count integer not null default 0;
alter table starnex.orders add column if not exists rejected_at timestamptz;
alter table starnex.ledger add column if not exists note text;
-- Which gift was ordered (src/app/gifts.ts); its quantity is what it costs in Stars.
alter table starnex.orders add column if not exists gift text;
alter table starnex.orders add column if not exists gift_label text;
-- What Telegram sells, as last seen.
create table if not exists starnex.gifts (
  id text primary key,
  emoji text not null,
  stars integer not null,
  on_sale boolean not null default true,
  updated_at timestamptz not null default now()
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname in ('orders_kind_v2', 'orders_kind_v3', 'orders_kind_v4')) then
    alter table starnex.orders drop constraint if exists orders_kind_check;
    alter table starnex.orders add constraint orders_kind_v2 check (kind in ('stars','gift','balance'));
  end if;
end $$;
alter table starnex.ledger add column if not exists admin_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname in ('ledger_type_v2', 'ledger_type_v3')) then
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

create table if not exists starnex.deliveries (
  order_id uuid primary key references starnex.orders(id),
  state text not null check (state in ('queued','preparing','sending','landed','done','failed','review','cancelled')),
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  boc text,
  body_hash text,
  seqno bigint,
  valid_until bigint,
  pay_to text,
  pay_nano bigint,
  cost bigint,
  confirm jsonb,
  sent_at timestamptz,
  landed_at timestamptz,
  error text,
  updated_at timestamptz not null default now()
);
-- A gift is given from the shop's Telegram account. 'topup': its Stars are being bought first; 'gift': the gift itself is being paid.
alter table starnex.deliveries add column if not exists stage text;
alter table starnex.deliveries add column if not exists bought integer;
alter table starnex.deliveries add column if not exists form_id text;
-- One wallet, one payment at a time, even while two servers overlap during a deploy.
create unique index if not exists deliveries_active on starnex.deliveries((true)) where state in ('preparing','sending','landed');

-- Who opened the shop on which day (Tashkent).
create table if not exists starnex.visits (
  day date not null,
  user_id bigint not null references starnex.users(id),
  primary key (day, user_id)
);
-- What the shop's wallet held in the morning.
create table if not exists starnex.wallet_days (day date primary key, ton numeric not null, stars integer not null);
-- What admins did in the panel and with the bot's buttons.
create table if not exists starnex.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_id bigint not null,
  action text not null,
  detail text not null default ''
);
-- Settings that are words, not numbers: the payment card and the note on a closed shop.
create table if not exists starnex.texts (
  name text primary key,
  value text not null,
  updated_by bigint not null,
  updated_at timestamptz not null default now()
);
alter table starnex.users add column if not exists blocked boolean not null default false;
-- Telegram Premium: quantity holds the months; cost_guess is what Fragment asked for it at that moment, in so'm.
alter table starnex.orders add column if not exists cost_guess bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname in ('orders_kind_v3', 'orders_kind_v4')) then
    alter table starnex.orders drop constraint if exists orders_kind_v2;
    alter table starnex.orders add constraint orders_kind_v3 check (kind in ('stars','gift','premium','balance'));
  end if;
end $$;
-- Where a customer came from and who invited them, noted once, when the bot first sees them. 'silent': the bot may not write to them.
alter table starnex.users add column if not exists source text;
alter table starnex.users add column if not exists invited_by bigint references starnex.users(id);
alter table starnex.users add column if not exists silent boolean not null default false;
create index if not exists users_invited on starnex.users(invited_by) where invited_by is not null;
create table if not exists starnex.sources (code text primary key, name text not null, created_at timestamptz not null default now());
insert into starnex.sources(code, name) values ('kanal','Telegram kanal'), ('instagram','Instagram'), ('youtube','YouTube') on conflict do nothing;
create table if not exists starnex.promos (
  code text primary key,
  amount bigint not null check (amount > 0),
  max_uses integer not null check (max_uses > 0),
  uses integer not null default 0,
  new_only boolean not null default false,
  active boolean not null default true,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table if not exists starnex.broadcasts (
  id uuid primary key,
  text text not null,
  photo text,
  button boolean not null default true,
  state text not null check (state in ('draft','sending','done','stopped')),
  cursor bigint not null default 0,
  sent integer not null default 0,
  failed integer not null default 0,
  created_by bigint not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ledger_type_v3') then
    alter table starnex.ledger drop constraint if exists ledger_type_v2;
    alter table starnex.ledger add constraint ledger_type_v3 check (type in ('topup','purchase','refund','cashback','weekly_bonus','adjustment','promo','referral'));
  end if;
end $$;
-- When the admin was told that this order has been waiting for too long.
alter table starnex.orders add column if not exists alerted_at timestamptz;
create index if not exists orders_completed on starnex.orders(completed_at) where status = 'completed';
create index if not exists ledger_created on starnex.ledger(created_at);

create table if not exists starnex.reviews (
  order_id uuid primary key references starnex.orders(id),
  user_id bigint not null references starnex.users(id),
  stars integer not null check (stars between 1 and 5),
  text text,
  shown boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists reviews_user on starnex.reviews(user_id, created_at);

-- A rented NFT gift: the order's quantity holds the days, its gift the address. 'rented_at': the market has confirmed the rent, so it is never paid for again.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_kind_v4') then
    alter table starnex.orders drop constraint if exists orders_kind_v3;
    alter table starnex.orders add constraint orders_kind_v4 check (kind in ('stars','gift','premium','nft','balance'));
  end if;
end $$;
create table if not exists starnex.rentals (
  order_id uuid primary key references starnex.orders(id),
  nft text not null,
  per_day bigint not null check (per_day > 0),
  rented_at timestamptz,
  ends_at timestamptz
);
create index if not exists rentals_nft on starnex.rentals(nft);
-- More days for a running rental are an order of their own. 'ends_before': when the rental would have ended without them. 'reminded_at': the renter was told that the end is near.
alter table starnex.rentals add column if not exists extended_from uuid references starnex.orders(id), add column if not exists ends_before timestamptz, add column if not exists reminded_at timestamptz;

-- When customers were told that this gift is on sale.
alter table starnex.gifts add column if not exists announced_at timestamptz;
-- The buyer's words that go with a gift.
alter table starnex.orders add column if not exists note text;
-- A top-up made for one purchase: what to buy once the money is in, the order that came of it, or why there is none.
alter table starnex.orders add column if not exists then_buy jsonb;
alter table starnex.orders add column if not exists then_order uuid references starnex.orders(id);
alter table starnex.orders add column if not exists then_note text;
-- What a sale took off the price: the loss check counts with the full one, because the sale was the admin's own choice.
alter table starnex.orders add column if not exists discount bigint not null default 0;
-- A sale for one customer. "uses": purchases left, null for any number. Ending it keeps the row, so that an open payment still gets its price.
create table if not exists starnex.personal_sales (
  user_id bigint primary key references starnex.users(id),
  stars integer not null default 0, gifts integer not null default 0, premium integer not null default 0,
  until timestamptz, uses integer check (uses >= 0),
  created_by bigint, created_at timestamptz not null default now()
);
-- Bought at the price of a personal sale: it takes no place in a limited one.
alter table starnex.orders add column if not exists personal boolean not null default false;
-- Bought at a regular customer's price: it takes no turn of a personal sale.
alter table starnex.orders add column if not exists loyal boolean not null default false;
-- A sale may take half a percent: these columns began as whole numbers.
do $$ begin
  if (select data_type from information_schema.columns where table_schema = 'starnex' and table_name = 'settings' and column_name = 'value') = 'bigint' then
    alter table starnex.settings alter column value type double precision;
  end if;
  if (select data_type from information_schema.columns where table_schema = 'starnex' and table_name = 'personal_sales' and column_name = 'stars') = 'integer' then
    alter table starnex.personal_sales alter column stars type double precision, alter column gifts type double precision, alter column premium type double precision;
  end if;
end $$;
-- A gift for a chosen hour: when it is to arrive, and when it was handed to the queue (a minute before).
alter table starnex.orders add column if not exists send_at timestamptz;
alter table starnex.orders add column if not exists released_at timestamptz;
-- What the admin wants to remember about a customer. Customers never see it.
alter table starnex.users add column if not exists admin_note text;
-- Who a message is for (see audience.ts), how many they were at the start, and the personal sale that comes with it.
alter table starnex.broadcasts add column if not exists audience text not null default 'all';
alter table starnex.broadcasts add column if not exists people integer;
alter table starnex.broadcasts add column if not exists sale jsonb;
-- The kept file is a video, not a picture.
alter table starnex.broadcasts add column if not exists video boolean not null default false;
-- When the buyer was asked about a top-up they opened and never paid.
alter table starnex.orders add column if not exists nudged_at timestamptz;
-- Every time a customer came into the shop. A break of half an hour makes the next time a new one.
create table if not exists starnex.entries (
  id bigint generated always as identity primary key,
  user_id bigint not null references starnex.users(id),
  at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index if not exists entries_user on starnex.entries(user_id, at desc);

create table if not exists starnex.last_notice (
  id boolean primary key default true check (id),
  received_at timestamptz not null,
  result text not null check (result in ('matched','no_order','unreadable'))
);
commit;
`;
