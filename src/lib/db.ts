import type { CheckoutDetails } from "../checkoutRules";
import type { ManilaDateRange } from "./dateRange";
import { supabase } from "./supabase";

export type ProductRow = {
  id: string;
  sku: string | null;
  name: string;
  category: string;
  price: number;
  stock: number;
  description: string;
  specs: string[];
  eligible: boolean;
  bundle: boolean;
  components: string[] | null;
  warranty: number;
  accent: string;
  image: string;
  low_stock: boolean;
};

export type AppProduct = {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  description: string;
  specs: string[];
  eligible: boolean;
  accent: string;
  image: string;
  lowStock?: boolean;
  bundle?: boolean;
  sku?: string;
  warranty?: number;
  components?: string[];
};

export type SupplierRecord = {
  id: string;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  category: string;
  lead_time_days: number;
  status: "Active" | "Inactive";
  notes: string;
  created_at?: string;
};

export type AdminProfileRecord = {
  id: string;
  role: "customer" | "admin";
  name: string;
  email: string;
  mobile: string;
  property: string;
  address: string;
  created_at: string;
};

export type AppProfile = {
  name: string;
  email: string;
  mobile: string;
  property: string;
  address: string;
  role?: "customer" | "admin";
};

export type OrderStatus = "To Pay" | "To Ship" | "To Receive" | "Completed" | "Cancelled";

export type AppOrder = {
  id: string;
  date: string;
  email: string;
  items: AppProduct[];
  checkout?: CheckoutDetails;
  paid?: boolean;
  status?: string;
  request?: string;
};

export type AppCartItem = {
  key: string;
  id: string;
  qty: number;
  option?: string;
  installation?: boolean;
  checked: boolean;
};

export type ServiceRequestRecord = {
  id: string;
  user_id: string;
  order_id: string | null;
  subject: string;
  details: string;
  status: "Open" | "In Progress" | "Resolved";
  created_at: string;
};

export type StoreSettingsRecord = {
  store_name: string;
  support_email: string;
  contact_number: string;
  business_hours: string;
  store_address: string;
  notify_new_order: boolean;
  notify_low_stock: boolean;
  notify_service_request: boolean;
};

export function computeEffectiveStock(raw: AppProduct[]): AppProduct[] {
  const byId = new Map(raw.map(p => [p.id, p.stock]));
  return raw.map(p => ({
    ...p,
    stock: p.components?.length
      ? Math.min(...p.components.map(cid => byId.get(cid) ?? 0))
      : p.stock,
  }));
}

export async function fetchProductsFromDb(): Promise<AppProduct[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) throw error;
  const mapped: AppProduct[] = (data as ProductRow[]).map(row => ({
    id: row.id,
    sku: row.sku ?? undefined,
    name: row.name,
    category: row.category,
    price: row.price,
    stock: row.stock,
    description: row.description,
    specs: row.specs ?? [],
    eligible: row.eligible,
    bundle: row.bundle,
    components: row.components ?? undefined,
    warranty: row.warranty,
    accent: row.accent,
    image: row.image,
    lowStock: row.low_stock,
  }));
  return computeEffectiveStock(mapped);
}

export async function upsertProductInDb(product: AppProduct): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.from("products").upsert({
    id: product.id,
    sku: product.sku ?? null,
    name: product.name,
    category: product.category,
    price: product.price,
    stock: product.stock,
    description: product.description,
    specs: product.specs,
    eligible: product.eligible,
    bundle: Boolean(product.bundle),
    components: product.components ?? null,
    warranty: product.warranty ?? 12,
    accent: product.accent || "blue",
    image: product.image || "/products/image-unavailable.svg",
    low_stock: Boolean(product.lowStock),
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function deleteProductInDb(productId: string): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.from("products").delete().eq("id", productId);
  if (error) throw error;
}

export async function fetchProfileFromDb(userId: string): Promise<AppProfile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("role, name, email, mobile, property, address")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    role: data.role === "admin" ? "admin" : "customer",
    name: data.name ?? "",
    email: data.email ?? "",
    mobile: data.mobile ?? "",
    property: data.property ?? "",
    address: data.address ?? "",
  };
}

