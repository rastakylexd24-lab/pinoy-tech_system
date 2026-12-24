import {
  ADMIN_YEARS,
  DEFAULT_ADMIN_PERIOD,
  MONTH_OPTIONS,
  getManilaDateRange,
  getMaxMonthForYear,
  isIsoInRange,
  normalizePeriodFilter,
  type AdminPeriodFilter,
  type AdminYear,
  type ManilaDateRange,
} from "./lib/dateRange";
import { FormEvent, ReactNode, useContext, createContext, useEffect, useRef, useState } from "react";
import { addSelection, availability, isPaymentMethod, paymentLabel, type PaymentMethod, DELIVERY, PAYMENTS, SLOTS, PROPERTIES, firstInstallationDate, paymentStatus, validateCheckout, type CheckoutDetails } from "./checkoutRules";
import { additions } from "./catalog";
import { NEGROS_OCCIDENTAL_BARANGAYS, NEGROS_OCCIDENTAL_CITIES, NEGROS_OCCIDENTAL_PROVINCE } from "./negrosOccidental";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import {
  adminUpdateOrderStatusInDb,
  cancelOrderInDb,
  confirmOrderReceivedInDb,
  createServiceRequestInDb,
  deleteProductInDb,
  deleteServiceRequestInDb,
  deleteSupplierInDb,
  fetchAllProfilesFromDb,
  fetchCartFromDb,
  fetchOrderStatusCountsFromDb,
  fetchOrdersFromDb,
  fetchOrdersPageFromDb,
  fetchProductsFromDb,
  fetchProfileFromDb,
  fetchServiceRequestsFromDb,
  fetchStoreSettingsFromDb,
  fetchSuppliersFromDb,
  formatDbError,
  markOrderPaidInDb,
  placeOrderInDb,
  saveStoreSettingsInDb,
  setUserRoleInDb,
  syncCartToDb,
  updateProfileInDb,
  updateServiceRequestStatusInDb,
  upsertProductInDb,
  upsertSupplierInDb,
  type AdminProfileRecord,
  type OrderStatus,
  type ServiceRequestRecord,
  type StoreSettingsRecord,
  type SupplierRecord,
} from "./lib/db";

type Product = {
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

type Profile = {
  name: string;
  email: string;
  mobile: string;
  property: string;
  address: string;
  role?: "customer" | "admin";
};

const SEED: Product[] = [
  {
    id: "pro-ptz-dome-camera",
    name: "PinoyTech Pro PTZ Dome Camera",
    category: "Smart Cameras",
    price: 6499,
    stock: 18,
    description: "Professional pan, tilt, and zoom monitoring for wide indoor and outdoor coverage.",
    specs: ["Pan, tilt, and zoom", "High-definition video", "Night vision", "Remote monitoring"],
    eligible: true,
    accent: "blue",
    image: "/products/pro-ptz-dome-camera.png",
  },
  {
    id: "dual-lens-wifi-ptz-camera",
    name: "PinoyTech Dual-Lens Wi-Fi PTZ Camera",
    category: "Smart Cameras",
    price: 3299,
    stock: 14,
    description: "Dual-lens Wi-Fi security with floodlights, two-way viewing, and flexible coverage.",
    specs: ["Dual-lens viewing", "Wi-Fi connectivity", "Built-in floodlights", "Pan and tilt control"],
    eligible: true,
    accent: "indigo",
    image: "/products/dual-lens-wifi-ptz-camera.png",
  },
  {
    id: "wifi-smart-plug",
    name: "PinoyTech Wi-Fi Smart Plug",
    category: "Smart Plugs",
    price: 499,
    stock: 8,
    description: "Simple app-based control for everyday appliances, schedules, and home routines.",
    specs: ["Wi-Fi control", "App scheduling", "Voice control", "Compact socket design"],
    eligible: false,
    accent: "teal",
    image: "/products/wifi-smart-plug.png",
    lowStock: true,
  },
  {
    id: "smart-rgb-led-bulb",
    name: "PinoyTech Smart RGB LED Bulb",
    category: "Smart Lighting",
    price: 699,
    stock: 24,
    description: "App-controlled color lighting with adjustable brightness and easy scheduling.",
    specs: ["RGB color lighting", "Adjustable brightness", "App control", "Lighting schedules"],
    eligible: false,
    accent: "amber",
    image: "/products/smart-rgb-led-bulb.png",
  },
  {
    id: "home-security-starter-bundle",
    name: "PinoyTech Home Security Starter Bundle",
    category: "Bundles",
    price: 5999,
    stock: 7,
    description: "An essential security set for monitoring entrances, movement, and activity at home.",
    specs: ["Security camera", "Door and window sensors", "Motion sensor", "Control hub"],
    eligible: true,
    accent: "violet",
    image: "/products/home-security-starter-bundle.png",
    bundle: true,
  },
  {
    id: "complete-smart-home-bundle",
    name: "PinoyTech Complete Smart Home Bundle",
    category: "Bundles",
    price: 14999,
    stock: 0,
    description: "A complete connected-home set for lighting, security, sensing, and central control.",
    specs: ["Smart wall switches", "Control hub", "Security cameras", "Sensors and smart speaker"],
    eligible: true,
    accent: "rose",
    image: "/products/complete-smart-home-bundle.png",
    bundle: true,
  },
  ...additions,
];

const CATEGORIES = ["Smart Cameras", "Smart Plugs", "Smart Lighting", "Sensors & Hubs", "Bundles"];
type Order = { id: string; date: string; email: string; items: Product[]; checkout?: CheckoutDetails; paid?: boolean; status?: string; request?: string };
const ORDER_STATUSES: OrderStatus[] = ["To Pay", "To Ship", "To Receive", "Completed", "Cancelled"];
const normalizeOrderStatus = (status?: string): OrderStatus => {
  if (status === "To Pay" || status === "To Ship" || status === "To Receive" || status === "Completed" || status === "Cancelled") return status;
  return "To Ship";
};
const orderStatusPillClass = (status: OrderStatus) =>
  status === "Completed"
    ? "!bg-emerald-50 !text-emerald-700"
    : status === "Cancelled"
      ? "!bg-rose-50 !text-rose-700"
      : status === "To Receive"
        ? "!bg-blue-50 !text-blue-700"
        : status === "To Ship"
          ? "!bg-indigo-50 !text-indigo-700"
          : "!bg-amber-50 !text-amber-700";

const Catalog = createContext({
  products: SEED,
  orders: [] as Order[],
  serviceRequests: [] as ServiceRequestRecord[],
  markPaid: async (_id: string): Promise<void> => {},
  cancelOrder: async (_id: string): Promise<void> => {},
  confirmOrderReceived: async (_id: string): Promise<void> => {},
  adminUpdateOrderStatus: async (_id: string, _status: OrderStatus): Promise<void> => {},
  upsertProduct: async (_p: Product): Promise<void> => {},
  deleteProduct: async (_id: string): Promise<void> => {},
  createServiceRequest: async (_orderId: string | null, _subject: string, _details: string): Promise<void> => {},
  updateServiceRequestStatus: async (_id: string, _status: "Open" | "In Progress" | "Resolved"): Promise<void> => {},
  deleteServiceRequest: async (_id: string): Promise<void> => {},
});
const lowStock = (p: Product) => p.stock > 0 && p.stock <= (p.lowStock ? 8 : 5);
const sku = (p: Product) => p.sku ?? `PT-${p.id.toUpperCase()}`;

const money = (value: number) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(value);

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    shield: <><path d="M12 3 5 6v5c0 4.6 2.9 8.1 7 10 4.1-1.9 7-5.4 7-10V6l-7-3Z"/><path d="m9.5 12 1.7 1.7 3.7-4"/></>,
    store: <><path d="M4 10v10h16V10"/><path d="M3 10 5 4h14l2 6c-.7 1.3-2 2-3.5 2s-2.8-.7-3.5-2c-.7 1.3-2 2-3.5 2S7.7 11.3 7 10c-.7 1.3-2 2-3.5 2"/><path d="M9 20v-5h6v5"/></>,
    arrow: <><path d="M5 12h14"/><path d="m14 7 5 5-5 5"/></>,
    back: <><path d="M19 12H5"/><path d="m10 17-5-5 5-5"/></>,
    eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></>,
    eyeoff: <><path d="m3 3 18 18"/><path d="M10.6 6.2A10.5 10.5 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-2.1 2.8M6.5 6.5C3.5 8.3 2 12 2 12s3.5 6 10 6c1.5 0 2.8-.3 4-.8"/></>,
    cart: <><path d="M3 4h2l2.2 10h10.9l2-7H6"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M4 21c.7-4.4 3.3-7 8-7s7.3 2.6 8 7"/></>,
    box: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16"/></>,
    chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>,
    home: <><path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/></>,
  };
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Logo({ light = false }: { light?: boolean }) {
  return <div className={`logo ${light ? "logo-light" : ""}`}><span className="logo-mark"><span /></span><span>PinoyTech <b>Solutions</b></span></div>;
}

