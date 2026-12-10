-- PinoyTech Solutions — Initial Supabase Schema, RLS Policies, RPC & Seed Data
-- Run this migration in the Supabase SQL Editor or via `supabase db push`.

create extension if not exists pgcrypto;

-- 1. Profiles (extends auth.users with app role and saved customer details)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  name text not null default '',
  email text not null default '',
  mobile text not null default '',
  property text not null default '',
  address text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Helper function to check admin role without RLS recursion
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- Automatically create a customer profile when a user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, role, name, email, mobile, property, address)
  values (
    new.id,
    'customer',
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'mobile', ''),
    coalesce(new.raw_user_meta_data ->> 'property', ''),
    coalesce(new.raw_user_meta_data ->> 'address', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "profiles_insert_own_customer" on public.profiles;
create policy "profiles_insert_own_customer"
  on public.profiles for insert
  with check (auth.uid() = id and role = 'customer');

drop policy if exists "profiles_update_own_non_admin" on public.profiles;
create policy "profiles_update_own_non_admin"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

-- 2. Products & Inventory
create table if not exists public.products (
  id text primary key,
  sku text,
  name text not null,
  category text not null,
  price integer not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  description text not null default '',
  specs text[] not null default '{}',
  eligible boolean not null default false,
  bundle boolean not null default false,
  components text[] default null,
  warranty integer not null default 12 check (warranty >= 0),
  accent text not null default 'blue',
  image text not null default '/products/image-unavailable.svg',
  low_stock boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products enable row level security;

drop policy if exists "products_public_read" on public.products;
create policy "products_public_read"
  on public.products for select
  using (true);

drop policy if exists "products_admin_insert" on public.products;
create policy "products_admin_insert"
  on public.products for insert
  with check (public.is_admin());

drop policy if exists "products_admin_update" on public.products;
create policy "products_admin_update"
  on public.products for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "products_admin_delete" on public.products;
create policy "products_admin_delete"
  on public.products for delete
  using (public.is_admin());

-- 3. Persistent Shopping Cart (for signed-in customers)
create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_key text not null,
  product_id text not null references public.products (id) on delete cascade,
  qty integer not null check (qty > 0),
  selected_option text,
  installation boolean not null default false,
  checked boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (user_id, item_key)
);

alter table public.cart_items enable row level security;

drop policy if exists "cart_items_owner_all" on public.cart_items;
create policy "cart_items_owner_all"
  on public.cart_items for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Orders & Order Items
create table if not exists public.orders (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete restrict,
  request_id text not null unique,
  email text not null,
  delivery_method text not null check (delivery_method in ('Standard', 'Express')),
  delivery_fee integer not null check (delivery_fee >= 0),
  payment_method text not null check (payment_method in ('Cash on Delivery', 'GCash')),
  paid boolean not null default false,
  status text not null default 'Processing',
  contact_name text not null,
  contact_email text not null,
  contact_mobile text not null,
  customer_type text not null check (customer_type in ('Individual', 'Business')),
  street text not null,
  barangay text not null,
  city text not null,
  province text not null,
  zip text not null,
  install_date date,
  install_slot text,
  install_property text,
  install_notes text,
  created_at timestamptz not null default now()
);

alter table public.orders enable row level security;

drop policy if exists "orders_select_own_or_admin" on public.orders;
create policy "orders_select_own_or_admin"
  on public.orders for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "orders_admin_update" on public.orders;
create policy "orders_admin_update"
  on public.orders for update
  using (public.is_admin())
  with check (public.is_admin());

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.orders (id) on delete cascade,
  product_id text not null references public.products (id) on delete restrict,
  product_name text not null,
  unit_price integer not null check (unit_price >= 0),
  qty integer not null check (qty > 0),
  selected_option text,
  installation boolean not null default false
);

alter table public.order_items enable row level security;

drop policy if exists "order_items_select_own_or_admin" on public.order_items;
create policy "order_items_select_own_or_admin"
  on public.order_items for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.orders o
      where o.id = order_items.order_id and o.user_id = auth.uid()
    )
  );

-- 5. Service Requests
create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  order_id text references public.orders (id) on delete set null,
  subject text not null,
  details text not null,
  status text not null default 'Open' check (status in ('Open', 'In Progress', 'Resolved')),
  created_at timestamptz not null default now()
);

alter table public.service_requests enable row level security;

drop policy if exists "service_requests_select_own_or_admin" on public.service_requests;
create policy "service_requests_select_own_or_admin"
  on public.service_requests for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "service_requests_insert_own" on public.service_requests;