export async function updateProfileInDb(userId: string, profile: AppProfile): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase
    .from("profiles")
    .update({
      name: profile.name.trim(),
      email: profile.email.trim(),
      mobile: profile.mobile.trim(),
      property: profile.property,
      address: profile.address.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);
  if (error) throw error;
}

export function formatDbError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object") {
    const rec = err as Record<string, unknown>;
    const msg = typeof rec.message === "string" ? rec.message : "";
    const code = typeof rec.code === "string" ? rec.code : "";
    if (msg && code) return `${msg} (${code})`;
    if (msg) return msg;
  }
  return fallback;
}

function mapOrderRow(row: Record<string, unknown>): AppOrder {
  const rawItems = Array.isArray(row.order_items) ? row.order_items : [];
  const expandedItems: AppProduct[] = [];
  for (const oi of rawItems as Array<Record<string, unknown>>) {
    const qty = Number(oi.qty ?? 1);
    for (let i = 0; i < qty; i++) {
      expandedItems.push({
        id: String(oi.product_id),
        name: String(oi.product_name),
        category: "",
        price: Number(oi.unit_price),
        stock: 0,
        description: "",
        specs: [],
        eligible: Boolean(oi.installation),
        accent: "blue",
        image: "/products/image-unavailable.svg",
      });
    }
  }
  const checkout: CheckoutDetails = {
    payment: String(row.payment_method),
    delivery: (row.delivery_method === "Express" ? "Express" : "Standard") as "Standard" | "Express",
    fee: Number(row.delivery_fee ?? 0),
    contact: {
      name: String(row.contact_name ?? ""),
      email: String(row.contact_email ?? ""),
      mobile: String(row.contact_mobile ?? ""),
      type: String(row.customer_type ?? "Individual"),
    },
    address: {
      street: String(row.street ?? ""),
      barangay: String(row.barangay ?? ""),
      city: String(row.city ?? ""),
      province: String(row.province ?? ""),
      zip: String(row.zip ?? ""),
    },
    installation: row.install_date
      ? {
          date: String(row.install_date),
          slot: String(row.install_slot ?? ""),
          property: String(row.install_property ?? ""),
          notes: String(row.install_notes ?? ""),
        }
      : undefined,
  };
  return {
    id: String(row.id),
    date: String(row.created_at),
    email: String(row.email),
    items: expandedItems,
    checkout,
    paid: Boolean(row.paid),
    status: String(row.status ?? "To Ship"),
    request: String(row.request_id ?? ""),
  };
}

