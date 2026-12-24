export type AdminYear = "all" | 2023 | 2024 | 2025 | 2026;

export type AdminPeriodFilter = {
  year: AdminYear;
  fromMonth: number; // 1..12
  toMonth: number;   // 1..12
};

export type ManilaDateRange = {
  startIso: string;
  endExclusiveIso: string;
  label: string;
  slug: string;
};

export const ADMIN_YEARS: AdminYear[] = ["all", 2023, 2024, 2025, 2026];

export const MONTH_OPTIONS = [
  { value: 1, short: "Jan", full: "January" },
  { value: 2, short: "Feb", full: "February" },
  { value: 3, short: "Mar", full: "March" },
  { value: 4, short: "Apr", full: "April" },
  { value: 5, short: "May", full: "May" },
  { value: 6, short: "Jun", full: "June" },
  { value: 7, short: "Jul", full: "July" },
  { value: 8, short: "Aug", full: "August" },
  { value: 9, short: "Sep", full: "September" },
  { value: 10, short: "Oct", full: "October" },
  { value: 11, short: "Nov", full: "November" },
  { value: 12, short: "Dec", full: "December" },
] as const;

export function getManilaNowParts(now: Date = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find(p => p.type === "year")?.value ?? 2026);
  const month = Number(parts.find(p => p.type === "month")?.value ?? 12);
  const day = Number(parts.find(p => p.type === "day")?.value ?? 1);
  return { year, month, day };
}

export function getMaxMonthForYear(year: AdminYear, now: Date = new Date()): number {
  if (year !== 2026) return 12;
  const manila = getManilaNowParts(now);
  if (manila.year < 2026) return 1;
  if (manila.year > 2026) return 12;
  return Math.max(1, Math.min(12, manila.month));
}

export const DEFAULT_ADMIN_PERIOD: AdminPeriodFilter = {
  year: "all",
  fromMonth: 1,
  toMonth: 12,
};

export function normalizePeriodFilter(filter: AdminPeriodFilter, now: Date = new Date()): AdminPeriodFilter {
  if (filter.year === "all") {
    return { year: "all", fromMonth: 1, toMonth: 12 };
  }
  const maxMonth = getMaxMonthForYear(filter.year, now);
  const fromMonth = Math.max(1, Math.min(maxMonth, Math.floor(filter.fromMonth || 1)));
  const toMonth = Math.max(fromMonth, Math.min(maxMonth, Math.floor(filter.toMonth || maxMonth)));
  return { year: filter.year, fromMonth, toMonth };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function manilaMonthStartIso(year: number, month: number): string {
  return new Date(`${year}-${pad2(month)}-01T00:00:00.000+08:00`).toISOString();
}

function nextMonth(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

export function getManilaDateRange(filter: AdminPeriodFilter, now: Date = new Date()): ManilaDateRange {
  const norm = normalizePeriodFilter(filter, now);
  if (norm.year === "all") {
    const endMaxMonth = getMaxMonthForYear(2026, now);
    const endNext = nextMonth(2026, endMaxMonth);
    return {
      startIso: manilaMonthStartIso(2023, 1),
      endExclusiveIso: manilaMonthStartIso(endNext.year, endNext.month),
      label: "All (2023–2026)",
      slug: "2023-2026",
    };
  }
  const endNext = nextMonth(norm.year, norm.toMonth);
  const fromShort = MONTH_OPTIONS[norm.fromMonth - 1].short;
  const toShort = MONTH_OPTIONS[norm.toMonth - 1].short;
  const label =
    norm.fromMonth === norm.toMonth
      ? `${fromShort} ${norm.year}`
      : `${fromShort}–${toShort} ${norm.year}`;
  const slug =
    norm.fromMonth === norm.toMonth
      ? `${norm.year}-${pad2(norm.fromMonth)}`
      : `${norm.year}-${pad2(norm.fromMonth)}_to_${norm.year}-${pad2(norm.toMonth)}`;
  return {
    startIso: manilaMonthStartIso(norm.year, norm.fromMonth),
    endExclusiveIso: manilaMonthStartIso(endNext.year, endNext.month),
    label,
    slug,
  };
}

export function isIsoInRange(iso: string, range: ManilaDateRange): boolean {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return false;
  return ms >= Date.parse(range.startIso) && ms < Date.parse(range.endExclusiveIso);
}
