You are setting up the database for my Supabase project **"Dairy-delivery-platform"** in the Supabase dashboard (https://supabase.com/dashboard). I am logged in already. Follow these steps exactly.

### Rules
- Work only inside that one project. Do not change Auth settings, API keys, billing, or any other project, and do not delete anything.
- Never copy, print or paste any secret: the service_role key, secret keys or the database password.
- **Do not type the SQL keystroke by keystroke.** The SQL editor auto-inserts closing brackets and quotes, which corrupts the SQL. Use one of these methods, in this order:
  1. With JavaScript on the page, set the editor content directly. For example, if `window.monaco` exists, use `monaco.editor.getEditors()[0].setValue(SQL)` or `monaco.editor.getModels()[0].setValue(SQL)`.
  2. Put the SQL on the clipboard and paste it with Cmd+V (Ctrl+V on Windows) into the editor.
  3. Only if both fail, stop and tell me.
- Before running anything, check that the editor contains exactly the SQL for that part, with nothing left over from before. Clear the editor between parts.
- After each run, read the result panel. Success looks like "Success. No rows returned". If Supabase shows its own in-page confirmation (for example about "destructive operations", caused by `drop trigger if exists`), click the button that runs the query.
- If any part returns an error, **stop**. Report the part number and the exact error message, and do not try to fix the SQL yourself.

### Step 1: Open the project and check that it is empty
1. Open the project "Dairy-delivery-platform".
2. Go to **Table Editor** and select schema **public**.
3. If any tables already exist there, list their names, then stop and ask me before continuing. If it is empty, continue.

### Step 2: Run the SQL in 5 parts
Go to **SQL Editor** and open a new query (a new snippet). For each part below: put the SQL in the editor, run it (the Run button or Cmd+Enter), and confirm success before moving on.

#### PART 1 of 5: helpers, settings, people, catalogue, offers
```sql
create extension if not exists pgcrypto;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Single-row settings (admin-configurable cutoff and lockout, in IST)
create table if not exists public.app_settings (
  id smallint primary key default 1 check (id = 1),
  timezone text not null default 'Asia/Kolkata',
  order_cutoff_time time not null default '20:00',
  rider_lockout_time time not null default '07:00',
  delivery_window_start time not null default '05:00',
  low_balance_warning_days int not null default 2 check (low_balance_warning_days >= 0),
  late_sync_grace_minutes int not null default 120 check (late_sync_grace_minutes >= 0),
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- Everyone who can log in
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('consumer','rider','admin')),
  name text not null,
  phone text unique,
  email text unique,
  password_hash text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (phone is not null or email is not null)
);

-- Rider routes
create table if not exists public.routes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  rider_id uuid references public.users(id) on delete set null,
  hub_name text not null default 'Main Hub',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Consumer profile, address, wallet and streak
create table if not exists public.customers (
  user_id uuid primary key references public.users(id) on delete cascade,
  address_line text not null,
  landmark text,
  area text,
  city text not null default 'Bengaluru',
  pincode text,
  lat double precision,
  lng double precision,
  delivery_instruction text not null default 'ring_bell'
    check (delivery_instruction in ('ring_bell','leave_at_door','hang_on_gate','call_on_arrival','other')),
  delivery_note text,
  route_id uuid references public.routes(id) on delete set null,
  route_sequence int,
  wallet_balance_paise bigint not null default 0,
  empty_bottles_due int not null default 0 check (empty_bottles_due >= 0),
  current_streak int not null default 0 check (current_streak >= 0),
  longest_streak int not null default 0 check (longest_streak >= 0),
  streak_last_date date,
  first_paid_delivery_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Product catalogue
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('milk','curd','paneer','ghee','butter','other')),
  unit_label text not null,
  price_paise int not null check (price_paise > 0),
  description text,
  image_url text,
  is_returnable_bottle boolean not null default false,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, unit_label)
);

-- Offers created by admin
create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  name text not null,
  description text,
  type text not null check (type in ('intro_price','recharge_bonus','prepaid_free_days')),
  eligibility text not null default 'all'
    check (eligibility in ('all','new_customers','existing_customers')),
  intro_days int,
  intro_unit_price_paise int,
  intro_category text,
  min_recharge_paise bigint,
  bonus_paise bigint,
  plan_days int,
  free_days int,
  per_customer_limit int not null default 1 check (per_customer_limit >= 1),
  total_usage_limit int check (total_usage_limit is null or total_usage_limit >= 1),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at),
  check (
    (type = 'intro_price' and coalesce(intro_days,0) > 0 and coalesce(intro_unit_price_paise,-1) >= 0)
    or (type = 'recharge_bonus' and coalesce(min_recharge_paise,0) > 0 and coalesce(bonus_paise,0) > 0)
    or (type = 'prepaid_free_days' and coalesce(plan_days,0) > 0 and coalesce(free_days,0) > 0)
  )
);

-- Streak milestones (e.g. 7, 30, 90 days)
create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  streak_days int not null unique check (streak_days > 0),
  reward_type text not null check (reward_type in ('wallet_credit','free_addon','badge_only')),
  reward_paise bigint not null default 0 check (reward_paise >= 0),
  reward_product_id uuid references public.products(id) on delete set null,
  badge_icon text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
```

#### PART 2 of 5: subscriptions, schedule changes, deliveries, rider sync
```sql
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity int not null check (quantity between 1 and 20),
  frequency text not null check (frequency in ('daily','alternate_days','weekdays')),
  weekdays smallint[],
  start_date date not null,
  end_date date,
  status text not null default 'active' check (status in ('active','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (frequency <> 'weekdays' or (weekdays is not null and cardinality(weekdays) > 0
         and weekdays <@ '{1,2,3,4,5,6,7}'::smallint[])),
  check (end_date is null or end_date >= start_date)
);

-- Quantity changes take effect from a date (respecting the cutoff)
create table if not exists public.subscription_quantity_changes (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  effective_from date not null,
  quantity int not null check (quantity between 1 and 20),
  created_at timestamptz not null default now(),
  unique (subscription_id, effective_from)
);

-- "Skip tomorrow" (whole delivery for that customer on that date)
create table if not exists public.delivery_skips (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  skip_date date not null,
  created_at timestamptz not null default now(),
  unique (customer_id, skip_date)
);

-- Vacation pause for a date range
create table if not exists public.vacation_pauses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  start_date date not null,
  end_date date not null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

-- One-time add-ons for a specific date
create table if not exists public.addon_orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity int not null check (quantity between 1 and 20),
  delivery_date date not null,
  status text not null default 'active' check (status in ('active','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Marks a delivery date's demand as frozen (created at the cutoff)
create table if not exists public.daily_order_locks (
  delivery_date date primary key,
  locked_at timestamptz not null default now(),
  locked_by text not null default 'system'
);

-- One stop per customer per date (snapshot made at the cutoff)
create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  delivery_date date not null,
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  route_id uuid references public.routes(id) on delete set null,
  rider_id uuid references public.users(id) on delete set null,
  route_sequence int,
  status text not null default 'pending'
    check (status in ('pending','delivered','not_delivered','skipped')),
  failure_reason text check (failure_reason in
    ('customer_unavailable','gate_locked','address_not_found','missed_delivery_window','insufficient_balance')),
  address_snapshot text,
  instruction_snapshot text,
  total_paise bigint not null default 0 check (total_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  payable_paise bigint not null default 0 check (payable_paise >= 0),
  delivered_at timestamptz,
  client_action_at timestamptz,
  synced_at timestamptz,
  proof_photo_path text,
  proof_lat double precision,
  proof_lng double precision,
  proof_accuracy_m real,
  bottles_collected int not null default 0 check (bottles_collected >= 0),
  cash_collected_paise bigint not null default 0 check (cash_collected_paise >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (customer_id, delivery_date),
  check (status <> 'not_delivered' or failure_reason is not null)
);

-- Line items for each delivery (price is fixed when the order locks)
create table if not exists public.delivery_items (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  product_id uuid not null references public.products(id),
  source text not null check (source in ('subscription','addon','reward')),
  subscription_id uuid references public.subscriptions(id) on delete set null,
  addon_id uuid references public.addon_orders(id) on delete set null,
  offer_id uuid references public.offers(id) on delete set null,
  quantity int not null check (quantity > 0),
  unit_price_paise int not null check (unit_price_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  line_total_paise bigint not null check (line_total_paise >= 0),
  created_at timestamptz not null default now()
);

-- Every offline rider action, identified by an ID generated on the phone (dedupe on sync)
create table if not exists public.rider_sync_actions (
  client_action_id uuid primary key,
  rider_id uuid not null references public.users(id),
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  action_type text not null
    check (action_type in ('mark_delivered','mark_not_delivered','record_bottles','record_cash')),
  payload jsonb not null default '{}'::jsonb,
  client_recorded_at timestamptz,
  client_elapsed_ms bigint,
  server_received_at timestamptz not null default now(),
  computed_action_at timestamptz,
  result text not null check (result in ('applied','rejected')),
  rejection_reason text
);
```

#### PART 3 of 5: payments, wallet ledger, offer usage, rewards, complaints, notifications
```sql
-- Razorpay test-mode payments
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id),
  razorpay_order_id text not null unique,
  razorpay_payment_id text unique,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR',
  status text not null default 'created' check (status in ('created','paid','failed')),
  method text,
  offer_id uuid references public.offers(id) on delete set null,
  bonus_paise bigint not null default 0 check (bonus_paise >= 0),
  verified_via text check (verified_via in ('checkout_signature','webhook')),
  raw_event jsonb,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  delivery_id uuid references public.deliveries(id) on delete set null,
  category text not null check (category in ('spoilt','leaked','missed','other')),
  description text,
  photo_path text,
  status text not null default 'open' check (status in ('open','resolved','refunded')),
  refund_paise bigint not null default 0 check (refund_paise >= 0),
  resolution_note text,
  resolved_by uuid references public.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Append-only wallet ledger: positive = credit, negative = debit
create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id),
  type text not null check (type in
    ('recharge','offer_bonus','delivery_charge','milestone_reward','refund','admin_credit','admin_debit','reversal')),
  amount_paise bigint not null check (amount_paise <> 0),
  balance_after_paise bigint not null,
  description text not null,
  reason text,
  idempotency_key text not null unique,
  delivery_id uuid references public.deliveries(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  offer_id uuid references public.offers(id) on delete set null,
  milestone_id uuid references public.milestones(id) on delete set null,
  complaint_id uuid references public.complaints(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (type not in ('admin_credit','admin_debit') or (reason is not null and length(trim(reason)) > 0)),
  check (
    (type in ('recharge','offer_bonus','milestone_reward','refund','admin_credit') and amount_paise > 0)
    or (type in ('delivery_charge','admin_debit') and amount_paise < 0)
    or type = 'reversal'
  )
);

-- Each use of an offer by a customer (usage_number makes racing double-redeems fail)
create table if not exists public.offer_redemptions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers(id),
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  usage_number int not null check (usage_number >= 1),
  payment_id uuid references public.payments(id) on delete set null,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  created_at timestamptz not null default now(),
  unique (offer_id, customer_id, usage_number),
  unique (offer_id, payment_id)
);

-- A milestone can be earned only once per customer
create table if not exists public.customer_milestones (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(user_id) on delete cascade,
  milestone_id uuid not null references public.milestones(id),
  streak_value int not null,
  achieved_at timestamptz not null default now(),
  unique (customer_id, milestone_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  expo_push_token text not null unique,
  platform text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
```

#### PART 4 of 5: indexes, updated_at triggers, row-level security, storage buckets
```sql
create index if not exists idx_customers_route on public.customers (route_id, route_sequence);
create index if not exists idx_subscriptions_customer_active on public.subscriptions (customer_id) where status = 'active';
create index if not exists idx_subscriptions_product on public.subscriptions (product_id);
create index if not exists idx_qty_changes_sub on public.subscription_quantity_changes (subscription_id, effective_from);
create index if not exists idx_skips_date on public.delivery_skips (skip_date);
create index if not exists idx_vacations_customer on public.vacation_pauses (customer_id, start_date, end_date);
create index if not exists idx_addons_date on public.addon_orders (delivery_date) where status = 'active';
create index if not exists idx_deliveries_route_day on public.deliveries (delivery_date, route_id, route_sequence);
create index if not exists idx_deliveries_day_status on public.deliveries (delivery_date, status);
create index if not exists idx_delivery_items_delivery on public.delivery_items (delivery_id);
create index if not exists idx_sync_actions_delivery on public.rider_sync_actions (delivery_id);
create index if not exists idx_wallet_customer_time on public.wallet_transactions (customer_id, created_at desc);
create index if not exists idx_payments_customer on public.payments (customer_id, created_at desc);
create index if not exists idx_redemptions_customer on public.offer_redemptions (customer_id, offer_id);
create index if not exists idx_complaints_status on public.complaints (status, created_at desc);
create index if not exists idx_notifications_user on public.notifications (user_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['app_settings','users','routes','customers','products','offers',
                           'subscriptions','addon_orders','deliveries','payments','complaints','push_tokens']
  loop
    execute format('drop trigger if exists trg_%s_updated_at on public.%I', t, t);
    execute format('create trigger trg_%s_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- Lock every table: only the Node backend (service role) can access data
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

-- Private buckets for proof-of-delivery and complaint photos (max 5 MB, images only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('delivery-proofs', 'delivery-proofs', false, 5242880, array['image/jpeg','image/png','image/webp']),
  ('complaint-photos', 'complaint-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
```

#### PART 5 of 5: verify (this one returns a row)
```sql
select
  (select count(*) from pg_tables where schemaname = 'public') as public_tables,
  (select count(*) from pg_tables where schemaname = 'public' and rowsecurity) as tables_with_rls,
  (select string_agg(id, ', ' order by id) from storage.buckets) as buckets,
  (select order_cutoff_time::text || ' / ' || rider_lockout_time::text from public.app_settings) as cutoff_lockout;
```
Expected: `public_tables = 23`, `tables_with_rls = 23`, `buckets` includes `complaint-photos, delivery-proofs`, and `cutoff_lockout = 20:00:00 / 07:00:00`.

### Step 3: Double-check in the dashboard
1. **Table Editor**, schema `public`: confirm these 23 tables exist. app_settings, users, routes, customers, products, offers, milestones, subscriptions, subscription_quantity_changes, delivery_skips, vacation_pauses, addon_orders, daily_order_locks, deliveries, delivery_items, rider_sync_actions, payments, complaints, wallet_transactions, offer_redemptions, customer_milestones, notifications, push_tokens.
2. **Storage**: confirm the buckets `delivery-proofs` and `complaint-photos` exist and are **private** (not public).
3. If the dashboard shows security warnings in **Advisors**, list them but don't act on them.

### Step 4: Report back to me
- The project's **Project URL** (`https://<ref>.supabase.co`) and **project ref**. These are not secret.
- The PART 5 result row, plus any errors or warnings.
- Where I can find the keys myself, **without copying their values**:
  - the anon/publishable key and the service_role/secret key (Project Settings → API Keys)
  - the Postgres connection strings (the **Connect** button at the top of the project; I need the pooler "Transaction" connection string)