create policy "service_requests_insert_own"
  on public.service_requests for insert
  with check (auth.uid() = user_id);

drop policy if exists "service_requests_admin_update" on public.service_requests;
create policy "service_requests_admin_update"
  on public.service_requests for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "service_requests_admin_delete" on public.service_requests;
create policy "service_requests_admin_delete"
  on public.service_requests for delete
  using (public.is_admin());

-- 6. Store Settings (Admin singleton)
create table if not exists public.store_settings (
  id integer primary key default 1 check (id = 1),
  store_name text not null default 'PinoyTech Solutions',
  support_email text not null default 'support@pinoytech.ph',
  contact_number text not null default '+63 2 8123 4567',
  business_hours text not null default 'Mon–Sat, 9:00 AM–6:00 PM',
  store_address text not null default 'Makati City, Metro Manila',
  notify_new_order boolean not null default true,
  notify_low_stock boolean not null default true,
  notify_service_request boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.store_settings enable row level security;

drop policy if exists "store_settings_admin_all" on public.store_settings;
create policy "store_settings_admin_all"
  on public.store_settings for all
  using (public.is_admin())
  with check (public.is_admin());

insert into public.store_settings (id) values (1) on conflict (id) do nothing;

-- 7. Atomic Order Placement RPC (checks auth, stock, bundle components & installation slot)
create or replace function public.place_order(
  p_request_id text,
  p_delivery_method text,
  p_delivery_fee integer,
  p_payment_method text,
  p_contact_name text,
  p_contact_email text,
  p_contact_mobile text,
  p_customer_type text,
  p_street text,
  p_barangay text,
  p_city text,
  p_province text,
  p_zip text,
  p_install_date date,
  p_install_slot text,
  p_install_property text,
  p_install_notes text,
  p_items jsonb
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_id text;
  v_existing_user uuid;
  v_order_id text;
  v_item jsonb;
  v_prod public.products%rowtype;
  v_part_id text;
  v_part_qty integer;
  v_demand jsonb := '{}'::jsonb;
  v_current_stock integer;
  v_has_eligible boolean := false;
begin
  if v_uid is null then
    raise exception 'Sign in before placing your order.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your checkout selection is empty.';
  end if;

  select id, user_id into v_existing_id, v_existing_user
  from public.orders
  where request_id = p_request_id;

  if v_existing_id is not null then
    if v_existing_user = v_uid then
      return v_existing_id;
    end if;
    raise exception 'This cart was already checked out.';
  end if;

  if p_install_date is not null and p_install_slot is not null then
    if exists (
      select 1 from public.orders
      where install_date = p_install_date
        and install_slot = p_install_slot
    ) then
      raise exception 'That installation slot is already requested. Choose another slot.';
    end if;
  end if;

  -- Aggregate component demand across all items
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_prod
    from public.products
    where id = (v_item ->> 'product_id');

    if not found then
      raise exception 'One or more selected products could not be found.';
    end if;

    if (v_item ->> 'qty')::integer < 1 then
      raise exception 'Invalid item quantity.';
    end if;

    if v_prod.eligible then
      v_has_eligible := true;
    end if;

    if v_prod.components is not null and array_length(v_prod.components, 1) > 0 then
      foreach v_part_id in array v_prod.components
      loop
        v_demand := jsonb_set(
          v_demand,
          array[v_part_id],
          to_jsonb(coalesce((v_demand ->> v_part_id)::integer, 0) + (v_item ->> 'qty')::integer)
        );
      end loop;
    else
      v_demand := jsonb_set(
        v_demand,
        array[v_prod.id],
        to_jsonb(coalesce((v_demand ->> v_prod.id)::integer, 0) + (v_item ->> 'qty')::integer)
      );
    end if;
  end loop;

  if p_install_date is not null and not v_has_eligible then
    raise exception 'Professional installation is not available for these products.';
  end if;

  -- Lock & deduct stock for each required unit
  for v_part_id, v_part_qty in select key, value::integer from jsonb_each_text(v_demand)
  loop
    select stock into v_current_stock
    from public.products
    where id = v_part_id
    for update;

    if not found or v_current_stock < v_part_qty then
      raise exception 'Some items are no longer in stock. Review your cart and try again.';
    end if;

    update public.products
    set stock = stock - v_part_qty, updated_at = now()
    where id = v_part_id;
  end loop;

  v_order_id := 'PT-' || to_char(now(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.orders (
    id, user_id, request_id, email, delivery_method, delivery_fee, payment_method,
    contact_name, contact_email, contact_mobile, customer_type,
    street, barangay, city, province, zip,
    install_date, install_slot, install_property, install_notes
  ) values (
    v_order_id, v_uid, p_request_id, lower(trim(p_contact_email)), p_delivery_method, p_delivery_fee, p_payment_method,
    p_contact_name, lower(trim(p_contact_email)), p_contact_mobile, p_customer_type,
    p_street, p_barangay, p_city, p_province, p_zip,
    p_install_date, p_install_slot, p_install_property, p_install_notes
  );

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_prod from public.products where id = (v_item ->> 'product_id');
    insert into public.order_items (
      order_id, product_id, product_name, unit_price, qty, selected_option, installation
    ) values (
      v_order_id,
      v_prod.id,
      v_prod.name,
      v_prod.price,
      (v_item ->> 'qty')::integer,
      nullif(v_item ->> 'selected_option', ''),
      coalesce((v_item ->> 'installation')::boolean, false)
    );
  end loop;

  return v_order_id;
end;
$$;

-- 8. Seed initial 22 products (idempotent; preserves any existing rows)
insert into public.products (id, sku, name, category, price, stock, description, specs, eligible, bundle, components, warranty, accent, image, low_stock) values
  ('pro-ptz-dome-camera', null, 'PinoyTech Pro PTZ Dome Camera', 'Smart Cameras', 6499, 18, 'Professional pan, tilt, and zoom monitoring for wide indoor and outdoor coverage.', array['Pan, tilt, and zoom', 'High-definition video', 'Night vision', 'Remote monitoring'], true, false, null, 12, 'blue', '/products/pro-ptz-dome-camera.png', false),
  ('dual-lens-wifi-ptz-camera', null, 'PinoyTech Dual-Lens Wi-Fi PTZ Camera', 'Smart Cameras', 3299, 14, 'Dual-lens Wi-Fi security with floodlights, two-way viewing, and flexible coverage.', array['Dual-lens viewing', 'Wi-Fi connectivity', 'Built-in floodlights', 'Pan and tilt control'], true, false, null, 12, 'indigo', '/products/dual-lens-wifi-ptz-camera.png', false),
  ('wifi-smart-plug', null, 'PinoyTech Wi-Fi Smart Plug', 'Smart Plugs', 499, 8, 'Simple app-based control for everyday appliances, schedules, and home routines.', array['Wi-Fi control', 'App scheduling', 'Voice control', 'Compact socket design'], false, false, null, 12, 'teal', '/products/wifi-smart-plug.png', true),
  ('smart-rgb-led-bulb', null, 'PinoyTech Smart RGB LED Bulb', 'Smart Lighting', 699, 24, 'App-controlled color lighting with adjustable brightness and easy scheduling.', array['RGB color lighting', 'Adjustable brightness', 'App control', 'Lighting schedules'], false, false, null, 12, 'amber', '/products/smart-rgb-led-bulb.png', false),
  ('home-security-starter-bundle', null, 'PinoyTech Home Security Starter Bundle', 'Bundles', 5999, 7, 'An essential security set for monitoring entrances, movement, and activity at home.', array['Security camera', 'Door and window sensors', 'Motion sensor', 'Control hub'], true, true, null, 12, 'violet', '/products/home-security-starter-bundle.png', false),
  ('complete-smart-home-bundle', null, 'PinoyTech Complete Smart Home Bundle', 'Bundles', 14999, 0, 'A complete connected-home set for lighting, security, sensing, and central control.', array['Smart wall switches', 'Control hub', 'Security cameras', 'Sensors and smart speaker'], true, true, null, 12, 'rose', '/products/complete-smart-home-bundle.png', false),
  ('indoor-mini', 'PT-C03', 'PinoyTech Indoor Mini Camera', 'Smart Cameras', 1599, 22, 'Check on pets and indoor spaces from your phone.', array['1080p video', 'Two-way audio', 'Privacy mode'], true, false, null, 12, 'blue', '/products/indoor-mini.webp', false),
  ('video-doorbell', 'PT-C04', 'PinoyTech Video Doorbell', 'Smart Cameras', 2799, 9, 'See visitors and answer the door remotely.', array['1440p video', 'Motion notifications', 'Rechargeable battery'], true, false, null, 12, 'blue', '/products/video-doorbell.webp', false),
  ('outdoor-spotlight', 'PT-C05', 'PinoyTech Outdoor Spotlight Camera', 'Smart Cameras', 3899, 6, 'Light up outdoor activity as it happens.', array['2K video', 'IP65 housing', 'Motion-activated spotlight'], true, false, null, 24, 'blue', '/products/outdoor-spotlight.webp', false),
  ('energy-plug', 'PT-P02', 'PinoyTech Energy Monitor Plug', 'Smart Plugs', 749, 16, 'Track appliance power use and schedule switch-off times.', array['16 A maximum', 'Energy history', '2.4 GHz Wi-Fi'], false, false, null, 12, 'blue', '/products/energy-plug.webp', false),
  ('outdoor-plug', 'PT-P03', 'PinoyTech Outdoor Smart Plug', 'Smart Plugs', 1099, 4, 'Schedule covered patio lights and outdoor decorations.', array['IP44 enclosure', 'Timer control', 'Weather-resistant cover'], false, false, null, 12, 'blue', '/products/outdoor-plug.webp', false),
  ('smart-power-strip', 'PT-P04', 'PinoyTech Smart Power Strip', 'Smart Plugs', 1549, 12, 'Control multiple desk devices from one outlet.', array['Three controlled outlets', 'USB charging', 'Overload protection'], false, false, null, 12, 'blue', '/products/smart-power-strip.webp', false),
  ('tunable-bulb', 'PT-L02', 'PinoyTech Tunable White Bulb', 'Smart Lighting', 549, 30, 'Shift from warm evening light to crisp task lighting.', array['E27 base', '9 W', '2700–6500 K'], false, false, null, 12, 'blue', '/products/tunable-bulb.webp', false),
  ('rgb-light-strip', 'PT-L03', 'PinoyTech RGB Light Strip', 'Smart Lighting', 1199, 13, 'Add adjustable accent lighting under shelves and desks.', array['5 m strip', 'App scenes', 'Adhesive backing'], false, false, null, 12, 'blue', '/products/rgb-light-strip.webp', false),
  ('smart-dimmer', 'PT-L04', 'PinoyTech Smart Wall Dimmer', 'Smart Lighting', 1399, 0, 'Adjust compatible dimmable lighting from the wall or app.', array['Dimmable LED support', 'Neutral required', 'Scheduling'], true, false, null, 12, 'blue', '/products/smart-dimmer.webp', false),
  ('contact-sensor', 'PT-S01', 'PinoyTech Door & Window Sensor', 'Sensors & Hubs', 599, 19, 'Receive an alert when a protected opening changes state.', array['Zigbee 3.0', 'Magnetic contact', 'Hub required'], false, false, null, 12, 'blue', '/products/contact-sensor.webp', false),
  ('motion-sensor', 'PT-S02', 'PinoyTech Motion Sensor', 'Sensors & Hubs', 799, 11, 'Trigger automations when someone enters a room.', array['Zigbee 3.0', 'Passive infrared', 'Hub required'], false, false, null, 12, 'blue', '/products/motion-sensor.webp', false),
  ('smart-hub', 'PT-S03', 'PinoyTech Smart Home Hub', 'Sensors & Hubs', 1899, 8, 'Connect compatible sensors and coordinate home routines.', array['Zigbee 3.0', 'Ethernet', 'Local routines'], false, false, null, 12, 'blue', '/products/smart-hub.webp', false),
  ('entry-watch-kit', 'PT-B03', 'PinoyTech Entry Watch Bundle', 'Bundles', 4599, 0, 'Monitor your entry and get alerts when the door opens.', array['Video Doorbell', 'Door & Window Sensor', 'Smart Home Hub'], true, true, array['video-doorbell', 'contact-sensor', 'smart-hub'], 12, 'violet', '/products/entry-watch-kit.webp', false),
  ('desk-efficiency-kit', 'PT-B04', 'PinoyTech Desk Efficiency Bundle', 'Bundles', 2599, 0, 'Control desk power and tune your lighting for work.', array['Energy Monitor Plug', 'Smart Power Strip', 'Tunable White Bulb'], false, true, array['energy-plug', 'smart-power-strip', 'tunable-bulb'], 12, 'violet', '/products/desk-efficiency-kit.webp', false),
  ('ambient-room-kit', 'PT-B05', 'PinoyTech Ambient Room Bundle', 'Bundles', 1599, 0, 'Build coordinated lighting scenes for a living room.', array['Tunable White Bulb', 'RGB Light Strip'], false, true, array['tunable-bulb', 'rgb-light-strip'], 12, 'violet', '/products/ambient-room-kit.webp', false),
  ('pet-check-kit', 'PT-B06', 'PinoyTech Pet Check Bundle', 'Bundles', 2299, 0, 'Check in on pets and schedule a nearby lamp.', array['Indoor Mini Camera', 'Energy Monitor Plug'], true, true, array['indoor-mini', 'energy-plug'], 12, 'violet', '/products/pet-check-kit.webp', false)
on conflict (id) do nothing;