function Button({ children, variant = "primary", className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) {
  return <button className={`btn btn-${variant} ${className}`} {...props}>{children}</button>;
}

function Field({ label, error, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  return <label className="field"><span>{label}</span><input className={error ? "input-error" : ""} {...props}/>{error && <small className="error-text">{error}</small>}</label>;
}

function Alert({ children, tone = "success" }: { children: ReactNode; tone?: "success" | "error" | "info" }) {
  return <div className={`alert alert-${tone}`}><Icon name={tone === "success" ? "check" : tone === "error" ? "clock" : "shield"} size={17}/><span>{children}</span></div>;
}

function useRoute() {
  const [route, setRoute] = useState(location.pathname + location.search);
  useEffect(() => {
    const onPop = () => setRoute(location.pathname + location.search);
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const go = (path: string) => {
    history.pushState({}, "", path);
    setRoute(path);
    scrollTo({ top: 0, behavior: "smooth" });
  };
  return { route, path: route.split("?")[0], go };
}

function AuthShell({ children, kind = "customer" }: { children: ReactNode; kind?: string }) {
  return <main className={`auth-page auth-${kind}`}>
    <aside className="auth-aside"><Logo light/><div><div className="eyebrow light">PINOYTECH SOLUTIONS</div><h2>{kind === "admin" ? "Run your smart-home business with clarity." : "A smarter home is just a few clicks away."}</h2><p>{kind === "admin" ? "One workspace for products, orders, installations, service, and insights." : "Shop trusted smart devices, book expert installation, and manage it all in one place."}</p></div><small>Secure prototype environment</small></aside>
    <section className="auth-main">{children}</section>
  </main>;
}

function PasswordField({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const [show, setShow] = useState(false);
  return <label className="field"><span>{label}</span><div className="password-wrap"><input type={show ? "text" : "password"} value={value} onChange={e => onChange(e.target.value)} className={error ? "input-error" : ""}/><button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}><Icon name={show ? "eyeoff" : "eye"}/></button></div>{error && <small className="error-text">{error}</small>}</label>;
}

function LoginPage({ kind, go, onSuccess, setPendingCheckout }: { kind: "admin" | "customer"; go: (p: string) => void; onSuccess: () => void; setPendingCheckout: (v: boolean) => void }) {
  const isAdmin = kind === "admin";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string,string>>({});
  const [loading, setLoading] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string,string> = {};
    if (!email.trim()) next.email = "Email is required.";
    if (!password) next.password = "Password is required.";
    if (Object.keys(next).length) return setErrors(next);
    if (!supabase || !isSupabaseConfigured) {
      const normalizedEmail = email.trim().toLowerCase();
      const trimmedPassword = password.trim();
      const valid = isAdmin
        ? normalizedEmail === "admin@pinoytech.ph" && trimmedPassword === "demo1234"
        : normalizedEmail === "customer@example.com" && trimmedPassword === "demo1234";
      if (!valid) return setErrors({ form: "The email or password you entered is incorrect." });
      setLoading(true);
      setTimeout(() => { setLoading(false); onSuccess(); }, 250);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error || !data.user) {
        setErrors({ form: error?.message ?? "The email or password you entered is incorrect." });
        return;
      }
      if (isAdmin) {
        const prof = await fetchProfileFromDb(data.user.id);
        if (prof?.role !== "admin") {
          await supabase.auth.signOut();
          setErrors({ form: "This account does not have admin access." });
          return;
        }
      }
      onSuccess();
    } catch {
      setErrors({ form: "Could not sign in right now. Please try again." });
    } finally {
      setLoading(false);
    }
  };
  return <AuthShell kind={kind}><div className="auth-card">
    {isAdmin && <button className="back-link" onClick={() => go("/storefront")}><Icon name="back" size={17}/> Back to Storefront</button>}
    <div className="mobile-logo"><Logo/></div>
    <div className="auth-heading"><span className="mini-icon"><Icon name={isAdmin ? "shield" : "user"}/></span><h1>{isAdmin ? "PinoyTech Admin Portal" : "Sign in to PinoyTech Solutions"}</h1><p>{isAdmin ? "Access operations and business management." : "Welcome back. Access your orders and smart-home services."}</p></div>
    {errors.form && <Alert tone="error">{errors.form}</Alert>}
    <form onSubmit={submit}>
      <Field label="Email address" type="email" placeholder={isAdmin ? "name@pinoytech.ph" : "you@example.com"} value={email} onChange={e => {setEmail(e.target.value); setErrors({});}} error={errors.email}/>
      <PasswordField label="Password" value={password} onChange={v => {setPassword(v); setErrors({});}} error={errors.password}/>
      <div className="form-row"><label className="checkbox"><input type="checkbox"/> Remember me</label><button type="button" className="text-link" onClick={() => go(`/${kind}/forgot-password`)}>Forgot password?</button></div>
      <Button className="full" disabled={loading}>{loading ? <><span className="spinner"/> Signing in…</> : isAdmin ? "Sign In to Admin Portal" : "Sign In"}</Button>
    </form>
    {!isAdmin && <><p className="auth-switch">New to PinoyTech? <button onClick={() => go("/customer/register")}>Create Customer Account</button></p><button className="guest-link block" onClick={() => {setPendingCheckout(false); go("/storefront");}}>Continue Browsing as Guest</button></>}
    {!isSupabaseConfigured && <div className="demo-box"><strong>Local preview mode (add .env for Supabase Auth)</strong><span>Email: {isAdmin ? "admin@pinoytech.ph" : "customer@example.com"}</span><span>Password: demo1234</span></div>}
  </div></AuthShell>;
}

function ForgotPassword({ kind, go }: { kind: string; go: (p: string) => void }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return setError("Email is required.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (!supabase || !isSupabaseConfigured) return setError("Supabase is not configured.");
    setLoading(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/${kind}/login`,
      });
      if (resetError) return setError(resetError.message);
      setError(""); setSent(true);
    } catch {
      setError("Could not send reset email. Try again.");
    } finally {
      setLoading(false);
    }
  };
  return <AuthShell kind={kind}><div className="auth-card narrow">
    <button className="back-link" onClick={() => go(`/${kind}/login`)}><Icon name="back" size={17}/> Back to {kind === "admin" ? "Admin " : ""}Sign In</button>
    <div className="auth-heading"><span className="mini-icon"><Icon name="shield"/></span><h1>Reset your password</h1><p>Enter your email and we’ll send password reset instructions.</p></div>
    {sent ? <><Alert>If this email is registered, a password reset link has been sent.</Alert><Button className="full" onClick={() => go(`/${kind}/login`)}>Return to Sign In</Button></> :
    <form onSubmit={submit}><Field label="Email address" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} error={error}/><Button className="full" disabled={loading}>{loading ? "Sending…" : "Send Reset Link"}</Button></form>}
  </div></AuthShell>;
}

function RegisterPage({ go, onRegister }: { go: (p: string) => void; onRegister: (p: Profile) => void }) {
  const [data, setData] = useState({ name: "", email: "", password: "", confirm: "", mobile: "", property: "", city: "", barangay: "", street: "", terms: false });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const barangays = data.city ? NEGROS_OCCIDENTAL_BARANGAYS[data.city] ?? [] : [];
  const update = (key: string, value: string | boolean) => {
    setData(prev => ({ ...prev, [key]: value }));
    setFieldErrors(prev => ({ ...prev, [key]: "" }));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(""); setNotice("");
    const nextErrors: Record<string, string> = {};
    if (!data.city) nextErrors.city = "Select a city or municipality.";
    if (!data.barangay) nextErrors.barangay = "Select a barangay.";
    if (!data.street.trim()) nextErrors.street = "Enter your house/unit and street.";
    setFieldErrors(nextErrors);
    if (!data.name.trim() || !data.email.trim() || !data.password || !data.confirm || !data.mobile.trim() || !data.property || Object.keys(nextErrors).length) {
      return setError(Object.values(nextErrors)[0] ?? "Complete all fields to create your account.");
    }
    if (data.password.length < 6) return setError("Password must be at least 6 characters.");
    if (data.password !== data.confirm) return setError("Passwords do not match.");
    if (!data.terms) return setError("You must accept the terms and privacy policy.");
    const combinedAddress = `${data.street.trim()}, ${data.barangay}, ${data.city}, ${NEGROS_OCCIDENTAL_PROVINCE}`;
    const profilePayload: Profile = { name: data.name.trim(), email: data.email.trim(), mobile: data.mobile.trim(), property: data.property, address: combinedAddress };
    if (!supabase || !isSupabaseConfigured) {
      onRegister(profilePayload);
      return;
    }
    setLoading(true);
    try {
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: profilePayload.email,
        password: data.password,
        options: {
          data: {
            name: profilePayload.name,
            mobile: profilePayload.mobile,
            property: profilePayload.property,
            address: profilePayload.address,
          },
        },
      });
      if (signUpError) return setError(signUpError.message);
      if (signUpData.session) {
        onRegister(profilePayload);
      } else {
        setNotice("Account created! Please check your email to confirm your address before signing in.");
      }
    } catch {
      setError("Could not create account. Please try again.");
    } finally {
      setLoading(false);
    }
  };
  return <main className="register-page"><header className="simple-header"><Logo/><button className="back-link" onClick={() => go("/")}><Icon name="back" size={17}/> Back to Sign In</button></header>
    <div className="register-wrap"><div className="register-intro"><div className="eyebrow">YOUR SMART HOME, ORGANIZED</div><h1>Create your PinoyTech customer account</h1><p>Save your details, track every delivery, and manage installations and warranties from one simple account.</p><ul><li><Icon name="check"/> Faster checkout with a saved address</li><li><Icon name="check"/> Live order and installation updates</li><li><Icon name="check"/> Warranty records in one place</li></ul></div>
      <section className="register-card"><h2>Customer details</h2><p>Use the details you want shown in My Account.</p>{error && <Alert tone="error">{error}</Alert>}{notice && <Alert>{notice}</Alert>}<form noValidate onSubmit={submit}>
        <div className="form-grid"><Field label="Full name" value={data.name} onChange={e => update("name", e.target.value)} placeholder="Your full name"/><Field label="Email address" type="email" value={data.email} onChange={e => update("email", e.target.value)} placeholder="you@example.com"/><PasswordField label="Password" value={data.password} onChange={v => update("password", v)}/><PasswordField label="Confirm password" value={data.confirm} onChange={v => update("confirm", v)}/><Field label="Mobile number" value={data.mobile} onChange={e => update("mobile", e.target.value)} placeholder="+63 9XX XXX XXXX"/><label className="field"><span>Property type</span><select value={data.property} onChange={e => update("property", e.target.value)}><option value="">Select property type</option><option>Homeowner</option><option>Condo Resident</option><option>Small Business</option></select></label></div>
        <div className="field"><span>Delivery address</span></div>
        <div className="form-grid">
          <label className="field"><span>City or municipality</span><select required value={data.city} onChange={e => { setData(prev => ({ ...prev, city: e.target.value, barangay: "" })); setFieldErrors(prev => ({ ...prev, city: "", barangay: "" })); }}><option value="" disabled>Select city or municipality</option>{NEGROS_OCCIDENTAL_CITIES.map(c => <option key={c} value={c}>{c}</option>)}</select>{fieldErrors.city && <small className="error-text">{fieldErrors.city}</small>}</label>
          <label className="field"><span>Barangay</span><select required disabled={!data.city} value={data.barangay} onChange={e => update("barangay", e.target.value)}><option value="" disabled>{data.city ? "Select barangay" : "Select city first"}</option>{barangays.map(b => <option key={b} value={b}>{b}</option>)}</select>{fieldErrors.barangay && <small className="error-text">{fieldErrors.barangay}</small>}</label>
          <Field label="Province" value={NEGROS_OCCIDENTAL_PROVINCE} readOnly required/>
          <Field label="House/unit and street" value={data.street} onChange={e => update("street", e.target.value)} placeholder="House/unit number, building, street" error={fieldErrors.street} required/>
        </div>
        <label className="checkbox terms"><input type="checkbox" checked={data.terms} onChange={e => update("terms", e.target.checked)}/> I agree to the Terms of Service and Privacy Policy.</label>
        <Button className="full" disabled={loading}>{loading ? "Creating account…" : "Create Customer Account"}</Button>
      </form><p className="auth-switch">Already have an account? <button onClick={() => go("/customer/login")}>Sign In</button></p></section>
    </div></main>;
}

const ADMIN_NAV = ["Dashboard", "Products", "Inventory", "Orders", "Installations", "Warranty & Service", "Suppliers", "Customers", "Reports & BI", "Staff Management", "Settings"];
const DATED_ADMIN_SECTIONS = new Set(["Dashboard", "Orders", "Installations", "Warranty & Service", "Customers", "Reports & BI"]);

function AdminPeriodBar({
  period,
  setPeriod,
  range,
  loading,
}: {
  period: AdminPeriodFilter;
  setPeriod: (next: AdminPeriodFilter) => void;
  range: ManilaDateRange;
  loading: boolean;
}) {
  const maxMonth = getMaxMonthForYear(period.year);
  const isDefault = period.year === "all";
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-bold uppercase tracking-wider text-slate-500">
          Year (Asia/Manila)
          <select
            aria-label="Filter year"
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
            value={String(period.year)}
            onChange={e => {
              const raw = e.target.value;
              if (raw === "all") {
                setPeriod(DEFAULT_ADMIN_PERIOD);
                return;
              }
              const yr = Number(raw) as Exclude<AdminYear, "all">;
              const yrMax = getMaxMonthForYear(yr);
              setPeriod({ year: yr, fromMonth: 1, toMonth: yrMax });
            }}
          >
            {ADMIN_YEARS.map(y => (
              <option key={String(y)} value={String(y)}>
                {y === "all" ? "All (2023–2026)" : String(y)}
              </option>
            ))}
          </select>
        </label>

        {period.year !== "all" && (
          <>
            <label className="grid gap-1 text-xs font-bold uppercase tracking-wider text-slate-500">
              From month
              <select
                aria-label="From month"
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                value={period.fromMonth}
                onChange={e => {
                  const nextFrom = Number(e.target.value);
                  setPeriod(normalizePeriodFilter({ ...period, fromMonth: nextFrom }));
                }}
              >
                {MONTH_OPTIONS.filter(m => m.value <= maxMonth).map(m => (
                  <option key={m.value} value={m.value} disabled={m.value > period.toMonth}>
                    {m.full}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-1 text-xs font-bold uppercase tracking-wider text-slate-500">
              To month
              <select
                aria-label="To month"
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                value={period.toMonth}
                onChange={e => {
                  const nextTo = Number(e.target.value);
                  setPeriod(normalizePeriodFilter({ ...period, toMonth: nextTo }));
                }}
              >
                {MONTH_OPTIONS.filter(m => m.value <= maxMonth).map(m => (
                  <option key={m.value} value={m.value} disabled={m.value < period.fromMonth}>
                    {m.full}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <Button
          type="button"
          variant="outline"
          disabled={isDefault}
          onClick={() => setPeriod(DEFAULT_ADMIN_PERIOD)}
        >
          Reset
        </Button>
      </div>

      <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-800">
          Period: {range.label}
        </span>
        {loading && <span className="text-slate-500">Loading…</span>}
      </div>
    </div>
  );
}

function AdminPortal({ path, go, visitStorefront }: { path: string; go: (p: string) => void; visitStorefront: () => void }) {
  const { orders: catalogOrders, serviceRequests: catalogServiceRequests } = useContext(Catalog);
  const [menu, setMenu] = useState(false);
  const [saved, setSaved] = useState(false);
  const [period, setPeriod] = useState<AdminPeriodFilter>(DEFAULT_ADMIN_PERIOD);
  const range = getManilaDateRange(period);
  const [periodOrders, setPeriodOrders] = useState<Order[]>(catalogOrders);
  const [periodServiceRequests, setPeriodServiceRequests] = useState<ServiceRequestRecord[]>(catalogServiceRequests);
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [periodError, setPeriodError] = useState("");

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured) {
      setPeriodOrders(catalogOrders.filter(o => isIsoInRange(o.date, range)));
      setPeriodServiceRequests(catalogServiceRequests.filter(r => isIsoInRange(r.created_at, range)));
      setPeriodError("");
      return;
    }
    setLoadingPeriod(true);
    setPeriodError("");
    Promise.all([fetchOrdersFromDb(range), fetchServiceRequestsFromDb(range)])
      .then(([ords, reqs]) => {
        if (!active) return;
        setPeriodOrders(ords);
        setPeriodServiceRequests(reqs);
      })
      .catch(err => {
        if (active) setPeriodError(formatDbError(err, "Could not load period data."));
      })
      .finally(() => {
        if (active) setLoadingPeriod(false);
      });
    return () => { active = false; };
  }, [range.startIso, range.endExclusiveIso, catalogOrders, catalogServiceRequests]);

  const slug = path.replace("/admin/", "");
  const active = slug === "dashboard" ? "Dashboard" : ADMIN_NAV.find(x => x.toLowerCase().replace(/ & /g, "-").replace(/ /g, "-") === slug) || "Dashboard";
  const nav = (item: string) => go(item === "Dashboard" ? "/admin/dashboard" : `/admin/${item.toLowerCase().replace(/ & /g, "-").replace(/ /g, "-")}`);
  const isDated = DATED_ADMIN_SECTIONS.has(active);

  return <main className="admin-layout"><aside className={`admin-sidebar ${menu ? "open" : ""}`}><Logo light/><div className="org-lock"><Icon name="shield" size={16}/><span><small>ORGANIZATION</small>PinoyTech Solutions</span></div><nav>{ADMIN_NAV.map((item, i) => <button key={item} className={active === item ? "active" : ""} onClick={() => {nav(item); setMenu(false);}}><Icon name={i === 0 ? "chart" : i < 5 ? "box" : i === 8 ? "chart" : "user"} size={19}/>{item}</button>)}</nav><div className="sidebar-foot">Admin Portal • Prototype</div></aside>
    <section className="admin-main"><header className="admin-top"><button className="menu-button" onClick={() => setMenu(!menu)}><Icon name="menu"/></button><div><span className="breadcrumb">ADMIN PORTAL / {active.toUpperCase()}</span><h1>{active}</h1></div><div className="top-actions"><Button variant="outline" onClick={visitStorefront}><Icon name="store" size={17}/> Visit Customer Storefront</Button><button className="admin-profile"><span>PA</span><div><strong>PinoyTech Admin</strong><small>Administrator</small></div></button></div></header>
      <div className="admin-content">
        {isDated && <AdminPeriodBar period={period} setPeriod={setPeriod} range={range} loading={loadingPeriod} />}
        {isDated && periodError && <div className="mb-4"><Alert tone="error">{periodError}</Alert></div>}
        {active === "Dashboard" ? <AdminDashboard go={go} orders={periodOrders} serviceRequests={periodServiceRequests} period={period} range={range}/> : active === "Settings" ? <Settings saved={saved} setSaved={setSaved}/> : <AdminModule name={active} periodOrders={periodOrders} periodServiceRequests={periodServiceRequests} range={range}/>}
      </div>
    </section></main>;
}

function manilaDateParts(iso: string): { year: number; month: number } | null {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(d);
  return {
    year: Number(parts.find(p => p.type === "year")?.value ?? 0),
    month: Number(parts.find(p => p.type === "month")?.value ?? 0),
  };
}

function AdminDashboard({
  go,
  orders,
  serviceRequests,
  period,
  range,
}: {
  go: (p: string) => void;
  orders: Order[];
  serviceRequests: ServiceRequestRecord[];
  period: AdminPeriodFilter;
  range: ManilaDateRange;
}) {
  const { products: PRODUCTS } = useContext(Catalog);
  const installations = orders.filter(order=>order.checkout?.installation);
  const openRequests = serviceRequests.filter(r => r.status !== "Resolved");
  const low = PRODUCTS.filter(lowStock).sort((a,b)=>a.stock-b.stock);
  const out = PRODUCTS.filter(p=>p.stock===0);

  const buckets = period.year === "all"
    ? ([2023, 2024, 2025, 2026] as const).map(yr => ({
        label: String(yr),
        value: orders
          .filter(o => manilaDateParts(o.date)?.year === yr)
          .reduce((sum, o) => sum + o.items.reduce((total, p) => total + p.price, 0) + (o.checkout?.fee ?? 0), 0),
      }))
    : MONTH_OPTIONS.filter(m => m.value >= period.fromMonth && m.value <= period.toMonth).map(m => ({
        label: m.short,
        value: orders
          .filter(o => {
            const p = manilaDateParts(o.date);
            return p?.year === period.year && p.month === m.value;
          })
          .reduce((sum, o) => sum + o.items.reduce((total, p) => total + p.price, 0) + (o.checkout?.fee ?? 0), 0),
      }));

  const peak = Math.max(1, ...buckets.map(b => b.value));
  const totalSales = orders.reduce((sum, o) => sum + o.items.reduce((total, p) => total + p.price, 0) + (o.checkout?.fee ?? 0), 0);

  const metrics = [
    ["Orders", orders.length, `Period: ${range.label}`, "orders", "blue"],
    ["Low-stock items", low.length, `Current · ${out.length} out of stock`, "inventory", "amber"],
    ["Installations", installations.length, `Period: ${range.label}`, "installations", "violet"],
    ["Open service requests", openRequests.length, `${serviceRequests.length} total (${range.label})`, "warranty-service", "rose"],
  ];
  return <><Alert>Welcome back, PinoyTech Admin.</Alert><div className="section-title"><div><h2>Business overview</h2><p>Showing dated metrics for <strong>{range.label}</strong> (stock counts are Current).</p></div><span>{range.label}</span></div><div className="metric-grid">{metrics.map(m => <button key={m[0]} className={`metric metric-${m[4]}`} onClick={() => go(`/admin/${m[3]}`)}>{m[3] === "inventory" && low.length ? <ProductThumb product={low[0]}/> : <div className="metric-icon"><Icon name={m[3] === "orders" ? "cart" : m[3] === "installations" ? "clock" : "box"}/></div>}<span>{m[0]}</span><strong>{m[1]}</strong><small>{m[2]}</small><i><Icon name="arrow" size={17}/></i></button>)}</div>
    <div className="dashboard-grid"><section className="panel sales-panel"><div className="panel-head"><div><h3>Sales summary</h3><p>Order value for {range.label}</p></div><button onClick={() => go("/admin/reports-bi")}>View report <Icon name="arrow" size={15}/></button></div>{orders.length ? <><div className="sales-total"><strong>{money(totalSales)}</strong><span>{orders.length} {orders.length === 1 ? "order" : "orders"} in {range.label}</span></div><div className="chart">{buckets.map(day => <div key={day.label} title={`${day.label}: ${money(day.value)}`}><span style={{height: `${day.value/peak*100}%`}}/><small>{day.label}</small></div>)}</div></> : <div className="py-10 text-center text-sm text-slate-500">No data</div>}</section>
      <section className="panel"><div className="panel-head"><div><h3>Attention required</h3><p>Current inventory & period requests</p></div></div><div className="task-list">{[...out,...low].slice(0,5).map(p => <button key={p.id} onClick={() => go("/admin/inventory")}><span className={p.stock ? "dot amber" : "dot red"}/>{p.name}<small>Current · {p.stock ? `${p.stock} units remaining` : "Out of stock"}</small></button>)}<button onClick={() => go("/admin/installations")}><span className="dot blue"/>{installations.length} installation requests<small>{range.label}</small></button></div></section></div></>;
}

function SuppliersPanel() {
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "Active" | "Inactive">("all");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [editing, setEditing] = useState<SupplierRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    contact_person: "",
    email: "",
    phone: "",
    category: CATEGORIES[0],
    lead_time_days: "7",
    status: "Active" as "Active" | "Inactive",
    notes: "",
  });

  const load = async () => {
    setLoading(true);
    try {
      const rows = await fetchSuppliersFromDb();
      setSuppliers(rows);
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not load suppliers." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setForm({ name: "", contact_person: "", email: "", phone: "", category: CATEGORIES[0], lead_time_days: "7", status: "Active", notes: "" });
    setEditing(null);
    setCreating(true);
    setNotice(null);
  };

  const openEdit = (s: SupplierRecord) => {
    setForm({
      name: s.name,
      contact_person: s.contact_person,
      email: s.email,
      phone: s.phone,
      category: s.category,
      lead_time_days: String(s.lead_time_days),
      status: s.status,
      notes: s.notes,
    });
    setCreating(false);
    setEditing(s);
    setNotice(null);
  };

  const saveSupplier = async (e: FormEvent) => {
    e.preventDefault();
    const leadDays = Number(form.lead_time_days);
    if (!form.name.trim() || !Number.isInteger(leadDays) || leadDays < 0) {
      setNotice({ tone: "error", text: "Enter a supplier name and a valid non-negative lead time." });
      return;
    }
    setSaving(true);
    try {
      await upsertSupplierInDb({
        ...(editing ? { id: editing.id } : {}),
        name: form.name,
        contact_person: form.contact_person,
        email: form.email,
        phone: form.phone,
        category: form.category,
        lead_time_days: leadDays,
        status: form.status,
        notes: form.notes,
      });
      await load();
      setNotice({ tone: "success", text: editing ? `Updated ${form.name.trim()}.` : `Added ${form.name.trim()}.` });
      setEditing(null);
      setCreating(false);
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not save supplier." });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (s: SupplierRecord) => {
    if (!window.confirm(`Delete supplier "${s.name}"?`)) return;
    try {
      await deleteSupplierInDb(s.id);
      setSuppliers(prev => prev.filter(item => item.id !== s.id));
      setNotice({ tone: "success", text: `Removed ${s.name}.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not delete supplier." });
    }
  };

  const filtered = suppliers.filter(s => {
    if (statusFilter !== "all" && s.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [s.name, s.contact_person, s.email, s.phone, s.category].join(" ").toLowerCase().includes(q);
  });

  return (
    <>
      <div className="section-title">
        <div>
          <h2>Suppliers</h2>
          <p>Manage PinoyTech Solutions hardware suppliers, lead times, and contacts.</p>
        </div>
        <Button onClick={openCreate}>New Supplier</Button>
      </div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {(creating || editing) && (
        <section className="panel mb-5">
          <h3>{editing ? `Edit ${editing.name}` : "New Supplier"}</h3>
          <form onSubmit={saveSupplier} className="mt-4 grid gap-3">
            <div className="form-grid">
              <Field label="Supplier name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
              <Field label="Contact person" value={form.contact_person} onChange={e => setForm({ ...form, contact_person: e.target.value })} />
              <Field label="Email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
              <Field label="Phone" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
              <label className="field">
                <span>Primary category</span>
                <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                  {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <Field label="Lead time (days)" type="number" min={0} value={form.lead_time_days} onChange={e => setForm({ ...form, lead_time_days: e.target.value })} />
              <label className="field">
                <span>Status</span>
                <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as "Active" | "Inactive" })}>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </label>
            </div>
            <Field label="Notes" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Terms, warranty handling, or delivery notes" />
            <div className="flex gap-2">
              <Button disabled={saving}>{saving ? "Saving…" : "Save Supplier"}</Button>
              <Button type="button" variant="outline" onClick={() => { setCreating(false); setEditing(null); }}>Cancel</Button>
            </div>
          </form>
        </section>
      )}
      <section className="panel admin-product-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <input
            aria-label="Search suppliers"
            className="min-h-10 w-full max-w-xs rounded-lg border border-slate-300 px-3 text-sm"
            placeholder="Search name, contact, or email"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <label className="text-sm font-medium text-slate-700">
            Status{" "}
            <select
              className="ml-1 min-h-10 rounded-lg border border-slate-300 px-2 text-sm"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as "all" | "Active" | "Inactive")}
            >
              <option value="all">All ({suppliers.length})</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </label>
        </div>
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading suppliers…</div>
        ) : filtered.length ? (
          <>
            <div className="admin-table-head">
              <span>Supplier</span>
              <span>Category</span>
              <span>Lead time</span>
              <span>Status / Actions</span>
            </div>
            {filtered.map(s => (
              <div className="admin-product-row" key={s.id}>
                <div>
                  <span>
                    <strong>{s.name}</strong>
                    <small>{s.contact_person || "No contact"} · {s.email || s.phone || "No contact info"}</small>
                  </span>
                </div>
                <span>{s.category}</span>
                <strong>{s.lead_time_days} days</strong>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`status-pill ${s.status === "Active" ? "!bg-emerald-50 !text-emerald-700" : "!bg-slate-100 !text-slate-600"}`}>
                    {s.status}
                  </span>
                  <button type="button" onClick={() => openEdit(s)} className="text-xs font-bold text-blue-700 hover:underline">Edit</button>
                  <button type="button" onClick={() => handleDelete(s)} className="text-xs font-bold text-rose-600 hover:underline">Delete</button>
                </div>
              </div>
            ))}
          </>
        ) : (
          <div className="p-6 text-sm text-slate-500">No suppliers match your filter.</div>
        )}
      </section>
    </>
  );
}