export async function fetchOrdersFromDb(range?: ManilaDateRange): Promise<AppOrder[]> {
  if (!supabase) return [];
  const allRows: Record<string, unknown>[] = [];
  const pageSize = 1000;
  let from = 0;
  while (true) {
    let query = supabase
      .from("orders")
      .select("*, order_items(*)")
      .order("created_at", { ascending: false });
    if (range) {
      query = query.gte("created_at", range.startIso).lt("created_at", range.endExclusiveIso);
    }
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    const batch = (data ?? []) as Record<string, unknown>[];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return allRows.map(mapOrderRow);
}

export async function fetchOrdersPageFromDb(params: {
  page: number;
  pageSize: number;
  statusFilter: "All" | OrderStatus;
  range?: ManilaDateRange;
}): Promise<{ orders: AppOrder[]; total: number }> {
  if (!supabase) return { orders: [], total: 0 };
  const from = (params.page - 1) * params.pageSize;
  const to = from + params.pageSize - 1;
  let query = supabase
    .from("orders")
    .select("*, order_items(*)", { count: "exact" })
    .order("created_at", { ascending: false });
  if (params.range) {
    query = query.gte("created_at", params.range.startIso).lt("created_at", params.range.endExclusiveIso);
  }
  if (params.statusFilter !== "All") {
    if (params.statusFilter === "To Ship") {
      query = query.in("status", ["To Ship", "Processing"]);
    } else {
      query = query.eq("status", params.statusFilter);
    }
  }
  const { data, count, error } = await query.range(from, to);
  if (error) throw error;
  return {
    orders: ((data ?? []) as Record<string, unknown>[]).map(mapOrderRow),
    total: count ?? 0,
  };
}

export async function fetchOrderStatusCountsFromDb(range?: ManilaDateRange): Promise<Record<"All" | OrderStatus, number>> {
  const empty: Record<"All" | OrderStatus, number> = {
    All: 0,
    "To Pay": 0,
    "To Ship": 0,
    "To Receive": 0,
    Completed: 0,
    Cancelled: 0,
  };
  if (!supabase) return empty;
  const countStatus = async (statuses?: string[]) => {
    let q = supabase!.from("orders").select("id", { count: "exact", head: true });
    if (range) q = q.gte("created_at", range.startIso).lt("created_at", range.endExclusiveIso);
    if (statuses?.length) q = q.in("status", statuses);
    const { count, error } = await q;
    if (error) throw error;
    return count ?? 0;
  };
  const [all, toPay, toShip, toReceive, completed, cancelled] = await Promise.all([
    countStatus(),
    countStatus(["To Pay"]),
    countStatus(["To Ship", "Processing"]),
    countStatus(["To Receive"]),
    countStatus(["Completed"]),
    countStatus(["Cancelled"]),
  ]);
  return {
    All: all,
    "To Pay": toPay,
    "To Ship": toShip,
    "To Receive": toReceive,
    Completed: completed,
    Cancelled: cancelled,
  };
}

export async function placeOrderInDb(
  requestId: string,
  checkout: CheckoutDetails,
  items: AppCartItem[]
): Promise<string> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const payload = items.map(item => ({
    product_id: item.id,
    qty: item.qty,
    selected_option: item.option ?? null,
    installation: Boolean(item.installation),
  }));
  const { data, error } = await supabase.rpc("place_order", {
    p_request_id: requestId,
    p_delivery_method: checkout.delivery,
    p_delivery_fee: checkout.fee,
    p_payment_method: checkout.payment,
    p_contact_name: checkout.contact.name,
    p_contact_email: checkout.contact.email,
    p_contact_mobile: checkout.contact.mobile,
    p_customer_type: checkout.contact.type,
    p_street: checkout.address.street,
    p_barangay: checkout.address.barangay,
    p_city: checkout.address.city,
    p_province: checkout.address.province,
    p_zip: checkout.address.zip,
    p_install_date: checkout.installation?.date ?? null,
    p_install_slot: checkout.installation?.slot ?? null,
    p_install_property: checkout.installation?.property ?? null,
    p_install_notes: checkout.installation?.notes ?? null,
    p_items: payload,
  });
  if (error) throw error;
  return String(data);
}

export async function markOrderPaidInDb(orderId: string): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.from("orders").update({ paid: true }).eq("id", orderId);
  if (error) throw error;
}

export async function cancelOrderInDb(orderId: string): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("cancel_order", { p_order_id: orderId });
  if (error) throw error;
}

export async function confirmOrderReceivedInDb(orderId: string): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("confirm_order_received", { p_order_id: orderId });
  if (error) throw error;
}

export async function adminUpdateOrderStatusInDb(orderId: string, status: OrderStatus): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("admin_update_order_status", {
    p_order_id: orderId,
    p_status: status,
  });
  if (error) throw error;
}

export async function fetchCartFromDb(userId: string): Promise<AppCartItem[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("cart_items")
    .select("item_key, product_id, qty, selected_option, installation, checked")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).map(row => ({
    key: row.item_key,
    id: row.product_id,
    qty: row.qty,
    option: row.selected_option ?? undefined,
    installation: Boolean(row.installation),
    checked: Boolean(row.checked),
  }));
}

