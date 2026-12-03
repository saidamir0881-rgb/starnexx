-- STARNEX initial schema. Run with Supabase CLI or the SQL editor.
create extension if not exists pgcrypto;

create type public.order_status as enum ('pending','awaiting_payment','payment_confirmed','processing','completed','failed','refunded');
create type public.payment_status as enum ('pending','confirmed','failed','refunded');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint unique,
  telegram_username text,
  display_name text,
  avatar_url text,
  locale text not null default 'uz',
  balance_som bigint not null default 0 check (balance_som >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin','support')),
  created_at timestamptz not null default now()
);
create function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.admin_users where user_id = auth.uid())
$$;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  telegram_username text not null check (telegram_username ~ '^[A-Za-z0-9_]{5,32}$'),
  stars_quantity integer not null check (stars_quantity between 1 and 10000),
  unit_price_som integer not null default 200 check (unit_price_som > 0),
  total_price_som bigint generated always as (stars_quantity::bigint * unit_price_som) stored,
  status public.order_status not null default 'pending',
  payment_status public.payment_status not null default 'pending',
  delivery_status text not null default 'pending' check(delivery_status in ('pending','processing','completed','failed')),
  idempotency_key text,
  provider_order_id text,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, idempotency_key)
);
create index orders_user_created_idx on public.orders(user_id, created_at desc);
create index orders_status_created_idx on public.orders(status, created_at desc);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  user_id uuid not null references public.profiles(id),
  provider text not null default 'mock',
  provider_payment_id text,
  amount_som bigint not null check(amount_som > 0),
  status public.payment_status not null default 'pending',
  idempotency_key text unique,
  provider_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  order_id uuid references public.orders(id),
  payment_id uuid references public.payments(id),
  type text not null check(type in ('deposit','purchase','refund','cashback','adjustment')),
  amount_som bigint not null,
  status text not null default 'pending' check(status in ('pending','posted','reversed')),
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.star_products (
  id uuid primary key default gen_random_uuid(),
  quantity integer not null unique check(quantity > 0),
  active boolean not null default true,
  label text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.settings(key,value) values ('price_per_star_som','200'::jsonb),('min_stars','1'::jsonb),('max_stars','10000'::jsonb) on conflict do nothing;
insert into public.star_products(quantity,sort_order,label) values (50,1,null),(75,2,null),(100,3,null),(180,4,null),(250,5,'Ommabop'),(350,6,null),(500,7,null),(750,8,null),(1000,9,null) on conflict do nothing;

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id),
  referred_user_id uuid not null unique references public.profiles(id),
  status text not null default 'pending' check(status in ('pending','qualified','rewarded')),
  reward_som bigint not null default 0 check(reward_som >= 0),
  created_at timestamptz not null default now()
);
create table public.bonuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  type text not null,
  amount_som bigint not null check(amount_som >= 0),
  status text not null default 'pending' check(status in ('pending','credited','expired')),
  description text,
  created_at timestamptz not null default now()
);
create table public.leaderboard (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  period_start date not null,
  period_end date not null,
  stars_purchased bigint not null default 0,
  rank integer,
  reward_som bigint not null default 0,
  unique(user_id, period_start)
);

create function public.touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();
create trigger payments_touch before update on public.payments for each row execute function public.touch_updated_at();

alter table public.profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.orders enable row level security;
alter table public.payments enable row level security;
alter table public.transactions enable row level security;
alter table public.star_products enable row level security;
alter table public.settings enable row level security;
alter table public.referrals enable row level security;
alter table public.bonuses enable row level security;
alter table public.leaderboard enable row level security;

create policy "profiles own read" on public.profiles for select using (auth.uid() = id or public.is_admin());
create policy "profiles own update" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "admin users self read" on public.admin_users for select using (auth.uid() = user_id or public.is_admin());
create policy "orders own read" on public.orders for select using (auth.uid() = user_id or public.is_admin());
create policy "orders own create" on public.orders for insert with check (auth.uid() = user_id);
create policy "orders admin update" on public.orders for update using (public.is_admin()) with check (public.is_admin());
create policy "payments own read" on public.payments for select using (auth.uid() = user_id or public.is_admin());
create policy "payments admin manage" on public.payments for all using (public.is_admin()) with check (public.is_admin());
create policy "transactions own read" on public.transactions for select using (auth.uid() = user_id or public.is_admin());
create policy "transactions admin manage" on public.transactions for all using (public.is_admin()) with check (public.is_admin());
create policy "active products public read" on public.star_products for select using (active or public.is_admin());
create policy "products admin manage" on public.star_products for all using (public.is_admin()) with check (public.is_admin());
create policy "settings public read" on public.settings for select using (key in ('price_per_star_som','min_stars','max_stars') or public.is_admin());
create policy "settings admin manage" on public.settings for all using (public.is_admin()) with check (public.is_admin());
create policy "referrals own read" on public.referrals for select using (auth.uid() = referrer_id or auth.uid() = referred_user_id or public.is_admin());
create policy "referrals own create" on public.referrals for insert with check (auth.uid() = referrer_id);
create policy "referrals admin manage" on public.referrals for all using (public.is_admin()) with check (public.is_admin());
create policy "bonuses own read" on public.bonuses for select using (auth.uid() = user_id or public.is_admin());
create policy "bonuses admin manage" on public.bonuses for all using (public.is_admin()) with check (public.is_admin());
create policy "leaderboard read" on public.leaderboard for select using (true);
create policy "leaderboard admin manage" on public.leaderboard for all using (public.is_admin()) with check (public.is_admin());

-- Payment/webhook writes and admin role grants belong to a trusted server using service credentials.