function CustomersPanel({ orders, range }: { orders: Order[]; range: ManilaDateRange }) {
  const [profiles, setProfiles] = useState<AdminProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    fetchAllProfilesFromDb(range)
      .then(rows => setProfiles(rows.filter(r => r.role === "customer")))
      .catch(err => setError(formatDbError(err, "Could not load customers.")))
      .finally(() => setLoading(false));
  }, [range.startIso, range.endExclusiveIso]);

  const orderStats = (email: string) => {
    const normalized = email.trim().toLowerCase();
    const matched = orders.filter(o => o.email.trim().toLowerCase() === normalized);
    const totalSpent = matched.reduce((sum, o) => sum + o.items.reduce((s, p) => s + p.price, 0) + (o.checkout?.fee ?? 0), 0);
    return { count: matched.length, totalSpent };
  };

  const filtered = profiles.filter(c => {
    if (propertyFilter !== "all" && (c.property || "Unspecified") !== propertyFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [c.name, c.email, c.mobile, c.address].join(" ").toLowerCase().includes(q);
  });

  return (
    <section className="panel account-panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Customers ({range.label})</h2>
          <p className="text-sm text-slate-500">Registered customer accounts and order totals for {range.label}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Search customers"
            className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
            placeholder="Search name, email, or phone"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select
            aria-label="Filter by property type"
            className="min-h-10 rounded-lg border border-slate-300 px-2 text-sm"
            value={propertyFilter}
            onChange={e => setPropertyFilter(e.target.value)}
          >
            <option value="all">All properties ({profiles.length})</option>
            <option value="Homeowner">Homeowner</option>
            <option value="Condo Resident">Condo Resident</option>
            <option value="Small Business">Small Business</option>
          </select>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {loading ? (
        <p className="text-sm text-slate-500">Loading customers…</p>
      ) : filtered.length ? (
        filtered.map(c => {
          const stats = orderStats(c.email);
          return (
            <article className="order-row" key={c.id}>
              <div>
                <strong>{c.name || "Unnamed customer"}</strong>
                <small>{c.email} · {c.mobile || "No mobile"}</small>
                <span>{c.property || "Property not set"} · {c.address || "No saved address"}</span>
              </div>
              <div className="text-right">
                <strong>{money(stats.totalSpent)}</strong>
                <small className="block">{stats.count} {stats.count === 1 ? "order" : "orders"}</small>
              </div>
            </article>
          );
        })
      ) : (
        <p className="text-sm text-slate-500">No data</p>
      )}
    </section>
  );
}