export async function syncCartToDb(userId: string, items: AppCartItem[]): Promise<void> {
  if (!supabase) return;
  const { error: delErr } = await supabase.from("cart_items").delete().eq("user_id", userId);
  if (delErr) throw delErr;
  if (!items.length) return;
  const rows = items.map(item => ({
    user_id: userId,
    item_key: item.key,
    product_id: item.id,
    qty: item.qty,
    selected_option: item.option ?? null,
    installation: Boolean(item.installation),
    checked: item.checked,
    updated_at: new Date().toISOString(),
  }));
  const { error: insErr } = await supabase.from("cart_items").insert(rows);
  if (insErr) throw insErr;
}

export async function fetchServiceRequestsFromDb(range?: ManilaDateRange): Promise<ServiceRequestRecord[]> {
  if (!supabase) return [];
  const allRows: ServiceRequestRecord[] = [];
  const pageSize = 1000;
  let from = 0;
  while (true) {
    let query = supabase
      .from("service_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (range) {
      query = query.gte("created_at", range.startIso).lt("created_at", range.endExclusiveIso);
    }
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    const batch = (data ?? []) as ServiceRequestRecord[];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

export async function createServiceRequestInDb(
  userId: string,
  orderId: string | null,
  subject: string,
  details: string
): Promise<ServiceRequestRecord> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase
    .from("service_requests")
    .insert({ user_id: userId, order_id: orderId || null, subject: subject.trim(), details: details.trim() })
    .select("*")
    .single();
  if (error) throw error;
  return data as ServiceRequestRecord;
}

export async function updateServiceRequestStatusInDb(
  id: string,
  status: "Open" | "In Progress" | "Resolved"
): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.from("service_requests").update({ status }).eq("id", id);
  if (error) throw error;
}

export async function deleteServiceRequestInDb(id: string): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.from("service_requests").delete().eq("id", id);
  if (error) throw error;
}

export async function fetchStoreSettingsFromDb(): Promise<StoreSettingsRecord | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("store_settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw error;
  return data as StoreSettingsRecord | null;
}

export async function saveStoreSettingsInDb(settings: StoreSettingsRecord): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.from("store_settings").upsert({
    id: 1,
    ...settings,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function fetchAllProfilesFromDb(range?: ManilaDateRange): Promise<AdminProfileRecord[]> {
  if (!supabase) return [];
  const allRows: AdminProfileRecord[] = [];
  const pageSize = 1000;
  let from = 0;
  while (true) {
    let query = supabase
      .from("profiles")
      .select("id, role, name, email, mobile, property, address, created_at")
      .order("created_at", { ascending: false });
    if (range) {
      query = query.gte("created_at", range.startIso).lt("created_at", range.endExclusiveIso);
    }
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    const batch = (data ?? []) as AdminProfileRecord[];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

export async function setUserRoleInDb(userId: string, role: "customer" | "admin"): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("set_user_role", {
    p_user_id: userId,
    p_role: role,
  });
  if (error) throw error;
}

export async function fetchSuppliersFromDb(): Promise<SupplierRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("suppliers")
    .select("id, name, contact_person, email, phone, category, lead_time_days, status, notes, created_at")
    .order("name");
  if (error) throw error;
  return (data ?? []) as SupplierRecord[];
}

export async function upsertSupplierInDb(supplier: Omit<SupplierRecord, "id" | "created_at"> & { id?: string }): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const payload = {
    ...(supplier.id ? { id: supplier.id } : {}),
    name: supplier.name.trim(),
    contact_person: supplier.contact_person.trim(),
    email: supplier.email.trim(),
    phone: supplier.phone.trim(),
    category: supplier.category,
    lead_time_days: supplier.lead_time_days,
    status: supplier.status,
    notes: supplier.notes.trim(),
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("suppliers").upsert(payload);
  if (error) throw error;
}

export async function deleteSupplierInDb(id: string): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.from("suppliers").delete().eq("id", id);
  if (error) throw error;
}
