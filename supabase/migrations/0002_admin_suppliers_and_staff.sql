-- PinoyTech Solutions — Suppliers table & Admin Staff Management RPC

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_person text not null default '',
  email text not null default '',
  phone text not null default '',
  category text not null default 'Smart Cameras',
  lead_time_days integer not null default 7 check (lead_time_days >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.suppliers enable row level security;

drop policy if exists "suppliers_admin_all" on public.suppliers;
create policy "suppliers_admin_all"
  on public.suppliers for all
  using (public.is_admin())
  with check (public.is_admin());

insert into public.suppliers (name, contact_person, email, phone, category, lead_time_days, status, notes)
select * from (values
  ('Manila SmartTech Distribution', 'Marco Santos', 'orders@manilasmarttech.ph', '+63 2 8555 0142', 'Smart Cameras', 5, 'Active', 'Primary distributor for PTZ & outdoor cameras'),
  ('Visayas Home Automation Supply', 'Elena Reyes', 'sales@visayasautomation.ph', '+63 34 432 8890', 'Sensors & Hubs', 4, 'Active', 'Negros & Visayas regional hub & Zigbee sensors'),
  ('Luzon EcoLighting Corp.', 'Paolo Cruz', 'supply@luzonecolighting.ph', '+63 917 882 1904', 'Smart Lighting', 7, 'Active', 'Smart bulbs, light strips, and dimmers'),
  ('Pacific Power Controls Inc.', 'Grace Lim', 'accounts@pacificpower.ph', '+63 2 8771 3310', 'Smart Plugs', 10, 'Active', 'Wi-Fi smart plugs, power strips, and energy monitors')
) as v(name, contact_person, email, phone, category, lead_time_days, status, notes)
where not exists (select 1 from public.suppliers);

-- Allow admins to update another user's role safely
create or replace function public.set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can update staff roles.';
  end if;

  if p_role not in ('customer', 'admin') then
    raise exception 'Invalid role.';
  end if;

  if p_user_id = auth.uid() and p_role <> 'admin' then
    raise exception 'You cannot remove your own admin access.';
  end if;

  update public.profiles
  set role = p_role, updated_at = now()
  where id = p_user_id;

  if not found then
    raise exception 'User profile not found.';
  end if;
end;
$$;