function ReportsPanel({
  products,
  orders,
  serviceRequests,
  range,
}: {
  products: Product[];
  orders: Order[];
  serviceRequests: ServiceRequestRecord[];
  range: ManilaDateRange;
}) {
  const orderTotal = (o: Order) => o.items.reduce((sum, p) => sum + p.price, 0) + (o.checkout?.fee ?? 0);
  const totalRevenue = orders.reduce((sum, o) => sum + orderTotal(o), 0);
  const paidRevenue = orders.filter(o => o.paid).reduce((sum, o) => sum + orderTotal(o), 0);
  const avgOrder = orders.length ? Math.round(totalRevenue / orders.length) : 0;
  const installOrders = orders.filter(o => o.checkout?.installation).length;
  const installRate = orders.length ? Math.round((installOrders / orders.length) * 100) : 0;
  const inventoryValue = products.reduce((sum, p) => sum + p.price * p.stock, 0);

  const byCategory = CATEGORIES.map(cat => {
    const rev = orders.reduce((sum, o) => sum + o.items.filter(i => i.category === cat).reduce((s, i) => s + i.price, 0), 0);
    return { cat, rev };
  });
  const maxCatRev = Math.max(1, ...byCategory.map(c => c.rev));

  const productSalesMap = new Map<string, { name: string; units: number; revenue: number }>();
  for (const o of orders) {
    for (const item of o.items) {
      const existing = productSalesMap.get(item.id) ?? { name: item.name, units: 0, revenue: 0 };
      existing.units += 1;
      existing.revenue += item.price;
      productSalesMap.set(item.id, existing);
    }
  }
  const topProducts = Array.from(productSalesMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 6);

  const downloadCsv = (filename: string, rows: string[][]) => {
    const csv = rows.map(r => r.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportOrders = () => {
    downloadCsv(`pinoytech-orders-${range.slug}.csv`, [
      ["Period", "Order ID", "Date", "Email", "Status", "Items", "Total (PHP)", "Paid", "Installation"],
      ...orders.map(o => [range.label, o.id, o.date, o.email, normalizeOrderStatus(o.status), String(o.items.length), String(orderTotal(o)), o.paid ? "Yes" : "No", o.checkout?.installation ? "Yes" : "No"]),
    ]);
  };

  const exportInventory = () => {
    downloadCsv("pinoytech-inventory-current.csv", [
      ["Snapshot", "ID", "Name", "Category", "Price (PHP)", "Stock", "Inventory Value (PHP)"],
      ...products.map(p => ["Current", p.id, p.name, p.category, String(p.price), String(p.stock), String(p.price * p.stock)]),
    ]);
  };

  return (
    <>
      <div className="section-title">
        <div>
          <h2>Reports & BI ({range.label})</h2>
          <p>Sales, installation attach rate for <strong>{range.label}</strong>, and Current inventory valuation.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportOrders}>Export Orders CSV ({range.label})</Button>
          <Button variant="outline" onClick={exportInventory}>Export Inventory CSV (Current)</Button>
        </div>
      </div>

      <div className="metric-grid">
        <div className="metric metric-blue">
          <span>Total order revenue ({range.label})</span>
          <strong>{orders.length ? money(totalRevenue) : "No data"}</strong>
          <small>{orders.length ? `${money(paidRevenue)} collected` : range.label}</small>
        </div>
        <div className="metric metric-amber">
          <span>Average order value ({range.label})</span>
          <strong>{orders.length ? money(avgOrder) : "No data"}</strong>
          <small>{orders.length} total orders</small>
        </div>
        <div className="metric metric-violet">
          <span>Installation attach rate ({range.label})</span>
          <strong>{orders.length ? `${installRate}%` : "No data"}</strong>
          <small>{installOrders} scheduled orders</small>
        </div>
        <div className="metric metric-rose">
          <span>Inventory valuation (Current)</span>
          <strong>{money(inventoryValue)}</strong>
          <small>Current stock · {serviceRequests.filter(r => r.status !== "Resolved").length} open tickets ({range.label})</small>
        </div>
      </div>

      <div className="dashboard-grid">
        <section className="panel">
          <h3>Revenue by category ({range.label})</h3>
          {orders.length ? (
            <div className="mt-4 grid gap-3">
              {byCategory.map(({ cat, rev }) => (
                <div key={cat} className="grid gap-1">
                  <div className="flex justify-between text-sm">
                    <span className="font-medium text-slate-700">{cat}</span>
                    <strong>{money(rev)}</strong>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.round((rev / maxCatRev) * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">No data</p>
          )}
        </section>

        <section className="panel">
          <h3>Top-selling products ({range.label})</h3>
          {topProducts.length ? (
            <div className="mt-3 grid gap-2">
              {topProducts.map(item => (
                <div key={item.name} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm last:border-b-0">
                  <div>
                    <strong className="block text-slate-900">{item.name}</strong>
                    <small className="text-slate-500">{item.units} {item.units === 1 ? "unit" : "units"} sold</small>
                  </div>
                  <strong>{money(item.revenue)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">No data</p>
          )}
        </section>
      </div>
    </>
  );
}

function StaffPanel() {
  const [profiles, setProfiles] = useState<AdminProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const rows = await fetchAllProfilesFromDb();
      setProfiles(rows);
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not load accounts." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const changeRole = async (p: AdminProfileRecord, nextRole: "admin" | "customer") => {
    const actionLabel = nextRole === "admin" ? "Grant admin access to" : "Revoke admin access from";
    if (!window.confirm(`${actionLabel} ${p.email || p.name}?`)) return;
    setUpdatingId(p.id);
    setNotice(null);
    try {
      await setUserRoleInDb(p.id, nextRole);
      setProfiles(prev => prev.map(row => row.id === p.id ? { ...row, role: nextRole } : row));
      setNotice({ tone: "success", text: `Updated ${p.email} to ${nextRole}.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not update role." });
    } finally {
      setUpdatingId(null);
    }
  };

  const filtered = profiles.filter(p => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [p.name, p.email, p.role].join(" ").toLowerCase().includes(q);
  });

  return (
    <section className="panel account-panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Staff Management</h2>
          <p className="text-sm text-slate-500">Manage administrator permissions across registered accounts.</p>
        </div>
        <input
          aria-label="Search accounts"
          className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
          placeholder="Search name or email"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {loading ? (
        <p className="text-sm text-slate-500">Loading accounts…</p>
      ) : filtered.length ? (
        filtered.map(p => (
          <article className="order-row" key={p.id}>
            <div>
              <strong>{p.name || "Unnamed user"}</strong>
              <small>{p.email} · Joined {new Date(p.created_at).toLocaleDateString("en-PH")}</small>
            </div>
            <div className="flex items-center gap-3">
              <span className={`status-pill ${p.role === "admin" ? "!bg-blue-50 !text-blue-700" : "!bg-slate-100 !text-slate-600"}`}>
                {p.role === "admin" ? "Administrator" : "Customer"}
              </span>
              {p.role === "admin" ? (
                <Button
                  variant="outline"
                  disabled={updatingId === p.id}
                  onClick={() => changeRole(p, "customer")}
                >
                  {updatingId === p.id ? "Updating…" : "Revoke Admin"}
                </Button>
              ) : (
                <Button
                  disabled={updatingId === p.id}
                  onClick={() => changeRole(p, "admin")}
                >
                  {updatingId === p.id ? "Updating…" : "Grant Admin"}
                </Button>
              )}
            </div>
          </article>
        ))
      ) : (
        <p className="text-sm text-slate-500">No matching accounts found.</p>
      )}
    </section>
  );
}

function AdminOrdersPanel({
  orders: fallbackOrders,
  range,
  markPaid,
  adminUpdateOrderStatus,
}: {
  orders: Order[];
  range: ManilaDateRange;
  markPaid: (id: string) => Promise<void>;
  adminUpdateOrderStatus: (id: string, status: OrderStatus) => Promise<void>;
}) {
  const PAGE_SIZE = 20;
  const [statusFilter, setStatusFilter] = useState<"All" | OrderStatus>("All");
  const [page, setPage] = useState(1);
  const [pagedOrders, setPagedOrders] = useState<Order[]>(fallbackOrders);
  const [totalFiltered, setTotalFiltered] = useState(fallbackOrders.length);
  const [statusCounts, setStatusCounts] = useState<Record<"All" | OrderStatus, number>>({
    All: fallbackOrders.length,
    "To Pay": fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "To Pay").length,
    "To Ship": fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "To Ship").length,
    "To Receive": fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "To Receive").length,
    Completed: fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "Completed").length,
    Cancelled: fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "Cancelled").length,
  });
  const [loadingPage, setLoadingPage] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const loadOrdersPage = async (targetPage = page, targetFilter = statusFilter) => {
    if (!isSupabaseConfigured) {
      const localFiltered = fallbackOrders.filter(o => targetFilter === "All" || normalizeOrderStatus(o.status) === targetFilter);
      setTotalFiltered(localFiltered.length);
      setPagedOrders(localFiltered.slice((targetPage - 1) * PAGE_SIZE, targetPage * PAGE_SIZE));
      setStatusCounts({
        All: fallbackOrders.length,
        "To Pay": fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "To Pay").length,
        "To Ship": fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "To Ship").length,
        "To Receive": fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "To Receive").length,
        Completed: fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "Completed").length,
        Cancelled: fallbackOrders.filter(o => normalizeOrderStatus(o.status) === "Cancelled").length,
      });
      return;
    }
    setLoadingPage(true);
    try {
      const [pageRes, countsRes] = await Promise.all([
        fetchOrdersPageFromDb({ page: targetPage, pageSize: PAGE_SIZE, statusFilter: targetFilter, range }),
        fetchOrderStatusCountsFromDb(range),
      ]);
      setPagedOrders(pageRes.orders);
      setTotalFiltered(pageRes.total);
      setStatusCounts(countsRes);
    } catch (err) {
      setNotice({ tone: "error", text: formatDbError(err, "Could not load orders.") });
    } finally {
      setLoadingPage(false);
    }
  };

  useEffect(() => {
    setPage(1);
  }, [range.startIso, range.endExclusiveIso]);

  useEffect(() => {
    loadOrdersPage(page, statusFilter);
  }, [page, statusFilter, range.startIso, range.endExclusiveIso, fallbackOrders]);

  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));

  const summarizeItems = (items: Product[]) => {
    const grouped = new Map<string, { product: Product; qty: number }>();
    for (const p of items) {
      const existing = grouped.get(p.id);
      if (existing) existing.qty += 1;
      else grouped.set(p.id, { product: p, qty: 1 });
    }
    return Array.from(grouped.values());
  };

  return (
    <section className="panel account-panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Storefront orders ({range.label})</h2>
          <p className="text-sm text-slate-500">Review customer orders and update fulfillment status for {range.label}.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["All", ...ORDER_STATUSES] as const).map(tab => (
            <button
              key={tab}
              type="button"
              onClick={() => { setStatusFilter(tab); setPage(1); }}
              className={`min-h-9 rounded-full border px-3 text-xs font-bold transition ${
                statusFilter === tab
                  ? "border-blue-700 bg-blue-700 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
              }`}
            >
              {tab} ({statusCounts[tab]})
            </button>
          ))}
        </div>
      </div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {loadingPage ? (
        <p className="py-4 text-sm text-slate-500">Loading orders…</p>
      ) : pagedOrders.length ? (
        <>
          {pagedOrders.map(order => {
            const currentStatus = normalizeOrderStatus(order.status);
            const itemsSubtotal = order.items.reduce((sum, p) => sum + p.price, 0);
            const shippingFee = order.checkout?.fee ?? 0;
            const total = itemsSubtotal + shippingFee;
            const canRecordPayment = isPaymentMethod(order.checkout?.payment) &&
              !order.paid &&
              currentStatus !== "Cancelled" &&
              (order.checkout?.payment !== "Cash on Delivery" || currentStatus === "To Receive" || currentStatus === "Completed");
            return (
              <article className="order-row" key={order.id}>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{order.id}</strong>
                    <span className={`status-pill ${orderStatusPillClass(currentStatus)}`}>{currentStatus}</span>
                  </div>
                  <small>
                    {new Date(order.date).toLocaleDateString("en-PH")} · {order.checkout?.contact.name || order.email} ·{" "}
                    {order.checkout?.contact.mobile || "No phone"}
                  </small>
                  {order.checkout?.address && (
                    <small>
                      {order.checkout.address.street}, {order.checkout.address.barangay}, {order.checkout.address.city}
                    </small>
                  )}
                  {summarizeItems(order.items).map(({ product, qty }) => (
                    <span key={product.id}>
                      {qty}× {product.name} · {money(product.price * qty)}
                    </span>
                  ))}
                  <small>Items subtotal: {money(itemsSubtotal)} · Shipping fee: {shippingFee ? money(shippingFee) : "Free"}</small>
                </div>
                <strong>{money(total)}</strong>
                <div className="grid min-w-[200px] gap-2">
                  <label className="text-xs font-semibold text-slate-600">
                    Order status
                    <div className="relative mt-1">
                      <select
                        aria-label={`Order status for ${order.id}`}
                        disabled={updatingId === order.id || currentStatus === "Cancelled"}
                        className="block min-h-10 w-full appearance-none rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-sm font-semibold text-slate-900 disabled:bg-slate-100"
                        value={currentStatus}
                        onChange={async e => {
                          const next = e.target.value as OrderStatus;
                          if (next === "Cancelled" && !window.confirm(`Cancel order ${order.id} and restore item stock?`)) return;
                          setUpdatingId(order.id);
                          setNotice(null);
                          try {
                            await adminUpdateOrderStatus(order.id, next);
                            await loadOrdersPage(page, statusFilter);
                            setNotice({ tone: "success", text: `Updated ${order.id} to ${next}.` });
                          } catch (err) {
                            setNotice({ tone: "error", text: formatDbError(err, "Could not update order status.") });
                          } finally {
                            setUpdatingId(null);
                          }
                        }}
                      >
                        {ORDER_STATUSES.map(st => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500">
                        <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
                      </svg>
                    </div>
                  </label>
                  <span className="status-pill">{paymentStatus(order)}</span>
                  {order.checkout && (
                    <>
                      <small>{paymentLabel(order.checkout.payment)}</small>
                      {canRecordPayment && (
                        <Button
                          variant="outline"
                          onClick={async () => {
                            try {
                              await markPaid(order.id);
                              await loadOrdersPage(page, statusFilter);
                              setNotice({ tone: "success", text: `Payment recorded for ${order.id}.` });
                            } catch (err) {
                              setNotice({ tone: "error", text: formatDbError(err, "Could not save payment status. Try again.") });
                            }
                          }}
                        >
                          Record payment
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
          {totalPages > 1 && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-sm">
              <span className="text-slate-600">
                Page {page} of {totalPages} ({totalFiltered} orders)
              </span>
              <div className="flex gap-2">
                <Button variant="outline" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Previous</Button>
                <Button variant="outline" disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>Next</Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="py-4 text-sm text-slate-500">No data</p>
      )}
    </section>
  );
}

function AdminModule({
  name,
  periodOrders,
  periodServiceRequests,
  range,
}: {
  name: string;
  periodOrders: Order[];
  periodServiceRequests: ServiceRequestRecord[];
  range: ManilaDateRange;
}) {
  const { products: PRODUCTS, markPaid, adminUpdateOrderStatus, upsertProduct, deleteProduct, updateServiceRequestStatus, deleteServiceRequest } = useContext(Catalog);
  const [inventoryFilter, setInventoryFilter] = useState("all");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ id: "", name: "", category: CATEGORIES[0], price: "", stock: "", warranty: "12", description: "", image: "/products/image-unavailable.svg", eligible: false });
  const productModule = ["Products", "Inventory"].includes(name);

  const openCreate = () => {
    setForm({ id: "", name: "", category: CATEGORIES[0], price: "999", stock: "10", warranty: "12", description: "", image: "/products/image-unavailable.svg", eligible: false });
    setEditing(null);
    setCreating(true);
    setNotice(null);
  };
  const openEdit = (p: Product) => {
    setForm({ id: p.id, name: p.name, category: p.category, price: String(p.price), stock: String(p.stock), warranty: String(p.warranty ?? 12), description: p.description, image: p.image || "/products/image-unavailable.svg", eligible: p.eligible });
    setCreating(false);
    setEditing(p);
    setNotice(null);
  };
  const saveProduct = async (e: FormEvent) => {
    e.preventDefault();
    const price = Number(form.price);
    const stock = Number(form.stock);
    const warranty = Number(form.warranty);
    if (!form.name.trim() || !Number.isInteger(price) || price < 0 || !Number.isInteger(stock) || stock < 0) {
      setNotice({ tone: "error", text: "Enter a valid product name, whole-number price, and non-negative stock." });
      return;
    }
    const id = editing ? editing.id : (form.id.trim() || form.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
    if (!id) {
      setNotice({ tone: "error", text: "Enter a valid product ID." });
      return;
    }
    setSaving(true);
    try {
      await upsertProduct({
        ...(editing ?? { specs: [], accent: "blue", image: "/products/image-unavailable.svg" }),
        id,
        name: form.name.trim(),
        category: form.category,
        price,
        stock,
        warranty: Number.isInteger(warranty) && warranty >= 0 ? warranty : 12,
        description: form.description.trim(),
        image: form.image.trim() || "/products/image-unavailable.svg",
        eligible: form.eligible,
      });
      setNotice({ tone: "success", text: editing ? `Updated ${form.name.trim()}.` : `Created ${form.name.trim()}.` });
      setEditing(null);
      setCreating(false);
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not save product." });
    } finally {
      setSaving(false);
    }
  };
  const handleDeleteProduct = async (p: Product) => {
    if (!window.confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
    try {
      await deleteProduct(p.id);
      setNotice({ tone: "success", text: `Deleted ${p.name}.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not delete product (it may be referenced by existing orders)." });
    }
  };

  if (name === "Orders") return <AdminOrdersPanel orders={periodOrders} range={range} markPaid={markPaid} adminUpdateOrderStatus={adminUpdateOrderStatus} />;
  if (name === "Installations") return <InstallationRequests orders={periodOrders} periodLabel={range.label}/>;
  if (name === "Warranty & Service") return <section className="panel account-panel"><h2>Service requests ({range.label})</h2>{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}{periodServiceRequests.length ? periodServiceRequests.map(req => <article className="order-row" key={req.id}><div><span>{req.order_id ?? "General inquiry"}</span><strong>{req.subject}</strong><small>{req.details}</small><small>{new Date(req.created_at).toLocaleDateString("en-PH")}</small></div><div className="flex flex-wrap items-center gap-2"><select aria-label={`Status for ${req.subject}`} className="min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm" value={req.status} onChange={async e => { try { await updateServiceRequestStatus(req.id, e.target.value as ServiceRequestRecord["status"]); setNotice({tone:"success",text:"Service request updated."}); } catch { setNotice({tone:"error",text:"Could not update status."}); } }}><option value="Open">Open</option><option value="In Progress">In Progress</option><option value="Resolved">Resolved</option></select><button type="button" onClick={async () => { if (!window.confirm(`Delete service request "${req.subject}"?`)) return; try { await deleteServiceRequest(req.id); setNotice({tone:"success",text:"Service request deleted."}); } catch { setNotice({tone:"error",text:"Could not delete service request."}); } }} className="min-h-10 rounded-lg px-3 text-sm font-semibold text-rose-600 hover:bg-rose-50">Delete</button></div></article>) : <p className="text-sm text-slate-500">No data</p>}</section>;
  if (name === "Suppliers") return <SuppliersPanel />;
  if (name === "Customers") return <CustomersPanel orders={periodOrders} range={range} />;
  if (name === "Reports & BI") return <ReportsPanel products={PRODUCTS} orders={periodOrders} serviceRequests={periodServiceRequests} range={range} />;
  if (name === "Staff Management") return <StaffPanel />;
  return <><div className="section-title"><div><h2>{name}</h2><p>Manage PinoyTech Solutions {name.toLowerCase()} in one place.</p></div>{productModule && <Button onClick={openCreate}>New {name.replace(/s$/, "")}</Button>}</div>
    {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
    {(creating || editing) && <section className="panel mb-5"><h3>{editing ? `Edit ${editing.name}` : "New Product"}</h3><form onSubmit={saveProduct} className="mt-4 grid gap-3">
      <div className="form-grid">
        {!editing && <Field label="Product ID (slug)" value={form.id} onChange={e=>setForm({...form,id:e.target.value})} placeholder="e.g. smart-door-lock"/>}
        <Field label="Product name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/>
        <label className="field"><span>Category</span><select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
        <Field label="Price (₱)" type="number" min={0} value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/>
        <Field label="Stock" type="number" min={0} value={form.stock} onChange={e=>setForm({...form,stock:e.target.value})}/>
        <Field label="Warranty (months)" type="number" min={0} value={form.warranty} onChange={e=>setForm({...form,warranty:e.target.value})}/>
      </div>
      <Field label="Description" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/>
      <Field label="Image path or URL (upload files to public/products/)" value={form.image} onChange={e=>setForm({...form,image:e.target.value})} placeholder="/products/your-image.png"/>
      <label className="checkbox"><input type="checkbox" checked={form.eligible} onChange={e=>setForm({...form,eligible:e.target.checked})}/> Eligible for professional installation</label>
      <div className="flex gap-2"><Button disabled={saving}>{saving ? "Saving…" : "Save Product"}</Button><Button type="button" variant="outline" onClick={()=>{setCreating(false);setEditing(null);}}>Cancel</Button></div>
    </form></section>}
    {productModule ? <section className="panel admin-product-panel">{name === "Inventory" && <label className="block p-4 text-sm">Stock status <select className="min-h-11 rounded-lg border border-slate-400 px-2" value={inventoryFilter} onChange={e=>setInventoryFilter(e.target.value)}><option value="all">All products</option><option value="attention">Low or out of stock</option></select></label>}<div className="admin-table-head"><span>Product</span><span>Category</span><span>{name === "Inventory" ? "Stock" : "Price"}</span><span>Status / Actions</span></div>{PRODUCTS.filter(p=>name !== "Inventory" || inventoryFilter === "all" || lowStock(p) || !p.stock).map(product => <div className="admin-product-row" key={product.id}><div><ProductThumb product={product}/><span><strong>{product.name}</strong><small>{sku(product)} · {product.warranty ?? 12}-month warranty</small></span></div><span>{product.category}</span><strong>{name === "Inventory" ? `${product.stock} units` : money(product.price)}</strong><div className="flex flex-wrap items-center gap-2"><Stock product={product}/><button type="button" onClick={()=>openEdit(product)} className="text-xs font-bold text-blue-700 hover:underline">Edit</button><button type="button" onClick={()=>handleDeleteProduct(product)} className="text-xs font-bold text-rose-600 hover:underline">Delete</button></div></div>)}</section> : <section className="panel empty-module"><div className="empty-icon"><Icon name="box" size={30}/></div><h3>{name} workspace</h3><p>This prototype module is ready for operational records, filters, and workflows.</p><Button variant="outline">View sample workflow</Button></section>}</>;
}

function Settings({ saved, setSaved }: { saved: boolean; setSaved: (v: boolean) => void }) {
  const [form, setForm] = useState<StoreSettingsRecord>({
    store_name: "PinoyTech Solutions",
    support_email: "support@pinoytech.ph",
    contact_number: "+63 2 8123 4567",
    business_hours: "Mon–Sat, 9:00 AM–6:00 PM",
    store_address: "Makati City, Metro Manila",
    notify_new_order: true,
    notify_low_stock: true,
    notify_service_request: true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    fetchStoreSettingsFromDb().then(row => { if (row) setForm(row); }).catch(() => {});
  }, []);
  const save = async () => {
    setError(""); setSaved(false);
    if (!isSupabaseConfigured) { setSaved(true); scrollTo(0,0); return; }
    setSaving(true);
    try {
      await saveStoreSettingsInDb(form);
      setSaved(true);
      scrollTo(0, 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  };
  return <><div className="section-title"><div><h2>Store settings</h2><p>Manage public store information and notifications.</p></div></div>{saved && <Alert>PinoyTech store settings have been saved.</Alert>}{error && <Alert tone="error">{error}</Alert>}<section className="panel settings-panel"><h3>Store information</h3><div className="form-grid"><Field label="Store name" value={form.store_name} onChange={e=>setForm({...form,store_name:e.target.value})}/><Field label="Support email" value={form.support_email} onChange={e=>setForm({...form,support_email:e.target.value})}/><Field label="Contact number" value={form.contact_number} onChange={e=>setForm({...form,contact_number:e.target.value})}/><Field label="Business hours" value={form.business_hours} onChange={e=>setForm({...form,business_hours:e.target.value})}/></div><Field label="Store address" value={form.store_address} onChange={e=>setForm({...form,store_address:e.target.value})}/><hr/><h3>Notification preferences</h3><label className="setting-toggle"><span><strong>New order alerts</strong><small>Notify the operations team for every new order.</small></span><input type="checkbox" checked={form.notify_new_order} onChange={e=>setForm({...form,notify_new_order:e.target.checked})}/></label><label className="setting-toggle"><span><strong>Low-stock alerts</strong><small>Send an alert when inventory reaches its threshold.</small></span><input type="checkbox" checked={form.notify_low_stock} onChange={e=>setForm({...form,notify_low_stock:e.target.checked})}/></label><label className="setting-toggle"><span><strong>Service request updates</strong><small>Notify admins when a customer submits a request.</small></span><input type="checkbox" checked={form.notify_service_request} onChange={e=>setForm({...form,notify_service_request:e.target.checked})}/></label><Button disabled={saving} onClick={save}>{saving ? "Saving…" : "Save Changes"}</Button></section></>;
}

function StoreHeader({ go, cartCount, authed, profile, signOut }: { go: (p: string) => void; cartCount: number; authed: boolean; profile: Profile; signOut: () => void }) {
  const [open, setOpen] = useState(false);
  return <><header className="store-header"><Logo/><nav><button onClick={() => go("/storefront")}>Home</button>{CATEGORIES.map(c => <button key={c} onClick={() => go(`/storefront?category=${encodeURIComponent(c)}`)}>{c}</button>)}</nav><div className="store-actions"><button aria-label="Search" onClick={() => go("/storefront?search=true")}><Icon name="search"/></button><button className="cart-button" onClick={() => go("/cart")}><Icon name="cart"/>{cartCount > 0 && <span>{cartCount}</span>}</button>{authed ? <div className="user-menu"><button onClick={() => setOpen(!open)}><span className="avatar small">{profile.name.split(" ").map(x => x[0]).slice(0,2).join("") || "PT"}</span><span>My Account</span></button>{open && <div className="dropdown"><button onClick={() => go("/account")}>My Account</button><button onClick={() => go("/orders")}>My Orders</button><button onClick={() => go("/account?tab=installations")}>Installation Appointments</button><button onClick={() => go("/account?tab=warranty")}>Warranty Records</button><button onClick={() => go("/account?tab=service")}>Service Requests</button><button onClick={signOut}>Sign Out</button></div>}</div> : <Button variant="dark" onClick={() => go("/customer/login")}>Sign In</Button>}</div></header><div className="mobile-store-nav">{["Home","Cameras","Plugs","Lighting","Sensors","Bundles"].map((x,i) => <button key={x} onClick={() => i === 0 ? go("/storefront") : go(`/storefront?category=${encodeURIComponent(CATEGORIES[i - 1])}`)}>{x}</button>)}</div></>;
}

function Stock({ stock, product }: { stock?: number; product?: Product }) {
  const count = product?.stock ?? stock ?? 0;
  const low = product ? lowStock(product) : count > 0 && count <= 5;
  return <span className={`stock ${count === 0 ? "out" : low ? "low" : ""}`}><i/>{count === 0 ? "Out of Stock" : low ? `Low Stock — ${count} left` : "In Stock"}</span>;
}

const imageDetails: Record<string, string> = {
  "pro-ptz-dome-camera": "white dome housing and black pan-tilt-zoom lens",
  "dual-lens-wifi-ptz-camera": "two lenses, floodlights and twin antennas",
  "wifi-smart-plug": "round white single-outlet plug with side power button",
  "smart-rgb-led-bulb": "multicolor frosted globe and metal screw base",
  "home-security-starter-bundle": "indoor camera, door contacts, motion sensor and hub",
  "complete-smart-home-bundle": "two security cameras, wall switches, hub, sensors and fabric smart speaker",
  "indoor-mini": "compact white indoor camera with round black lens and stand",
  "video-doorbell": "black doorbell with camera lens and illuminated ring button",
  "outdoor-spotlight": "white outdoor camera between two rectangular lights",
  "energy-plug": "white cube plug with single outlet and green indicator",
  "outdoor-plug": "black weather-resistant plug with a short cord and covered socket",
  "smart-power-strip": "white strip with three outlets and USB ports",
  "tunable-bulb": "frosted white globe with E27 screw base",
  "rgb-light-strip": "coiled multicolor LED strip and wired controller",
  "smart-dimmer": "white wall plate with rocker and dimming slider",
  "contact-sensor": "two-piece white magnetic contact sensor",
  "motion-sensor": "white motion detector with curved translucent lens",
  "smart-hub": "low-profile white hub with Ethernet port",
  "entry-watch-kit": "video doorbell, magnetic contact sensor and hub",
  "desk-efficiency-kit": "three-outlet strip, energy-monitoring plug and white bulb",
  "ambient-room-kit": "tunable white bulb and coiled RGB strip",
  "pet-check-kit": "mini indoor camera and energy-monitoring plug",
};

function ProductImage({ product }: { product: Product }) {
  const { products } = useContext(Catalog);
  const catalogMatch = products.find(item => item.id === product.id);
  const source = catalogMatch?.image ?? SEED.find(item => item.id === product.id)?.image ?? product.image;
  const [failedSource, setFailedSource] = useState<string>();
  const unavailable = source === failedSource;
  return <img
    className="object-contain"
    src={unavailable ? "/products/image-unavailable.svg" : source}
    alt={unavailable ? `Image unavailable for ${product.name}` : `${product.name}: ${imageDetails[product.id] ?? product.category}`}
    onError={() => { if (!unavailable) setFailedSource(source); }}
  />;
}

function ProductVisual({ product, large = false }: { product: Product; large?: boolean }) {
  return <div className={`product-visual ${large ? "large" : ""}`}><ProductImage product={product}/></div>;
}

function ProductThumb({ product }: { product: Product }) {
  return <span className="product-thumb"><ProductImage product={product}/></span>;
}

type Purchase = (id:string, mode:"cart" | "checkout", quantity?:number, installation?:boolean, option?:string)=>string | undefined;

const OPTION_CHOICES = ["Device only", "With professional installation"] as const;

function PurchaseActions({ product, add, configurable = false }: { product:Product; add:Purchase; configurable?:boolean }) {
  const hasOptions = product.eligible;
  const [qty,setQty] = useState("1");
  const [selectedOption,setSelectedOption] = useState("");
  const [pickerMode,setPickerMode] = useState<"cart" | "checkout" | null>(null);
  const [error,setError] = useState("");
  const [added,setAdded] = useState(false);

  const runAdd = (mode:"cart" | "checkout", quantity:number, option:string) => {
    const installation = option === "With professional installation";
    const err = add(product.id, mode, quantity, installation, hasOptions ? option : undefined);
    if (err) { setError(err); setAdded(false); return false; }
    setError("");
    if (mode === "cart") setAdded(true);
    return true;
  };

  const handleClick = (mode:"cart" | "checkout") => {
    setAdded(false);
    if (!configurable && hasOptions) {
      setSelectedOption("");
      setError("");
      setPickerMode(mode);
      return;
    }
    if (hasOptions && !selectedOption) {
      setError("Please select an option before continuing.");
      return;
    }
    runAdd(mode, Number(qty), selectedOption);
  };

  const confirmModal = () => {
    if (!pickerMode) return;
    if (!selectedOption) {
      setError("Please select an option before continuing.");
      return;
    }
    if (runAdd(pickerMode, Number(qty), selectedOption)) setPickerMode(null);
  };

  const stepQty = (delta:number) => {
    const next = Math.max(1, Math.min(product.stock || 1, (Number(qty) || 1) + delta));
    setQty(String(next));
    setError("");
  };

  return <div className="grid min-w-0 gap-2">
    {configurable ? <div className="grid gap-3 text-sm text-slate-800">
      {hasOptions && <fieldset className="grid gap-1.5">
        <legend className="font-semibold text-slate-800">Option</legend>
        <div className="flex flex-wrap gap-2">
          {OPTION_CHOICES.map(opt => (
            <button
              key={opt}
              type="button"
              disabled={!product.stock}
              onClick={()=>{setSelectedOption(opt);setError("");setAdded(false);}}
              className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold transition ${selectedOption===opt ? "border-blue-700 bg-blue-50 text-blue-900" : "border-slate-300 bg-white text-slate-800 hover:border-slate-400"}`}
            >{opt}</button>
          ))}
        </div>
      </fieldset>}
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold">Quantity</span>
        <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-400 bg-white">
          <button type="button" aria-label="Decrease quantity" disabled={!product.stock || Number(qty) <= 1} onClick={()=>stepQty(-1)} className="grid min-h-11 w-10 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">−</button>
          <input type="number" min={1} max={product.stock || 1} step={1} inputMode="numeric" aria-label="Quantity" value={qty} disabled={!product.stock} onChange={event=>{setQty(event.target.value);setError("");}} onBlur={()=>{const n=Math.max(1,Math.min(product.stock||1,Math.floor(Number(qty)||1)));setQty(String(n));}} className="min-h-11 w-14 border-x border-slate-300 text-center font-semibold focus-visible:outline-2 focus-visible:outline-blue-700"/>
          <button type="button" aria-label="Increase quantity" disabled={!product.stock || Number(qty) >= product.stock} onClick={()=>stepQty(1)} className="grid min-h-11 w-10 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">+</button>
        </div>
      </div>
    </div> : product.stock > 0 && (
      <div className="flex items-center justify-between gap-2 text-sm text-slate-800">
        <span className="font-semibold text-slate-600">Qty</span>
        <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-300 bg-white">
          <button type="button" aria-label={`Decrease quantity of ${product.name}`} disabled={Number(qty) <= 1} onClick={()=>stepQty(-1)} className="grid min-h-10 w-9 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">−</button>
          <input type="number" min={1} max={product.stock} step={1} inputMode="numeric" aria-label={`Quantity for ${product.name}`} value={qty} onChange={event=>{setQty(event.target.value);setError("");}} onBlur={()=>{const n=Math.max(1,Math.min(product.stock,Math.floor(Number(qty)||1)));setQty(String(n));}} className="min-h-10 w-12 border-x border-slate-200 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-blue-700"/>
          <button type="button" aria-label={`Increase quantity of ${product.name}`} disabled={Number(qty) >= product.stock} onClick={()=>stepQty(1)} className="grid min-h-10 w-9 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">+</button>
        </div>
      </div>
    )}
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
      <Button variant="outline" className="min-w-0" disabled={!product.stock} onClick={()=>handleClick("cart")}>Add to Cart</Button>
      <Button className="min-w-0" disabled={!product.stock} onClick={()=>handleClick("checkout")}>Buy Now</Button>
    </div>
    {added && <p className="text-sm font-semibold text-emerald-700" role="status">Added to cart</p>}
    {!product.stock && <p className="text-sm text-slate-700">This product is currently out of stock.</p>}
    {error && !pickerMode && <p className="text-sm text-red-800" role="alert">{error}</p>}
    {pickerMode && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby={`opt-title-${product.id}`}>
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
          <ProductThumb product={product}/>
          <div className="min-w-0 flex-1">
            <h3 id={`opt-title-${product.id}`} className="text-base font-bold text-slate-950">{product.name}</h3>
            <p className="mt-1 text-lg font-bold text-blue-700">{money(product.price)}</p>
            <p className="text-xs text-slate-600">Stock: {product.stock}</p>
          </div>
          <button type="button" aria-label="Close" onClick={()=>{setPickerMode(null);setError("");}} className="min-h-9 min-w-9 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100">✕</button>
        </div>
        <div className="mt-4 grid gap-4 text-sm">
          <fieldset className="grid gap-2">
            <legend className="font-semibold text-slate-800">Select option</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {OPTION_CHOICES.map(opt => (
                <button key={opt} type="button" onClick={()=>{setSelectedOption(opt);setError("");}} className={`min-h-11 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition ${selectedOption===opt ? "border-blue-700 bg-blue-50 text-blue-900" : "border-slate-300 bg-white text-slate-800 hover:border-slate-400"}`}>{opt}</button>
              ))}
            </div>
          </fieldset>
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-800">Quantity</span>
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-400 bg-white">
              <button type="button" aria-label="Decrease quantity" disabled={Number(qty) <= 1} onClick={()=>stepQty(-1)} className="grid min-h-11 w-10 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">−</button>
              <input type="number" min={1} max={product.stock || 1} step={1} inputMode="numeric" aria-label="Quantity" value={qty} onChange={event=>{setQty(event.target.value);setError("");}} className="min-h-11 w-14 border-x border-slate-300 text-center font-semibold"/>
              <button type="button" aria-label="Increase quantity" disabled={Number(qty) >= product.stock} onClick={()=>stepQty(1)} className="grid min-h-11 w-10 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">+</button>
            </div>
          </div>
          {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
          <Button className="full" onClick={confirmModal}>{pickerMode === "checkout" ? "Continue to Checkout" : "Add to Cart"}</Button>
        </div>
      </div>
    </div>}
  </div>;
}

function ProductCard({ product, go, add }: { product: Product; go: (p: string) => void; add: Purchase }) {
  return <article className="product-card"><button className="product-image-button" onClick={() => go(`/storefront/product/${product.id}`)}><ProductVisual product={product}/></button><div className="product-info"><span className="product-category">{product.category}</span><h3><button onClick={() => go(`/storefront/product/${product.id}`)}>{product.name}</button></h3><p className="product-description">{product.description}</p><Stock product={product}/><div className="mt-4 grid gap-2"><strong className="text-xl text-slate-950">{money(product.price)}</strong><PurchaseActions product={product} add={add}/></div></div></article>;
}

function Storefront({ route, go, cartCount, add, authed, profile, signOut }: { route: string; go: (p: string) => void; cartCount: number; add: Purchase; authed: boolean; profile: Profile; signOut: () => void }) {
  const { products: PRODUCTS, orders } = useContext(Catalog);
  const params = new URLSearchParams(route.split("?")[1] || "");
  const initialCat = params.get("category") || "All";
  const [category, setCategory] = useState(initialCat);
  const [search, setSearch] = useState("");
  useEffect(() => setCategory(initialCat), [initialCat]);
  const [sort, setSort] = useState("featured");
  const [stockFilter, setStockFilter] = useState("all");
  const searchMode = params.has("search");
  useEffect(() => {
    if (searchMode) document.getElementById("catalog-search")?.focus();
    else if (initialCat !== "All") document.getElementById("products")?.scrollIntoView();
    setSearch("");
  }, [route, searchMode, initialCat]);
  const filtered = PRODUCTS.filter(p => (category === "All" || p.category === category) &&
    search.trim().toLowerCase().split(/\s+/).every(term => [p.name, p.category, sku(p), p.description, ...p.specs].join(" ").toLowerCase().includes(term)) &&
    (stockFilter === "all" || (stockFilter === "available" ? p.stock > 0 : stockFilter === "low" ? lowStock(p) : p.stock === 0)))
    .sort((a,b) => sort === "price-asc" ? a.price-b.price : sort === "price-desc" ? b.price-a.price : sort === "name" ? a.name.localeCompare(b.name) : 0);
  return <main className="store-page"><StoreHeader go={go} cartCount={cartCount} authed={authed} profile={profile} signOut={signOut}/><section className="store-hero"><div><div className="eyebrow light">SMART LIVING, MADE SIMPLE</div><h1>Technology that feels<br/><em>right at home.</em></h1><p>Thoughtfully selected smart-home essentials, backed by local experts and professional installation.</p><div><Button variant="light" onClick={() => document.getElementById("products")?.scrollIntoView({behavior:"smooth"})}>Shop smart devices <Icon name="arrow"/></Button><Button variant="ghostlight" onClick={() => go("/storefront?category=Bundles")}>Explore bundles</Button></div></div><div className="hero-product"><ProductImage product={PRODUCTS[1]}/><span className="float-chip chip-one"><Icon name="shield"/> Secure</span><span className="float-chip chip-two"><Icon name="clock"/> Connected</span></div></section>
    <section className="trust-row"><span><Icon name="shield"/> 1-year warranty</span><span><Icon name="box"/> Nationwide delivery</span><span><Icon name="home"/> Expert installation</span><span><Icon name="user"/> Local support</span></section>
    <section className="category-section"><div className="section-title"><div><div className="eyebrow">SHOP BY CATEGORY</div><h2>Find the right device for every room</h2></div></div><div className="category-card-grid">{CATEGORIES.map(label => <button className="category-card" key={label} onClick={() => go(`/storefront?category=${encodeURIComponent(label)}`)}><ProductVisual product={PRODUCTS.find(p => p.category === label)!}/><span><strong>{label}</strong><small>Explore products <Icon name="arrow" size={15}/></small></span></button>)}</div></section>
    <section className="products-section" id="products"><div className="section-title"><div><div className="eyebrow">CURATED FOR YOUR SPACE</div><h2>Shop smart-home essentials</h2><p>Reliable devices that work beautifully together.</p></div><Button variant="outline" onClick={() => go("/compare")}>Compare products</Button></div><div className="shop-tools"><div className="category-tabs">{["All", ...CATEGORIES].map(c => <button key={c} className={category === c ? "active" : ""} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}</div><label className="search-field"><Icon name="search"/><input id="catalog-search" aria-label="Search products" placeholder="Search products or SKUs" value={search} onChange={e => setSearch(e.target.value)}/></label></div><div className="mb-5 flex flex-wrap items-center gap-3 text-sm"><label>Availability <select className="ml-1 min-h-11 rounded-lg border border-slate-400 px-2" value={stockFilter} onChange={e => setStockFilter(e.target.value)}><option value="all">All stock states</option><option value="available">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option></select></label><label>Sort by <select className="ml-1 min-h-11 rounded-lg border border-slate-400 px-2" value={sort} onChange={e => setSort(e.target.value)}><option value="featured">Featured</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="name">Name A–Z</option></select></label><p role="status">{filtered.length} products</p></div><div className="product-grid">{filtered.map(p => <ProductCard key={p.id} product={p} go={go} add={add}/>)}</div>{!filtered.length && <div className="empty-state">No products match your search.</div>}</section>
    <footer className="store-footer"><Logo light/><p>Smart-home technology, thoughtfully selected and professionally installed.</p><div><button onClick={() => go("/customer/login")}>Customer Sign In</button></div></footer>
  </main>;
}

function ProductDetail({ product, go, add, cartCount, authed, profile, signOut }: { product: Product; go: (p: string) => void; add: Purchase; cartCount: number; authed: boolean; profile: Profile; signOut: () => void }) {
  const { products: PRODUCTS, orders } = useContext(Catalog);
  return <main className="store-page"><StoreHeader go={go} cartCount={cartCount} authed={authed} profile={profile} signOut={signOut}/><div className="detail-breadcrumb"><button onClick={() => go("/storefront")}>Store</button><span>/</span><span>{product.category}</span><span>/</span><b>{product.name}</b></div><section className="product-detail"><div className="detail-gallery"><ProductVisual product={product} large/><ProductThumb product={product}/></div><div className="detail-copy"><span className="product-category">{product.category}</span><h1>{product.name}</h1><p>{product.description}</p><p>SKU: {sku(product)} · {product.warranty ?? 12}-month warranty</p><Stock product={product}/><strong className="detail-price">{money(product.price)}</strong><PurchaseActions key={product.id} product={product} add={add} configurable/><div className="detail-actions"><Button variant="outline" onClick={() => go(`/compare?product=${product.id}`)}>Compare</Button></div>{product.eligible && <div className="install-note"><Icon name="home"/><span><strong>Professional installation available</strong><small>Add an installation request during checkout.</small></span></div>}</div></section><section className="spec-section"><div><span className="eyebrow">{product.bundle ? "WHAT'S INCLUDED" : "PRODUCT DETAILS"}</span><h2>{product.bundle ? "Everything included in this bundle." : "Designed to work for everyday life."}</h2></div><div className="spec-list">{product.specs.map(s => <span key={s}><Icon name="check"/>{s}</span>)}</div></section><section className="products-section"><div className="section-title"><h2>Related products</h2></div><div className="product-grid">{PRODUCTS.filter(p => p.id !== product.id && (product.components?.includes(p.id) || p.category === product.category || p.components?.includes(product.id))).sort((a,b) => Number(product.components?.includes(b.id) ?? false) - Number(product.components?.includes(a.id) ?? false) || Number(b.stock > 0) - Number(a.stock > 0)).slice(0,4).map(p => <ProductCard key={p.id} product={p} go={go} add={add}/>)}</div></section></main>;
}

function Compare({ go, cartCount, authed, profile, signOut }: { go: (p: string) => void; cartCount: number; authed: boolean; profile: Profile; signOut: () => void }) {
  const { products: PRODUCTS, orders } = useContext(Catalog);
  const [selected, setSelected] = useState(() => {
    const id = new URLSearchParams(location.search).get("product");
    return [...new Set([...(id && PRODUCTS.some(p => p.id === id) ? [id] : []), ...PRODUCTS.slice(0,3).map(p => p.id)])].slice(0,3);
  });
  const items = selected.map(id => PRODUCTS.find(p => p.id === id)!);
  return <main className="store-page"><StoreHeader go={go} cartCount={cartCount} authed={authed} profile={profile} signOut={signOut}/><section className="standard-page"><button className="back-link" onClick={() => go("/storefront")}><Icon name="back"/> Back to store</button><div className="page-heading"><div className="eyebrow">SIDE BY SIDE</div><h1>Compare smart devices</h1><p>Find the right fit for your space and routine.</p></div><div className="mb-5 grid gap-3 sm:grid-cols-3">{selected.map((id,i) => <label key={i} className="min-w-0 text-sm">Product {i+1}<select className="block min-h-11 w-full rounded-lg border border-slate-400 px-2" value={id} onChange={e => setSelected(selected.map((old,j) => i === j ? e.target.value : old))}>{PRODUCTS.map(p => <option key={p.id} value={p.id} disabled={p.id !== id && selected.includes(p.id)}>{p.name}</option>)}</select></label>)}</div><div className="compare-table">{items.map(p => <article key={p.id}><ProductVisual product={p}/><h2>{p.name}</h2><strong>{money(p.price)}</strong><Stock product={p}/><p>{sku(p)} · {p.warranty ?? 12}-month warranty</p><div>{p.specs.map(s => <span key={s}><Icon name="check"/>{s}</span>)}</div><Button onClick={() => go(`/storefront/product/${p.id}`)}>View product</Button></article>)}</div></section></main>;
}

function CartPage({ notice, go, items, setItems, authed, profile, signOut, setPendingCheckout }: { notice: string; go: (p:string)=>void; items:CartItem[]; setItems:(v:CartItem[])=>void; authed:boolean; profile:Profile; signOut:()=>void; setPendingCheckout:(v:boolean)=>void }) {
  const { products: PRODUCTS } = useContext(Catalog);
  const [stockError, setStockError] = useState("");
  const rows = items.map(item => ({ item, product: PRODUCTS.find(p => p.id === item.id)! })).filter(row => Boolean(row.product));
  const cartCount = cartBadgeCount(items);
  const allChecked = rows.length > 0 && rows.every(row => row.item.checked);
  const checkedRows = rows.filter(row => row.item.checked);
  const checkedQty = checkedRows.reduce((sum, row) => sum + row.item.qty, 0);
  const checkedTotal = checkedRows.reduce((sum, row) => sum + row.product.price * row.item.qty, 0);

  const toggleAll = (checked: boolean) => {
    setStockError("");
    setItems(items.map(item => ({ ...item, checked })));
  };
  const toggleItem = (key: string) => {
    setStockError("");
    setItems(items.map(item => item.key === key ? { ...item, checked: !item.checked } : item));
  };
  const updateQty = (key: string, delta: number) => {
    const target = rows.find(row => row.item.key === key);
    if (!target) return;
    const nextQty = target.item.qty + delta;
    if (nextQty < 1) return;
    const nextItems = items.map(item => item.key === key ? { ...item, qty: nextQty } : item);
    if (delta > 0 && !availability(PRODUCTS, flattenCart(nextItems))) {
      setStockError(`Only ${target.product.stock} available for ${target.product.name}.`);
      return;
    }
    setStockError("");
    setItems(nextItems);
  };
  const removeItem = (key: string) => {
    setStockError("");
    setItems(items.filter(item => item.key !== key));
  };
  const checkout = () => {
    if (!checkedRows.length) return;
    if (!authed) setPendingCheckout(true);
    go("/checkout");
  };

  return <main className="store-page bg-slate-50 pb-28">
    <StoreHeader go={go} cartCount={cartCount} authed={authed} profile={profile} signOut={signOut}/>
    <section className="standard-page pb-8">
      <button className="back-link" onClick={() => go("/storefront")}><Icon name="back"/> Continue shopping</button>
      <div className="page-heading">
        <div className="eyebrow">YOUR SELECTION</div>
        <h1>Shopping cart</h1>
        <p>{cartCount} {cartCount === 1 ? "item" : "items"} in your cart.</p>
      </div>
      {notice && <Alert tone="info">{notice}</Alert>}
      {stockError && <Alert tone="error">{stockError}</Alert>}
      {rows.length ? (
        <div className="grid gap-4">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 shadow-xs">
            <label className="flex min-h-10 cursor-pointer items-center gap-3">
              <input type="checkbox" className="size-5 accent-blue-700" checked={allChecked} onChange={e => toggleAll(e.target.checked)}/>
              <span>Select all ({rows.length})</span>
            </label>
            <span className="hidden text-xs uppercase tracking-wider text-slate-500 md:inline">Price · Quantity · Subtotal</span>
          </div>
          <div className="grid gap-3">
            {rows.map(({ item, product }) => {
              const subtotal = product.price * item.qty;
              return (
                <article key={item.key} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs md:grid-cols-[auto_88px_minmax(0,1fr)_auto_auto_auto_auto] md:items-center md:gap-5">
                  <div className="flex items-start gap-3 md:contents">
                    <label className="flex min-h-10 min-w-10 cursor-pointer items-center justify-center md:justify-start">
                      <input type="checkbox" aria-label={`Select ${product.name}`} className="size-5 accent-blue-700" checked={item.checked} onChange={() => toggleItem(item.key)}/>
                    </label>
                    <button type="button" onClick={() => go(`/storefront/product/${product.id}`)} className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2 md:h-22 md:w-22">
                      <ProductImage product={product}/>
                    </button>
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">{product.category}</span>
                      <h3 className="mt-0.5 text-base font-bold text-slate-950">
                        <button type="button" onClick={() => go(`/storefront/product/${product.id}`)} className="text-left hover:text-blue-700">{product.name}</button>
                      </h3>
                      <p className="mt-1 text-xs font-medium text-slate-600">Option: {item.option ?? "Standard"}</p>
                      <div className="mt-1"><Stock product={product}/></div>
                      <p className="mt-2 text-sm font-bold text-slate-900 md:hidden">{money(product.price)}</p>
                    </div>
                  </div>

                  <div className="hidden text-right text-sm font-semibold text-slate-700 md:block">
                    {money(product.price)}
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 md:contents md:border-0 md:pt-0">
                    <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-300 bg-white">
                      <button type="button" aria-label={`Decrease quantity of ${product.name}`} disabled={item.qty <= 1} onClick={() => updateQty(item.key, -1)} className="grid min-h-10 w-10 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">−</button>
                      <span className="min-w-10 px-2 text-center text-sm font-bold text-slate-950">{item.qty}</span>
                      <button type="button" aria-label={`Increase quantity of ${product.name}`} disabled={item.qty >= product.stock} onClick={() => updateQty(item.key, 1)} className="grid min-h-10 w-10 place-items-center text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40">+</button>
                    </div>

                    <div className="text-right">
                      <span className="block text-[11px] text-slate-500 md:hidden">Subtotal</span>
                      <strong className="text-base font-bold text-blue-800">{money(subtotal)}</strong>
                    </div>

                    <button type="button" onClick={() => removeItem(item.key)} className="min-h-10 rounded-lg px-3 text-sm font-semibold text-rose-600 hover:bg-rose-50">
                      Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="empty-state large bg-white">
          <Icon name="cart" size={38}/>
          <h2>Your cart is empty</h2>
          <p>Explore our smart-home essentials and bundles.</p>
          <Button onClick={() => go("/storefront")}>Browse products</Button>
        </div>
      )}
    </section>

    {rows.length > 0 && (
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 shadow-[0_-8px_30px_rgba(19,33,63,0.08)] backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-800">
            <input type="checkbox" className="size-5 accent-blue-700" checked={allChecked} onChange={e => toggleAll(e.target.checked)}/>
            <span>Select all</span>
          </label>
          <div className="ml-auto flex items-center gap-4">
            <div className="text-right">
              <span className="block text-xs text-slate-600">Total ({checkedQty} {checkedQty === 1 ? "item" : "items"})</span>
              <strong className="text-lg font-extrabold text-blue-800 sm:text-xl">{money(checkedTotal)}</strong>
            </div>
            <Button disabled={!checkedRows.length} onClick={checkout}>Check Out</Button>
          </div>
        </div>
      </div>
    )}
  </main>;
}

const arrival = (date: string, method: keyof typeof DELIVERY) => DELIVERY[method].days.map(days => {
  const day = new Date(date); day.setDate(day.getDate() + days);
  return day.toLocaleDateString("en-PH", {month:"short", day:"numeric"});
}).join(" – ");

function CheckoutCard({ number, title, description, children }: {number: number; title: string; description: string; children: ReactNode}) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7" aria-labelledby={`checkout-${number}`}>
    <div className="mb-5 flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-sm font-bold text-blue-800">0{number}</span><div><h2 id={`checkout-${number}`} className="text-lg font-bold text-slate-950">{title}</h2><p className="mt-1 text-sm text-slate-600">{description}</p></div></div>{children}
  </section>;
}

function Checkout({ go, cart, installationRequested, authed, profile, signOut, placeOrder }: { go:(p:string)=>void; cart:string[]; installationRequested:boolean; authed:boolean; profile:Profile; signOut:()=>void; placeOrder:(details:CheckoutDetails)=>Promise<string | undefined> }) {
  const { products, orders } = useContext(Catalog);
  const items = products.filter(p=>cart.includes(p.id)).map(p=>({product:p, qty:cart.filter(id=>id===p.id).length}));
  const subtotal = items.reduce((sum,{product,qty})=>sum+product.price*qty,0);
  const ready = cart.length > 0 && Boolean(availability(products, cart));
  const eligible = items.some(({product})=>product.eligible);
  const [install,setInstall] = useState(installationRequested);
  const [method,setMethod] = useState<keyof typeof DELIVERY>("Standard");
  const [payment,setPayment] = useState<PaymentMethod>(PAYMENTS[0][0]);
  const [error,setError] = useState("");
  const [pending,setPending] = useState(false);
  const submitting = useRef(false);
  const [date, setDate] = useState("");
  const [city, setCity] = useState("");
  const [barangay, setBarangay] = useState("");
  const barangays = city ? NEGROS_OCCIDENTAL_BARANGAYS[city] ?? [] : [];
  const occupied = orders.map(order=>order.checkout?.installation);
  const now = new Date();
  const fee = DELIVERY[method].fee;
  const inputClass = "min-h-11 w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";
  const grid = "grid min-w-0 gap-4 sm:grid-cols-2";
  const field = (label:string, control:ReactNode) => <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-slate-800">{label}{control}</label>;
  const text = (label:string, name:string, props:React.InputHTMLAttributes<HTMLInputElement> = {}) => field(label,<input {...props} required name={name} className={inputClass}/>);
  const select = (label:string, name:string, options:string[], initial="") => field(label,<select required name={name} defaultValue={initial} className={inputClass}><option value="" disabled>Select {label.toLowerCase()}</option>{options.map(option=><option key={option}>{option}</option>)}</select>);
  const submit = async (event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if (!ready || submitting.current) return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input,select,textarea"));
    for (const control of controls) {
      control.setCustomValidity("");
      if (control.required && !control.value.trim()) control.setCustomValidity("Complete this field to continue.");
    }
    const invalid = controls.find(control=>!control.validity.valid);
    if (invalid) { invalid.setAttribute("aria-invalid","true"); setError(`${invalid.labels?.[0]?.textContent?.split("Select ")[0]?.trim() || "Checkout details"}: ${invalid.validationMessage}`); invalid.focus(); invalid.reportValidity(); return; }
    const form = new FormData(event.currentTarget);
    const value = (name:string)=>String(form.get(name) ?? "").trim();
    const details: CheckoutDetails = {payment, delivery:method, fee, contact:{name:value("name"),email:value("email"),mobile:value("mobile"),type:value("customerType")}, address:{street:value("street"),barangay:value("barangay"),city:value("city"),province:value("province"),zip:value("zip")}, installation:eligible && install ? {date:value("date"),slot:value("slot"),property:value("property"),notes:value("notes")} : undefined};
    const issue = validateCheckout(details,eligible,occupied,new Date());
    if(issue) { setError(issue); return; }
    submitting.current = true; setPending(true); setError("");
    try { const failure = await placeOrder(details); if (failure) setError(failure); }
    catch { setError("Could not save this order. Please try again."); }
    finally { submitting.current = false; setPending(false); }
  };
  if (!authed) return <main className="store-page"><StoreHeader go={go} cartCount={cart.length} authed={false} profile={profile} signOut={signOut}/><section className="auth-gate"><div className="empty-icon"><Icon name="user" size={30}/></div><h1>Sign in to complete checkout</h1><p>Sign in or create a customer account to place and track your order.</p><div><Button onClick={() => go("/customer/login?checkout=1")}>Sign In</Button><Button variant="outline" onClick={() => go("/customer/register?checkout=1")}>Create Account</Button></div><button className="text-link" onClick={() => go("/storefront")}>Continue Browsing</button></section></main>;
  return <main className="store-page"><StoreHeader go={go} cartCount={cart.length} authed profile={profile} signOut={signOut}/>
    <div className="bg-slate-50"><div className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2"><button className="back-link min-h-11" onClick={()=>go("/cart")}><Icon name="back" size={17}/> Back to cart</button><span className="flex items-center gap-2 text-sm font-semibold text-blue-800"><Icon name="shield" size={18}/> Prototype checkout</span></div>
      <header className="mb-8"><div className="eyebrow">PINOYTECH MARKETPLACE</div><h1 className="my-2 text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl">Checkout</h1><p className="text-sm text-slate-600 sm:text-base">Review your items and tell us where to deliver them.</p></header>
      <form noValidate onSubmit={submit} onInput={event=>{const target=event.target; if(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement){target.setCustomValidity("");target.removeAttribute("aria-invalid");} setError("");}} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-5">
          <CheckoutCard number={1} title="Customer Information" description="Who should we contact about this order?"><div className={grid}>
            {text("Full name","name",{defaultValue:profile.name,autoComplete:"name"})}{text("Email address","email",{type:"email",defaultValue:profile.email,autoComplete:"email"})}
            {text("Mobile number","mobile",{type:"tel",defaultValue:profile.mobile,autoComplete:"tel",placeholder:"09XX XXX XXXX",pattern:"[+0-9][0-9 ]{8,17}",title:"Enter a valid contact number"})}{select("Customer type","customerType",["Individual","Business"],"Individual")}
          </div></CheckoutCard>
          <CheckoutCard number={2} title="Delivery Address" description="Enter the complete address for your delivery."><div className={grid}>
            <div className="sm:col-span-2">{text("Street address","street",{defaultValue:profile.address,autoComplete:"address-line1",placeholder:"House or unit number, building, and street"})}</div>
            {field("Barangay",<select required name="barangay" autoComplete="address-level3" disabled={!city} value={barangay} onChange={event=>setBarangay(event.target.value)} className={`${inputClass} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}><option value="" disabled>{city ? "Select barangay" : "Select city first"}</option>{barangays.map(option=><option key={option} value={option}>{option}</option>)}</select>)}
            {field("City or municipality",<select required name="city" autoComplete="address-level2" value={city} onChange={event=>{setCity(event.target.value);setBarangay("");}} className={inputClass}><option value="" disabled>Select city or municipality</option>{NEGROS_OCCIDENTAL_CITIES.map(option=><option key={option} value={option}>{option}</option>)}</select>)}
            {text("Province","province",{autoComplete:"address-level1",value:NEGROS_OCCIDENTAL_PROVINCE,readOnly:true})}
            {text("ZIP code","zip",{inputMode:"numeric",autoComplete:"postal-code",pattern:"[0-9]{4}",title:"Enter a four-digit ZIP code"})}
            <div className="sm:col-span-2">{field("Delivery method",<select className={inputClass} value={method} onChange={event=>setMethod(event.target.value as keyof typeof DELIVERY)}><option value="Standard">Standard · Free · 4–6 days</option><option value="Express">Express · {money(DELIVERY.Express.fee)} · 2–3 days</option></select>)}</div>
          </div>{eligible && <label className="mt-5 flex min-h-11 items-center gap-3 rounded-xl bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-950"><input type="checkbox" className="size-5 shrink-0 accent-blue-700" checked={install} onChange={event=>setInstall(event.target.checked)}/> Include professional installation</label>}</CheckoutCard>
          {eligible && install && <CheckoutCard number={3} title="Installation Schedule" description="Choose a preferred appointment. The installer will confirm availability and pricing."><div className={grid}>
            {text("Preferred date","date",{type:"date",min:firstInstallationDate(now,method),value:date,onChange:event=>setDate(event.target.value)})}{field("Time slot",<select key={date} required name="slot" defaultValue="" className={inputClass}><option value="" disabled>Select time slot</option>{SLOTS.map(slot=>{const taken=occupied.some(other=>other?.date===date && other?.slot===slot);return <option key={slot} value={slot} disabled={taken}>{slot}{taken ? " (unavailable)" : ""}</option>;})}</select>)}{select("Property type","property",PROPERTIES,profile.property)}
            <div className="sm:col-span-2">{field("Installer notes (optional)",<textarea name="notes" rows={3} className={inputClass} placeholder="Access instructions or preferred device locations"/>)}</div>
          </div></CheckoutCard>}
          <CheckoutCard number={eligible && install ? 4 : 3} title="Payment Method" description="Choose one payment method. No payment will be collected in this prototype."><fieldset className={grid}><legend className="sr-only">Payment method</legend>{PAYMENTS.map(([name,detail])=><label key={name} className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-sm ${payment===name ? "border-blue-700 bg-blue-50" : "border-slate-300 bg-white"}`}><input type="radio" name="payment" className="size-5 shrink-0 accent-blue-700" checked={payment===name} onChange={()=>setPayment(name)}/><span><strong className="block text-slate-950">{name}</strong><span className="text-slate-600">{detail}</span></span></label>)}</fieldset></CheckoutCard>
        </div>
        <aside className="min-w-0 lg:sticky lg:top-6"><CheckoutCard number={eligible && install ? 5 : 4} title="Order Summary" description={`${cart.length} ${cart.length===1 ? "item" : "items"} in your order`}>
          <ul className="max-h-72 divide-y divide-slate-200 overflow-auto">{items.map(({product,qty})=><li key={product.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 py-3 text-sm sm:gap-3"><ProductThumb product={product}/><div><strong className="block text-slate-950">{product.name}</strong><span className="text-slate-600">Qty {qty} × {money(product.price)}</span></div><strong className="whitespace-nowrap">{money(product.price*qty)}</strong></li>)}</ul>
          <dl className="mt-4 grid gap-3 border-t border-slate-200 pt-4 text-sm"><div className="flex justify-between gap-3"><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div className="flex justify-between gap-3"><dt>Payment</dt><dd>{paymentLabel(payment)}</dd></div><div className="flex justify-between gap-3"><dt>Delivery fee</dt><dd>{fee ? money(fee) : "Free"}</dd></div>{eligible && install && <div className="flex justify-between gap-3"><dt>Installation</dt><dd>Quoted separately</dd></div>}<div className="flex justify-between gap-3 rounded-lg bg-blue-50 p-3 text-blue-950"><dt>Estimated arrival</dt><dd className="font-semibold">{arrival(now.toISOString(),method)}</dd></div><div className="flex items-baseline justify-between gap-3 border-t border-slate-200 pt-3"><dt className="font-bold">Total amount</dt><dd className="text-2xl font-bold text-blue-900">{money(subtotal+fee)}</dd></div></dl>
          {!ready && <p className="mt-3 text-sm text-red-800">Your cart is empty or contains unavailable items. <button type="button" className="min-h-11 underline" onClick={()=>go("/cart")}>Review cart</button></p>}
          {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900">{error}</p>}
          <button type="submit" disabled={!ready || pending} className="btn btn-primary full mt-5 min-h-12 rounded-xl bg-blue-700 px-4 font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:cursor-not-allowed disabled:bg-slate-600">Place Order <Icon name="arrow" size={18}/></button>
          <p className="mt-3 text-center text-sm text-slate-600">No payment is collected in this prototype.</p>
        </CheckoutCard></aside>
      </form>
    </div></div></main>;
}

function OrderConfirmation({ go, order }: { go:(p:string)=>void; order:Order }) {
  const total = order.items.reduce((sum, product)=>sum+product.price,0) + (order.checkout?.fee ?? 0);
  const method = order.checkout?.delivery ?? "Standard";
  return <main className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12"><div className="mx-auto max-w-2xl"><Logo/><section className="mt-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-9" aria-labelledby="confirmed-heading">
    <div className="text-center"><div className="mx-auto mb-5 grid size-16 place-items-center rounded-full bg-blue-50 text-blue-800"><Icon name="check" size={32}/></div><div className="eyebrow">ORDER CONFIRMED</div><h1 id="confirmed-heading" className="mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Thank you for your order.</h1><p className="mt-3 text-sm text-slate-600">Your order was placed. This checkout does not collect payments.</p></div>
    <dl className="my-6 grid gap-4 rounded-2xl bg-blue-50 p-4 text-sm text-blue-950 sm:grid-cols-2 sm:p-5"><div><dt>Order number</dt><dd className="mt-1 break-words font-bold">{order.id}</dd></div><div><dt>Estimated arrival</dt><dd className="mt-1 font-bold">{arrival(order.date,method)}</dd></div><div><dt>Payment method</dt><dd className="mt-1 font-bold">{paymentLabel(order.checkout?.payment)} · {paymentStatus(order)}</dd></div><div><dt>Status</dt><dd className="mt-1 font-bold">Order placed</dd></div>{order.checkout?.installation && <div className="sm:col-span-2"><dt>Requested installation · Pending confirmation</dt><dd className="mt-1 font-bold">{order.checkout.installation.date} · {order.checkout.installation.slot}</dd></div>}</dl>
    <ul className="divide-y divide-slate-200">{order.items.map((product,i)=><li key={i} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm"><ProductThumb product={product}/><span>{product.name}</span><strong>{money(product.price)}</strong></li>)}</ul>
    <div className="mt-3 flex justify-between gap-2 border-t border-slate-200 pt-4 text-sm"><span>Delivery fee</span><strong>{order.checkout?.fee ? money(order.checkout.fee) : "Free"}</strong></div><div className="mt-3 flex justify-between gap-2 text-lg font-bold"><span>Total</span><strong>{money(total)}</strong></div>
    <div className="mt-6 grid gap-3 sm:grid-cols-2"><Button onClick={()=>go(`/orders/${order.id}`)}>Track Order</Button><Button variant="outline" onClick={()=>go("/orders")}>View My Orders</Button></div>
  </section></div></main>;
}

function groupOrderItems(items: Product[]) {
  const grouped = new Map<string, { product: Product; qty: number }>();
  for (const product of items) {
    const existing = grouped.get(product.id);
    if (existing) existing.qty += 1;
    else grouped.set(product.id, { product, qty: 1 });
  }
  return Array.from(grouped.values());
}

function OrdersPage({
  go,
  orders,
  cartCount,
  authed,
  profile,
  signOut,
}: {
  go: (p: string) => void;
  orders: Order[];
  cartCount: number;
  authed: boolean;
  profile: Profile;
  signOut: () => void;
}) {
  const { cancelOrder, confirmOrderReceived } = useContext(Catalog);
  const [tab, setTab] = useState<"All" | OrderStatus>("All");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (!authed) {
    return (
      <main className="store-page">
        <StoreHeader go={go} cartCount={cartCount} authed={false} profile={profile} signOut={signOut} />
        <section className="auth-gate">
          <div className="empty-icon"><Icon name="user" size={30} /></div>
          <h1>Sign in to view your orders</h1>
          <p>Sign in or create a customer account to track deliveries and manage your orders.</p>
          <div>
            <Button onClick={() => go("/customer/login")}>Sign In</Button>
            <Button variant="outline" onClick={() => go("/customer/register")}>Create Account</Button>
          </div>
          <button className="text-link" onClick={() => go("/storefront")}>Continue Browsing</button>
        </section>
      </main>
    );
  }

  const filtered = orders.filter(o => tab === "All" || normalizeOrderStatus(o.status) === tab);

  return (
    <main className="store-page bg-slate-50">
      <StoreHeader go={go} cartCount={cartCount} authed={authed} profile={profile} signOut={signOut} />
      <section className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
        <button className="back-link mb-4" onClick={() => go("/storefront")}><Icon name="back" size={17} /> Back to Store</button>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="eyebrow">MY PURCHASES</div>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">My Orders</h1>
          </div>
          <Button variant="outline" onClick={() => go("/account")}>Account Settings</Button>
        </div>

        <div className="mb-5 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Order status tabs">
          {(["All", ...ORDER_STATUSES] as const).map(t => {
            const count = t === "All" ? orders.length : orders.filter(o => normalizeOrderStatus(o.status) === t).length;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`min-h-10 shrink-0 rounded-full border px-4 text-sm font-bold transition ${
                  tab === t
                    ? "border-blue-700 bg-blue-700 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
                }`}
              >
                {t} ({count})
              </button>
            );
          })}
        </div>

        {notice && <div className="mb-4"><Alert tone={notice.tone}>{notice.text}</Alert></div>}

        {filtered.length ? (
          <div className="grid gap-4">
            {filtered.map(order => {
              const status = normalizeOrderStatus(order.status);
              const grouped = groupOrderItems(order.items);
              const itemsSubtotal = order.items.reduce((sum, p) => sum + p.price, 0);
              const shippingFee = order.checkout?.fee ?? 0;
              const total = itemsSubtotal + shippingFee;
              const canCancel = status === "To Pay" || status === "To Ship";
              const canReceive = status === "To Receive";
              return (
                <article key={order.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <strong className="text-slate-950">{order.id}</strong>
                      <span className="text-slate-500">· {new Date(order.date).toLocaleDateString("en-PH")}</span>
                    </div>
                    <span className={`status-pill ${orderStatusPillClass(status)}`}>{status}</span>
                  </div>

                  <ul className="divide-y divide-slate-100">
                    {grouped.map(({ product, qty }) => (
                      <li key={product.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm">
                        <ProductThumb product={product} />
                        <div className="min-w-0">
                          <strong className="block truncate text-slate-900">{product.name}</strong>
                          <span className="text-xs text-slate-500">Qty {qty} × {money(product.price)}</span>
                        </div>
                        <strong className="text-slate-900">{money(product.price * qty)}</strong>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    <div className="text-sm">
                      <div className="text-xs text-slate-500">
                        Items: {money(itemsSubtotal)} · Shipping fee: {shippingFee ? money(shippingFee) : "Free"}
                      </div>
                      <span className="text-slate-600">Order Total: </span>
                      <strong className="text-lg font-extrabold text-blue-800">{money(total)}</strong>
                      <span className="ml-2 text-xs text-slate-500">({paymentLabel(order.checkout?.payment)} · {paymentStatus(order)})</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canCancel && (
                        <Button
                          variant="outline"
                          disabled={busyId === order.id}
                          onClick={async () => {
                            if (!window.confirm(`Cancel order ${order.id}? Item stock will be restored.`)) return;
                            setBusyId(order.id);
                            setNotice(null);
                            try {
                              await cancelOrder(order.id);
                              setNotice({ tone: "success", text: `Order ${order.id} cancelled and stock restored.` });
                            } catch (err) {
                              setNotice({ tone: "error", text: formatDbError(err, "Could not cancel order.") });
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          {busyId === order.id ? "Cancelling…" : "Cancel Order"}
                        </Button>
                      )}
                      {canReceive && (
                        <Button
                          disabled={busyId === order.id}
                          onClick={async () => {
                            setBusyId(order.id);
                            setNotice(null);
                            try {
                              await confirmOrderReceived(order.id);
                              setNotice({ tone: "success", text: `Order ${order.id} marked as completed.` });
                            } catch (err) {
                              setNotice({ tone: "error", text: formatDbError(err, "Could not confirm order.") });
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          {busyId === order.id ? "Updating…" : "Order Received"}
                        </Button>
                      )}
                      <Button variant="outline" onClick={() => go(`/orders/${order.id}`)}>View Details</Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="empty-state large bg-white">
            <Icon name="box" size={34} />
            <h2>No {tab === "All" ? "" : `${tab} `}orders yet</h2>
            <p>Orders matching this status will appear here.</p>
            <Button onClick={() => go("/storefront")}>Browse products</Button>
          </div>
        )}
      </section>
    </main>
  );
}

function Tracking({
  go,
  order,
  cartCount,
  authed,
  profile,
  signOut,
}: {
  go: (p: string) => void;
  order: Order;
  cartCount?: number;
  authed?: boolean;
  profile?: Profile;
  signOut?: () => void;
}) {
  const { cancelOrder, confirmOrderReceived } = useContext(Catalog);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const status = normalizeOrderStatus(order.status);
  const grouped = groupOrderItems(order.items);
  const total = order.items.reduce((sum, p) => sum + p.price, 0) + (order.checkout?.fee ?? 0);
  const formatDate = (days: number) => new Date(Date.parse(order.date) + days * 86400000).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  const steps: Array<{ label: string; desc: string }> = [
    { label: "Order Placed", desc: formatDate(0) },
    { label: "To Ship", desc: "Preparing order" },
    { label: "To Receive", desc: "Out for delivery" },
    { label: "Completed", desc: "Order received" },
  ];
  const stepIndex = status === "To Pay" ? 0 : status === "To Ship" ? 1 : status === "To Receive" ? 2 : status === "Completed" ? 3 : -1;
  const canCancel = status === "To Pay" || status === "To Ship";
  const canReceive = status === "To Receive";

  return (
    <main className="store-page bg-slate-50">
      {profile && signOut ? (
        <StoreHeader go={go} cartCount={cartCount ?? 0} authed={Boolean(authed)} profile={profile} signOut={signOut} />
      ) : (
        <header className="simple-header"><Logo /><Button variant="outline" onClick={() => go("/orders")}>My Orders</Button></header>
      )}
      <section className="standard-page tracking">
        <button className="back-link" onClick={() => go("/orders")}><Icon name="back" /> Back to orders</button>
        <div className="page-heading">
          <div className="eyebrow">ORDER {order.id}</div>
          <div className="flex flex-wrap items-center gap-3">
            <h1>{status === "Cancelled" ? "Order cancelled" : status === "Completed" ? "Order completed" : `Status: ${status}`}</h1>
            <span className={`status-pill ${orderStatusPillClass(status)}`}>{status}</span>
          </div>
          <p>{status === "Cancelled" ? "Stock for these items has been restored." : `Estimated delivery: ${arrival(order.date, order.checkout?.delivery ?? "Standard")}`}</p>
        </div>

        {notice && <div className="mb-4"><Alert tone={notice.tone}>{notice.text}</Alert></div>}

        {status === "Cancelled" ? (
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
            <strong>This order was cancelled.</strong> All items in this order were returned to inventory.
          </div>
        ) : (
          <div className="tracking-steps">
            {steps.map((s, i) => (
              <div className={i <= stepIndex ? "done" : ""} key={s.label}>
                <span>{i <= stepIndex ? <Icon name="check" /> : i + 1}</span>
                <strong>{s.label}</strong>
                <small>{i <= stepIndex ? s.desc : "Pending"}</small>
              </div>
            ))}
          </div>
        )}

        <section className="panel grid gap-5">
          <div className="grid gap-4 border-b border-slate-200 pb-4 text-sm sm:grid-cols-2">
            <div>
              <strong className="block text-slate-900">Delivery Address</strong>
              <p className="mt-1 text-slate-600">{order.checkout?.contact.name} · {order.checkout?.contact.mobile}</p>
              {order.checkout?.address && (
                <p className="text-slate-600">
                  {order.checkout.address.street}, {order.checkout.address.barangay}, {order.checkout.address.city}, {order.checkout.address.province} {order.checkout.address.zip}
                </p>
              )}
            </div>
            <div>
              <strong className="block text-slate-900">Payment</strong>
              <p className="mt-1 text-slate-600">{paymentLabel(order.checkout?.payment)} · {paymentStatus(order)}</p>
              {order.checkout?.installation && (
                <p className="mt-1 text-blue-800">Installation: {order.checkout.installation.date} · {order.checkout.installation.slot}</p>
              )}
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-lg font-bold text-slate-950">Items in this order</h2>
            <ul className="divide-y divide-slate-200">
              {grouped.map(({ product, qty }) => (
                <li key={product.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm">
                  <ProductThumb product={product} />
                  <div>
                    <strong className="block text-slate-900">{product.name}</strong>
                    <small className="text-slate-500">Qty {qty} × {money(product.price)}</small>
                  </div>
                  <strong>{money(product.price * qty)}</strong>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between border-t border-slate-200 pt-3 text-sm">
              <span>Delivery fee</span>
              <strong>{order.checkout?.fee ? money(order.checkout.fee) : "Free"}</strong>
            </div>
            <div className="mt-2 flex justify-between text-lg font-bold text-slate-950">
              <span>Total</span>
              <strong className="text-blue-800">{money(total)}</strong>
            </div>
          </div>

          {(canCancel || canReceive) && (
            <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
              {canCancel && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    if (!window.confirm(`Cancel order ${order.id}? Item stock will be restored.`)) return;
                    setBusy(true);
                    setNotice(null);
                    try {
                      await cancelOrder(order.id);
                      setNotice({ tone: "success", text: "Order cancelled and stock restored." });
                    } catch (err) {
                      setNotice({ tone: "error", text: formatDbError(err, "Could not cancel order.") });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? "Cancelling…" : "Cancel Order"}
                </Button>
              )}
              {canReceive && (
                <Button
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setNotice(null);
                    try {
                      await confirmOrderReceived(order.id);
                      setNotice({ tone: "success", text: "Order marked as completed. Thank you!" });
                    } catch (err) {
                      setNotice({ tone: "error", text: formatDbError(err, "Could not confirm order.") });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? "Updating…" : "Order Received"}
                </Button>
              )}
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

function InstallationRequests({ orders, periodLabel }: { orders: Order[]; periodLabel?: string }) {
  const requests = orders.flatMap(order => order.checkout?.installation ? [{ id: order.id, ...order.checkout.installation }] : []);
  return (
    <section className="panel account-panel">
      <h2>Installation Appointments{periodLabel ? ` (${periodLabel})` : ""}</h2>
      {requests.length ? requests.map(request => (
        <article className="order-row" key={request.id}>
          <div><strong>{request.id}</strong><small>{request.date} · {request.slot}</small><small>{request.property}</small></div>
          <span className="status-pill">Pending confirmation</span>
        </article>
      )) : <p className="text-sm text-slate-500">{periodLabel ? "No data" : "No installation requests yet."}</p>}
    </section>
  );
}

function Account({ route, go, profile, setProfile, signOut, orders, flash, clearFlash }: { route:string; go:(p:string)=>void; profile:Profile; setProfile:(p:Profile)=>Promise<void>; signOut:()=>void; orders:Order[]; flash:string; clearFlash:()=>void }) {
  const { serviceRequests, createServiceRequest } = useContext(Catalog);
  const tab=new URLSearchParams(route.split("?")[1]||"").get("tab")||"account";
  const [draft,setDraft]=useState(profile);
  useEffect(()=>setDraft(profile),[profile]);
  const [saved,setSaved]=useState(false);
  const [profileErr,setProfileErr]=useState("");
  const [savingProfile,setSavingProfile]=useState(false);
  const [reqForm,setReqForm]=useState({ orderId: "", subject: "", details: "" });
  const [reqNotice,setReqNotice]=useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [submittingReq,setSubmittingReq]=useState(false);
  const tabs=[["account","My Account"],["orders","My Orders"],["installations","Installation Appointments"],["warranty","Warranty Records"],["service","Service Requests"]];
  const saveProfile = async () => {
    setProfileErr(""); setSaved(false);
    if (!draft.name.trim() || !draft.email.trim()) { setProfileErr("Name and email are required."); return; }
    setSavingProfile(true);
    try { await setProfile(draft); setSaved(true); }
    catch (err) { setProfileErr(err instanceof Error ? err.message : "Could not update profile."); }
    finally { setSavingProfile(false); }
  };
  const submitServiceReq = async (e: FormEvent) => {
    e.preventDefault();
    setReqNotice(null);
    if (!reqForm.subject.trim() || !reqForm.details.trim()) { setReqNotice({ tone: "error", text: "Enter a subject and details for your request." }); return; }
    setSubmittingReq(true);
    try {
      await createServiceRequest(reqForm.orderId || null, reqForm.subject, reqForm.details);
      setReqForm({ orderId: "", subject: "", details: "" });
      setReqNotice({ tone: "success", text: "Service request submitted." });
    } catch (err) {
      setReqNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not submit service request." });
    } finally {
      setSubmittingReq(false);
    }
  };
  const content=()=>{
    if(tab==="account") return <section className="panel account-panel"><h2>Profile & saved address</h2><p>These details are used to make checkout faster.</p>{saved&&<Alert>Your profile has been updated.</Alert>}{profileErr&&<Alert tone="error">{profileErr}</Alert>}<div className="form-grid"><Field label="Full name" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/><Field label="Email address" value={draft.email} readOnly/><Field label="Mobile number" value={draft.mobile} onChange={e=>setDraft({...draft,mobile:e.target.value})}/><label className="field"><span>Property type</span><select value={draft.property} onChange={e=>setDraft({...draft,property:e.target.value})}><option value="">Select</option><option>Homeowner</option><option>Condo Resident</option><option>Small Business</option></select></label></div><Field label="Saved delivery address" value={draft.address} onChange={e=>setDraft({...draft,address:e.target.value})}/><Button disabled={savingProfile} onClick={saveProfile}>{savingProfile ? "Saving…" : "Save Changes"}</Button></section>;
    if(tab==="orders") return <section className="panel account-panel"><h2>My Orders</h2>{orders.length ? orders.map(order => <article key={order.id} className="order-row"><div><span>{order.id}</span><strong>PinoyTech smart-home order</strong><small>{new Date(order.date).toLocaleDateString("en-PH")} • {order.items.length} {order.items.length === 1 ? "item" : "items"}</small></div><div><span className={`status-pill ${orderStatusPillClass(normalizeOrderStatus(order.status))}`}>{normalizeOrderStatus(order.status)}</span><small>{paymentStatus(order)} · {money(order.items.reduce((sum,p)=>sum+p.price,0)+(order.checkout?.fee ?? 0))}</small></div><Button variant="outline" onClick={()=>go(`/orders/${order.id}`)}>Track Order</Button></article>):<Empty title="You have no orders yet." text="When you place an order, it will appear here." action={()=>go("/storefront")} actionLabel="Start shopping"/>}</section>;
    if(tab==="installations") return <InstallationRequests orders={orders}/>;
    if(tab==="warranty") return <section className="panel account-panel"><h2>Warranty Records</h2><Empty title="No warranty records yet" text="Warranties for delivered products will appear here." action={()=>go("/account?tab=orders")} actionLabel="View orders"/><div className="prototype-note">Warranty claims are validated against the order date and installation record before a status is issued.</div></section>;
    return <section className="panel account-panel"><h2>Service Requests</h2><p>Submit a service or warranty request linked to a past order.</p>{reqNotice && <Alert tone={reqNotice.tone}>{reqNotice.text}</Alert>}<form onSubmit={submitServiceReq} className="mt-4 grid gap-3"><div className="form-grid"><label className="field"><span>Related order (optional)</span><select value={reqForm.orderId} onChange={e=>setReqForm({...reqForm,orderId:e.target.value})}><option value="">General inquiry</option>{orders.map(o=><option key={o.id} value={o.id}>{o.id}</option>)}</select></label><Field label="Subject" value={reqForm.subject} onChange={e=>setReqForm({...reqForm,subject:e.target.value})} placeholder="e.g. Camera setup support"/></div><Field label="Details" value={reqForm.details} onChange={e=>setReqForm({...reqForm,details:e.target.value})} placeholder="Describe the issue or request"/><Button disabled={submittingReq}>{submittingReq ? "Submitting…" : "Submit Service Request"}</Button></form>{serviceRequests.length > 0 && <div className="mt-6 grid gap-2">{serviceRequests.map(req => <article key={req.id} className="order-row"><div><span>{req.order_id ?? "General inquiry"}</span><strong>{req.subject}</strong><small>{req.details}</small></div><span className="status-pill">{req.status}</span></article>)}</div>}</section>;
  };
  return <main className="account-layout"><aside className="account-sidebar"><Logo light/><div className="account-user"><span className="avatar">{profile.name.split(" ").map(x=>x[0]).slice(0,2).join("")||"PT"}</span><div><strong>{profile.name||"PinoyTech Customer"}</strong><small>{profile.email}</small></div></div><nav>{tabs.map(t=><button key={t[0]} className={tab===t[0]?"active":""} onClick={()=>go(t[0]==="account"?"/account":`/account?tab=${t[0]}`)}>{t[1]}</button>)}</nav><button className="signout" onClick={signOut}>Sign Out</button></aside><section className="account-main"><header><div><span className="breadcrumb">CUSTOMER ACCOUNT</span><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1></div><Button variant="outline" onClick={()=>go("/storefront")}><Icon name="store"/> Visit Storefront</Button></header><div className="account-content">{flash&&<Alert>{flash}</Alert>}{content()}</div></section></main>;
}

function Empty({title,text,action,actionLabel}:{title:string;text:string;action:()=>void;actionLabel:string}) {
  return <div className="empty-state"><div className="empty-icon"><Icon name="box"/></div><h3>{title}</h3><p>{text}</p><Button variant="outline" onClick={action}>{actionLabel}</Button></div>;
}

type MarketData = { stock: Record<string,number>; orders: Order[] };
const MARKET_KEY = "pt-marketplace";
const CART_KEY = "pt-cart";
const BUY_NOW_KEY = "pt-buy-now";
type CartItem = { key: string; id: string; qty: number; option?: string; installation?: boolean; checked: boolean };
type CartDraft = { items: CartItem[]; request: string };
type CommitDraft = { ids: string[]; request: string; isBuyNow?: boolean };
const optionKey = (id: string, option?: string, installation?: boolean) => `${id}::${option ?? (installation ? "With professional installation" : "Standard")}`;
const flattenCart = (items: CartItem[]): string[] => items.flatMap(item => Array<string>(item.qty).fill(item.id));
const cartBadgeCount = (items: CartItem[]): number => items.reduce((sum, item) => sum + item.qty, 0);

const readMarket = ():MarketData => {
  try { return JSON.parse(localStorage.getItem(MARKET_KEY) ?? "null") ?? {stock:{},orders:[]}; }
  catch { return {stock:{},orders:[]}; }
};
const migrateIds = (ids: string[], installationIds: string[] = []): CartItem[] => {
  const map = new Map<string, CartItem>();
  for (const id of ids) {
    const installation = installationIds.includes(id);
    const option = installation ? "With professional installation" : undefined;
    const key = optionKey(id, option, installation);
    const existing = map.get(key);
    if (existing) existing.qty += 1;
    else map.set(key, { key, id, qty: 1, option, installation, checked: true });
  }
  return Array.from(map.values());
};
const readCart = ():CartDraft => {
  try {
    const stored = JSON.parse(localStorage.getItem(CART_KEY) ?? "null");
    if (!stored) return { items: [], request: "empty" };
    if (Array.isArray(stored)) return { items: migrateIds(stored), request: `legacy:${JSON.stringify(stored)}` };
    if (Array.isArray(stored.items)) return { items: stored.items, request: stored.request || crypto.randomUUID() };
    if (Array.isArray(stored.ids)) return { items: migrateIds(stored.ids, stored.installationIds), request: stored.request || `legacy:${JSON.stringify(stored.ids)}` };
    return { items: [], request: "empty" };
  } catch { return { items: [], request: "empty" }; }
};
const readBuyNow = ():CartDraft | null => {
  try {
    const stored = JSON.parse(sessionStorage.getItem(BUY_NOW_KEY) ?? "null");
    return stored && Array.isArray(stored.items) ? stored : null;
  } catch { return null; }
};
const localTransaction = <T,>(run:()=>T):Promise<T> => navigator.locks ? navigator.locks.request(MARKET_KEY,run) : Promise.resolve().then(run);
const inventory = (data:MarketData) => {
  const units = (id:string) => data.stock[id] ?? SEED.find(p=>p.id===id)?.stock ?? 0;
  return SEED.map(p=>({...p,stock:p.components ? Math.min(...p.components.map(units)) : units(p.id)}));
};

function LoadingScreen({ label = "Loading PinoyTech Solutions…" }: { label?: string }) {
  return (
    <main
      role="status"
      aria-live="polite"
      className="min-h-screen flex flex-col items-center justify-center gap-5 bg-slate-50 px-6 text-center"
    >
      <Logo />
      <div className="flex items-center gap-3 rounded-full border border-slate-200 bg-white px-5 py-2.5 shadow-sm">
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600"
        />
        <span className="text-sm font-medium text-slate-600">{label}</span>
      </div>
    </main>
  );
}

export default function App() {
  const [products, setProducts] = useState<Product[]>(SEED);
  const [orders, setOrders] = useState<Order[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequestRecord[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);

  const loadCatalog = async () => {
    if (!isSupabaseConfigured) return;
    try {
      const dbProducts = await fetchProductsFromDb();
      if (dbProducts.length) setProducts(dbProducts);
    } catch {
      // keep existing products on transient error
    }
  };

  const loadUserScopedData = async (uid: string | null) => {
    if (!isSupabaseConfigured || !uid) {
      setOrders([]);
      setServiceRequests([]);
      return;
    }
    try {
      const [dbOrders, dbReqs] = await Promise.all([
        fetchOrdersFromDb(),
        fetchServiceRequestsFromDb(),
      ]);
      setOrders(dbOrders);
      setServiceRequests(dbReqs);
    } catch {
      // handled per action
    }
  };

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (!supabase || !isSupabaseConfigured) {
        await loadCatalog();
        await new Promise(resolve => setTimeout(resolve, 350));
        if (active) setInitializing(false);
        return;
      }
      try {
        const [, sessionResult] = await Promise.all([
          loadCatalog(),
          supabase.auth.getSession(),
        ]);
        const uid = sessionResult.data.session?.user?.id ?? null;
        if (active) setUserId(uid);
        await loadUserScopedData(uid);
      } finally {
        if (active) setInitializing(false);
      }
    };
    init();
    if (!supabase || !isSupabaseConfigured) return () => { active = false; };
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const uid = session?.user?.id ?? null;
      setUserId(uid);
      loadUserScopedData(uid);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const markPaid = async (id: string) => {
    await markOrderPaidInDb(id);
    setOrders(prev => prev.map(o => o.id === id ? { ...o, paid: true } : o));
  };

  const cancelOrder = async (id: string) => {
    await cancelOrderInDb(id);
    await Promise.all([loadCatalog(), loadUserScopedData(userId)]);
  };

  const confirmOrderReceived = async (id: string) => {
    await confirmOrderReceivedInDb(id);
    await loadUserScopedData(userId);
  };

  const adminUpdateOrderStatus = async (id: string, status: OrderStatus) => {
    await adminUpdateOrderStatusInDb(id, status);
    await Promise.all([loadCatalog(), loadUserScopedData(userId)]);
  };

  const upsertProduct = async (p: Product) => {
    await upsertProductInDb(p);
    await loadCatalog();
  };

  const deleteProduct = async (id: string) => {
    await deleteProductInDb(id);
    await loadCatalog();
  };

  const createServiceRequest = async (orderId: string | null, subject: string, details: string) => {
    if (!userId) throw new Error("Sign in to submit a service request.");
    const created = await createServiceRequestInDb(userId, orderId, subject, details);
    setServiceRequests(prev => [created, ...prev]);
  };

  const updateServiceRequestStatus = async (id: string, status: ServiceRequestRecord["status"]) => {
    await updateServiceRequestStatusInDb(id, status);
    setServiceRequests(prev => prev.map(r => r.id === id ? { ...r, status } : r));
  };

  const deleteServiceRequest = async (id: string) => {
    await deleteServiceRequestInDb(id);
    setServiceRequests(prev => prev.filter(r => r.id !== id));
  };

  const commit = async (
    draft: CommitDraft & { items: CartItem[] },
    checkout: CheckoutDetails,
    _email: string
  ): Promise<{ id?: string; error?: string }> => {
    if (!supabase || !isSupabaseConfigured) {
      return { error: "Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env." };
    }
    if (!userId) return { error: "Sign in before placing your order." };
    const available = products;
    const demand = availability(available, draft.ids);
    if (!draft.ids.length || !demand) {
      return { error: "Some items are no longer in stock. Review your cart and try again." };
    }
    const items = draft.ids.map(id => available.find(p => p.id === id)!);
    const issue = validateCheckout(
      checkout,
      items.some(p => p.eligible),
      orders.map(order => order.checkout?.installation),
      new Date()
    );
    if (issue) return { error: issue };
    try {
      const orderId = await placeOrderInDb(draft.request, checkout, draft.items);
      await Promise.all([loadCatalog(), loadUserScopedData(userId)]);
      return { id: orderId };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Could not save this order. Please try again." };
    }
  };

  if (initializing) return <LoadingScreen />;

  return (
    <Catalog.Provider
      value={{
        products,
        orders,
        serviceRequests,
        markPaid,
        cancelOrder,
        confirmOrderReceived,
        adminUpdateOrderStatus,
        upsertProduct,
        deleteProduct,
        createServiceRequest,
        updateServiceRequestStatus,
        deleteServiceRequest,
      }}
    >
      <Marketplace userId={userId} commit={commit} />
    </Catalog.Provider>
  );
}

function Marketplace({
  userId,
  commit,
}: {
  userId: string | null;
  commit: (draft: CommitDraft & { items: CartItem[] }, details: CheckoutDetails, email: string) => Promise<{ id?: string; error?: string }>;
}) {
  const { products: PRODUCTS, orders } = useContext(Catalog);
  const {route,path,go}=useRoute();
  const [admin,setAdmin]=useState(false);
  const [customer,setCustomer]=useState(false);
  const [pendingCheckout,setPendingCheckout]=useState(false);
  const [profile,setProfileState]=useState<Profile>({name:"",email:"",mobile:"",property:"",address:""});
  const [draft,setDraft]=useState(readCart);
  const [buyNow,setBuyNowState]=useState<CartDraft | null>(readBuyNow);
  const [toast,setToast]=useState("");
  const cartItems = draft.items;
  const cartCount = cartBadgeCount(cartItems);

  useEffect(()=>{
    const sync=(event:StorageEvent)=>{if(event.key===CART_KEY || event.key===null)setDraft(readCart());};
    addEventListener("storage",sync);return ()=>removeEventListener("storage",sync);
  },[]);

  useEffect(() => {
    if (!userId || !isSupabaseConfigured) {
      setCustomer(false);
      setAdmin(false);
      setProfileState({ name: "", email: "", mobile: "", property: "", address: "" });
      return;
    }
    setCustomer(true);
    fetchProfileFromDb(userId)
      .then(prof => {
        if (prof) {
          setProfileState(prof);
          setAdmin(prof.role === "admin");
        }
      })
      .catch(() => {});
    fetchCartFromDb(userId)
      .then(remoteItems => {
        const localItems = readCart().items;
        if (!remoteItems.length && !localItems.length) return;
        const merged = new Map<string, CartItem>();
        for (const item of remoteItems) merged.set(item.key, { ...item });
        for (const item of localItems) {
          const existing = merged.get(item.key);
          if (!existing) merged.set(item.key, { ...item });
          else if (item.qty > existing.qty) merged.set(item.key, { ...existing, qty: item.qty });
        }
        const nextItems = Array.from(merged.values());
        const next: CartDraft = { items: nextItems, request: crypto.randomUUID() };
        localStorage.setItem(CART_KEY, JSON.stringify(next));
        setDraft(next);
        syncCartToDb(userId, nextItems).catch(() => {});
      })
      .catch(() => {});
  }, [userId]);

  useEffect(()=>{
    if(!toast) return;
    const timer = setTimeout(()=>setToast(""), 2400);
    return ()=>clearTimeout(timer);
  },[toast]);
  const [flash,setFlash]=useState("");
  const [cartNotice,setCartNotice]=useState("");
  const customerOrders = orders.filter(order=>order.email === profile.email.trim().toLowerCase());
  const setCartItems=(items:CartItem[])=>{
    const next:CartDraft={items,request:crypto.randomUUID()};
    localStorage.setItem(CART_KEY,JSON.stringify(next));
    setDraft(next);
    if (userId && isSupabaseConfigured) syncCartToDb(userId, items).catch(() => {});
  };
  const setBuyNow=(next:CartDraft | null)=>{
    if(next) sessionStorage.setItem(BUY_NOW_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(BUY_NOW_KEY);
    setBuyNowState(next);
  };
  const setProfile=async (v:Profile)=>{
    if (userId && isSupabaseConfigured) await updateProfileInDb(userId, v);
    setProfileState(v);
  };
  const add:Purchase=(id,mode,quantity=1,installation=false,option)=>{
    const chosenOption = option ?? (installation ? "With professional installation" : undefined);
    const key = optionKey(id, chosenOption, installation);
    if (mode === "checkout") {
      const selection = addSelection(PRODUCTS, [], id, quantity, installation);
      if (selection.error) return selection.error;
      const item: CartItem = { key, id, qty: quantity, option: chosenOption, installation, checked: true };
      setBuyNow({ items: [item], request: crypto.randomUUID() });
      if (!customer) setPendingCheckout(true);
      go("/checkout?mode=buy-now");
      return;
    }
    const current = readCart().items;
    const selection = addSelection(PRODUCTS, flattenCart(current), id, quantity, installation);
    if (selection.error) return selection.error;
    if (!selection.ids) return "Could not add this product.";
    const existing = current.find(item => item.key === key);
    const nextItems = existing
      ? current.map(item => item.key === key ? { ...item, qty: item.qty + quantity, checked: true } : item)
      : [...current, { key, id, qty: quantity, option: chosenOption, installation, checked: true }];
    try { setCartItems(nextItems); }
    catch { return "Could not save your cart. Please try again."; }
    setCartNotice("");
    setToast("Added to cart");
    return;
  };
  const loginCustomer=()=>{
    setCustomer(true);
    setFlash("Welcome back to PinoyTech Solutions.");
    const params = new URLSearchParams(location.search);
    const checkoutUrl = buyNow && (params.get("mode")==="buy-now" || params.has("checkout")) ? "/checkout?mode=buy-now" : "/checkout";
    go(pendingCheckout || path==="/checkout" || params.has("checkout") ? checkoutUrl : "/account");
  };
  const register=(p:Profile)=>{setProfileState(p);setCustomer(true);setFlash("Your PinoyTech customer account has been created.");go(pendingCheckout || path==="/checkout" || new URLSearchParams(location.search).has("checkout") ? (buyNow ? "/checkout?mode=buy-now" : "/checkout") : "/account");};
  const signOut=async ()=>{
    if (supabase && isSupabaseConfigured) await supabase.auth.signOut();
    setCustomer(false);setAdmin(false);setFlash("");go("/storefront");
  };
  const isBuyNowMode = path === "/checkout" && new URLSearchParams(route.split("?")[1] || "").get("mode") === "buy-now" && Boolean(buyNow);
  const checkoutItems = isBuyNowMode ? (buyNow?.items ?? []) : cartItems.filter(item => item.checked);
  const checkoutIds = flattenCart(checkoutItems);
  const placeOrder=async (checkout:CheckoutDetails)=>{
    if(!customer)return "Sign in before placing your order.";
    const request = isBuyNowMode ? buyNow!.request : draft.request;
    const result=await commit({ ids: checkoutIds, items: checkoutItems, request, isBuyNow: isBuyNowMode }, checkout, profile.email.trim().toLowerCase());
    if(!result.id)return result.error ?? "Could not place the order.";
    if(isBuyNowMode) setBuyNow(null);
    else setCartItems(cartItems.filter(item => !item.checked));
    setPendingCheckout(false);go(`/order-confirmation?order=${result.id}`);
  };
  const toastNode = toast ? <div role="status" aria-live="polite" className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg"><Icon name="check" size={17}/><span>{toast}</span></div> : null;
  if(path==="/" || path==="/storefront")return <>{toastNode}<Storefront route={route} go={go} cartCount={cartCount} add={add} authed={customer} profile={profile} signOut={signOut}/></>;
  if(path==="/admin/login")return <LoginPage kind="admin" go={go} onSuccess={()=>{setAdmin(true);go("/admin/dashboard");}} setPendingCheckout={setPendingCheckout}/>;
  if(path==="/admin/forgot-password")return <ForgotPassword kind="admin" go={go}/>;
  if(path==="/admin" || path.startsWith("/admin/"))return admin?<AdminPortal path={path} go={go} visitStorefront={()=>{go("/storefront");}}/>:<LoginPage kind="admin" go={go} onSuccess={()=>{setAdmin(true);go("/admin/dashboard");}} setPendingCheckout={setPendingCheckout}/>;
  if(path==="/customer/login")return <LoginPage kind="customer" go={go} onSuccess={()=>loginCustomer()} setPendingCheckout={setPendingCheckout}/>;
  if(path==="/customer/forgot-password")return <ForgotPassword kind="customer" go={go}/>;
  if(path==="/customer/register")return <RegisterPage go={go} onRegister={register}/>;
  if(path==="/account")return customer?<Account route={route} go={go} profile={profile} setProfile={setProfile} signOut={signOut} orders={customerOrders} flash={flash} clearFlash={()=>setFlash("")}/>:<LoginPage kind="customer" go={go} onSuccess={()=>loginCustomer()} setPendingCheckout={setPendingCheckout}/>;
  if(path.startsWith("/storefront/product/")){const product=PRODUCTS.find(p=>p.id===path.split("/").pop());return product?<>{toastNode}<ProductDetail product={product} go={go} add={add} cartCount={cartCount} authed={customer} profile={profile} signOut={signOut}/></>:null;}
  if(path==="/compare")return <Compare go={go} cartCount={cartCount} authed={customer} profile={profile} signOut={signOut}/>;
  if(path==="/cart")return <CartPage notice={cartNotice} go={go} items={cartItems} setItems={next=>{setCartNotice("");setCartItems(next);}} authed={customer} profile={profile} signOut={signOut} setPendingCheckout={setPendingCheckout}/>;
  if(path==="/checkout")return <Checkout go={go} cart={checkoutIds} installationRequested={checkoutItems.some(item => item.installation && PRODUCTS.some(p=>p.id===item.id && p.eligible))} authed={customer} profile={profile} signOut={signOut} placeOrder={placeOrder}/>;
  if(path==="/orders")return <OrdersPage go={go} orders={customerOrders} cartCount={cartCount} authed={customer} profile={profile} signOut={signOut}/>;
  if(path==="/order-confirmation" || path.startsWith("/track/") || path.startsWith("/orders/")) {
    const id = path.startsWith("/track/") || path.startsWith("/orders/") ? path.split("/").pop() : new URLSearchParams(route.split("?")[1]).get("order");
    const order = customer && customerOrders.find(order=>order.id===id);
    return order ? (path.startsWith("/track/") || path.startsWith("/orders/")) ? <Tracking go={go} order={order} cartCount={cartCount} authed={customer} profile={profile} signOut={signOut}/> : <OrderConfirmation go={go} order={order}/> : <main className="standard-page"><h1>Order unavailable</h1><Button onClick={()=>go("/orders")}>Go to My Orders</Button></main>;
  }
  return <>{toastNode}<Storefront route={route} go={go} cartCount={cartCount} add={add} authed={customer} profile={profile} signOut={signOut}/></>;
}
