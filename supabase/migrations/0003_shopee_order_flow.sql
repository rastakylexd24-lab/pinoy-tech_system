-- PinoyTech Solutions — Shopee-style Order Statuses, Stock Restoration & RPCs

-- Update place_order to set Shopee-style initial status ('To Pay' for GCash, 'To Ship' for COD)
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
  v_initial_status text;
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
        and status <> 'Cancelled'
    ) then
      raise exception 'That installation slot is already requested. Choose another slot.';
    end if;
  end if;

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

  v_initial_status := case when p_payment_method = 'GCash' then 'To Pay' else 'To Ship' end;
  v_order_id := 'PT-' || to_char(now(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.orders (
    id, user_id, request_id, email, delivery_method, delivery_fee, payment_method, status,
    contact_name, contact_email, contact_mobile, customer_type,
    street, barangay, city, province, zip,
    install_date, install_slot, install_property, install_notes
  ) values (
    v_order_id, v_uid, p_request_id, lower(trim(p_contact_email)), p_delivery_method, p_delivery_fee, p_payment_method, v_initial_status,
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

-- Helper: restore stock for all items in a cancelled order
create or replace function public.restore_order_stock(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_prod public.products%rowtype;
  v_part_id text;
begin
  for v_item in
    select product_id, qty
    from public.order_items
    where order_id = p_order_id
  loop
    select * into v_prod from public.products where id = v_item.product_id;
    if not found then
      continue;
    end if;

    if v_prod.components is not null and array_length(v_prod.components, 1) > 0 then
      foreach v_part_id in array v_prod.components
      loop
        update public.products
        set stock = stock + v_item.qty, updated_at = now()
        where id = v_part_id;
      end loop;
    else
      update public.products
      set stock = stock + v_item.qty, updated_at = now()
      where id = v_prod.id;
    end if;
  end loop;
end;
$$;

revoke all on function public.restore_order_stock(text) from public;

-- Customer (or Admin) cancels an order before shipping and restores stock
create or replace function public.cancel_order(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to cancel an order.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.';
  end if;

  if v_order.user_id <> v_uid and not public.is_admin() then
    raise exception 'You do not have permission to cancel this order.';
  end if;

  if v_order.status not in ('To Pay', 'To Ship', 'Processing') then
    raise exception 'Only orders that have not shipped yet can be cancelled.';
  end if;

  perform public.restore_order_stock(p_order_id);

  update public.orders
  set status = 'Cancelled'
  where id = p_order_id;
end;
$$;

-- Customer confirms order received after delivery
create or replace function public.confirm_order_received(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to confirm delivery.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.';
  end if;

  if v_order.user_id <> v_uid then
    raise exception 'You do not have permission to update this order.';
  end if;

  if v_order.status <> 'To Receive' then
    raise exception 'Only shipped orders in To Receive can be marked as received.';
  end if;

  update public.orders
  set
    status = 'Completed',
    paid = case when payment_method = 'Cash on Delivery' then true else paid end
  where id = p_order_id;
end;
$$;

-- Admin updates any order status (restoring stock if cancelled)
create or replace function public.admin_update_order_status(p_order_id text, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only admins can update order status.';
  end if;

  if p_status not in ('To Pay', 'To Ship', 'To Receive', 'Completed', 'Cancelled') then
    raise exception 'Invalid order status.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.';
  end if;

  if v_order.status = p_status then
    return;
  end if;

  if v_order.status = 'Cancelled' then
    raise exception 'Cancelled orders cannot be reopened.';
  end if;

  if p_status = 'Cancelled' then
    perform public.restore_order_stock(p_order_id);
  end if;

  update public.orders
  set
    status = p_status,
    paid = case when p_status = 'Completed' then true else paid end
  where id = p_order_id;
end;
$$;
