import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { todayLisbon, localIsoDay } from "@/lib/dates";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AdminGuard } from "@/lib/adminGuard";
import { useAllowedTabs } from "@/hooks/useAllowedTabs";
import { bookingProperty, usePropertyFilter } from "@/lib/property";
import { StaffPage } from "@/components/admin/StaffPage";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Download, RefreshCw, Trash2, FileDown, Mail, ChevronDown, ChevronLeft, ChevronRight, Plus, Copy, Check, ExternalLink, Pencil, Phone, MapPin, Globe2, ReceiptText } from "lucide-react";
import { generateAirportSignPdf, resolveAirportSignNames } from "@/lib/airportSignPdf";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { useToast } from "@/hooks/use-toast";

import { CreateBookingDialog } from "@/components/admin/CreateBookingDialog";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { MonthlyRevenueChart, OccupancyChart } from "@/components/admin/DashboardCharts";
import { PaymentsPage } from "@/components/admin/PaymentsPage";
import { AddressAutocomplete, NationalityCombobox, PLACEHOLDER_CLS, COUNTRIES, flagOf } from "@/components/admin/GuestFieldInputs";
import { renderRoomMapCanvas, downloadRoomMapPdf, type RoomMapEntry } from "@/lib/roomMapPdf";
import { openKitchenSheet } from "@/lib/kitchenSheet";
import roomsArrangement from "@/assets/rooms-arrangement_floor-plan.jpg";
import { AutomatedEmailsCard } from "@/components/admin/AutomatedEmailsCard";
import { EmailSnippetsCard, ManualEmailTemplatesCard } from "@/components/admin/ManualEmailTemplatesCard";
import { SentEmailsCard } from "@/components/admin/SentEmailsCard";
import { HonestyBarCard } from "@/components/admin/HonestyBarCard";
import { HousekeepingScheduler } from "@/components/admin/HousekeepingScheduler";
import { PropertyRoomsCard } from "@/components/admin/PropertyRoomsCard";
import { FinancePage } from "@/components/admin/FinancePage";
import { ProductsPage } from "@/components/admin/ProductsPage";
import { ReceiptsTab } from "@/components/admin/ReceiptsTab";
import { getGuestStatus, type GuestStatusKind } from "@/lib/editLock";
import { syncTripCalendar, backfillTripCalendars, forceResyncTripCalendars } from "@/lib/calendarSync";
import { CalendarCheck, AlertTriangle, Euro, TrendingUp, Hourglass, FlaskConical, Users as UsersIcon } from "lucide-react";
import { calculateTransportationCost, getEffectiveTripPrice } from "@/lib/transportationPricing";
import { getDietPricing } from "@/lib/pricing";
import type { TransportationTrip } from "@/types/guest";
import type { Json } from "@/integrations/supabase/types";

const STATUS_BADGE: Record<GuestStatusKind, { label: string; className: string }> = {
  pending: { label: "Pending completion", className: "bg-muted text-foreground border border-border" },
  late_updates: { label: "Late updates", className: "bg-yellow-100 text-yellow-900 border border-yellow-400" },
  finalized: { label: "Finalized", className: "bg-destructive/15 text-destructive border border-destructive/30" },
  finalized_in_progress: { label: "Finalized", className: "bg-muted text-muted-foreground border border-border" },
};

function StatusBadge({ checkIn, statusOverall }: { checkIn: string | null; statusOverall: string }) {
  const info = getGuestStatus(checkIn, statusOverall);
  const cfg = STATUS_BADGE[info.status];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${cfg.className}`}>
      {cfg.label}
    </span>
  );
}

type Profile = {
  user_id: string; first_name: string | null; last_name: string | null;
  full_name: string; email: string;
  check_in_date: string | null; check_out_date: string | null;
  guests_count: number; status_overall: string; submitted_at: string | null;
};

type Room = { user_id: string; booking_id?: string | null; email: string; queen_shared_qty: number; twins_shared_qty: number; queen_ensuite_qty: number; twins_ensuite_qty: number; remarks_roomsetup: string | null; remarks: string | null; status_roomsetup: string };
type Passenger = { id: string; first_name: string; last_name?: string | null; phone: string | null; flight_number: string | null };
type Trip = { id: string; user_id: string; booking_id?: string | null; trip_direction: string; pickup_location: string; dropoff_location: string; trip_date: string; trip_time: string; passengers_count: number; taxi_size: string; price_estimate: string; custom_price: number | null; google_calendar_event_id?: string | null; sync_status?: string | null; last_synced_at?: string | null; sync_error?: string | null; passengers?: Passenger[] };
type FoodPlan = { user_id: string; booking_id?: string | null; selections: any; diet_preference: string | null; status_food: string; diet_config?: any; meal_times?: any; notes_food?: string | null };

type BookingRow = {
  id: string; retreat_name: string; first_name: string | null; last_name: string | null;
  email: string; guest_count: number | null;
  check_in_date: string | null; check_out_date: string | null;
  payment_status: string; invitation_token: string | null; invitation_claimed: boolean;
  user_id: string | null; created_at: string;
  payment_status_override?: string | null;
  total_rental_price?: number | null;
  rental_discount?: number | null;
  rental_discount_reason?: string | null;
  event_type?: string | null;
  catering_expected?: boolean | null;
  client_id?: string | null;
  is_test?: boolean | null;
  check_in_time?: string | null;
  check_out_time?: string | null;
  google_calendar_event_id?: string | null;
  property?: string | null;
};

const EVENT_TYPE_LABEL: Record<string, string> = {
  retreat: "Retreat", wedding: "Wedding", other: "Other", day_retreat: "Day", in_house: "In-house",
};

type Installment = {
  id: string; booking_id: string; label?: string | null; amount_due: number;
  amount_excl_vat?: number | null;
  due_date: string | null; status: string; category?: string | null;
  invoice_file_url?: string | null; invoice_file_name?: string | null;
  payment_link?: string | null;
  is_cash?: boolean;
  moloni_document_id?: number | null;
  invoice_number?: string | null;
  paid_on?: string | null;
  discount_reason?: string | null;
};

const SECTION_TITLES: Record<string, string> = {
  dashboard: "Dashboard",
  bookings: "Bookings",
  guests: "Guests",
  emails: "Emails",
  payments: "Payments",
  catering: "Catering",
  transportation: "Transportation",
  rooms: "Housekeeping",
  finance: "Accounting",
  analytics: "Analytics",
  receipts: "Receipts",
  products: "Products",
  staff: "Staff",
};

const fmtShort = (d: string | null) =>
  d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—";

const fmtMoney = (v: number) =>
  `${v < 0 ? "−" : ""}€${Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

// --- Refonte Bookings (juil. 2026) : drapeaux + avatars pastel -------------
// Anciennes nationalités saisies en gentilé -> pays (pour le drapeau)
const NAT_DEMONYMS: Record<string, string> = {
  belgian: "Belgium", french: "France", portuguese: "Portugal", dutch: "Netherlands",
  german: "Germany", british: "United Kingdom", english: "United Kingdom",
  american: "United States", swiss: "Switzerland", spanish: "Spain", italian: "Italy",
  irish: "Ireland", polish: "Poland", canadian: "Canada", australian: "Australia",
};
function flagForNationality(nat: string | null | undefined): string | null {
  if (!nat) return null;
  const name = NAT_DEMONYMS[nat.trim().toLowerCase()] ?? nat.trim();
  const hit = COUNTRIES.find(([, n]) => n.toLowerCase() === name.toLowerCase());
  return hit ? flagOf(hit[0]) : null;
}
// Pastilles avatar (fond pastel, texte foncé) — déterministe par nom
const AVATAR_TINTS: [string, string][] = [
  ["#EAF6DF", "#35532A"], ["#EDF5FF", "#1D4F96"], ["#FFF2EA", "#8A4A1B"],
  ["#F3EDFF", "#5B3E99"], ["#FFF8E4", "#6F5B15"], ["#FFEAE7", "#A03028"],
];
function avatarTint(label: string): [string, string] {
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
}
function initialsOf(label: string): string {
  const parts = label.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

interface Data {
  profiles: Profile[]; rooms: Room[]; trips: Trip[]; food: FoodPlan[];
  bookings?: BookingRow[];
}

type ResolvedPaymentStatus = "paid_in_full" | "overdue" | "deposit_paid" | "pending";

function deriveStatusFromInstallments(installments: Installment[]): ResolvedPaymentStatus {
  const rentals = installments.filter((i) => (i.category ?? "rental") === "rental");
  if (rentals.length === 0) return "pending";
  const todayIso = todayLisbon();
  const hasOverdue = rentals.some((i) =>
    i.status !== "paid" && i.due_date && i.due_date < todayIso
  );
  if (hasOverdue) return "overdue";
  const allPaid = rentals.every((i) => i.status === "paid");
  if (allPaid) return "paid_in_full";
  const anyPaid = rentals.some((i) => i.status === "paid");
  if (anyPaid) return "deposit_paid";
  return "pending";
}

function resolvePaymentStatus(
  booking: { payment_status_override?: string | null } | null | undefined,
  installments: Installment[]
): ResolvedPaymentStatus {
  const override = booking?.payment_status_override;
  if (override && ["paid_in_full", "overdue", "deposit_paid", "pending"].includes(override)) {
    return override as ResolvedPaymentStatus;
  }
  return deriveStatusFromInstallments(installments);
}

const PAYMENT_BADGE: Record<ResolvedPaymentStatus, { label: string; className: string }> = {
  paid_in_full: { label: "Paid", className: "bg-green-100 text-green-800 border border-green-300" },
  overdue: { label: "Overdue", className: "bg-red-100 text-red-800 border border-red-300" },
  deposit_paid: { label: "Deposit", className: "bg-amber-100 text-amber-900 border border-amber-300" },
  pending: { label: "Pending", className: "bg-muted text-muted-foreground border border-border" },
};

function PaymentBadge({ status, onClick }: { status: ResolvedPaymentStatus; onClick?: (e: React.MouseEvent) => void }) {
  const cfg = PAYMENT_BADGE[status];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${cfg.className} ${onClick ? "hover:opacity-80 cursor-pointer" : ""}`}
    >
      {cfg.label}
    </button>
  );
}

function csvEscape(v: any): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function downloadCSV(filename: string, rows: any[][]) {
  const csv = rows.map((r) => r.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

const AdminContent = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "submitted">("all");
  // Pilules de navigation Bookings : année courante, années suivantes avec
  // bookings, et Past events (demande Geoffroy, 19 août 2026)
  // "auto" = 1re année (courante ou suivante) qui a encore des bookings à venir (10 nov 2026)
  const [yearPill, setYearPill] = useState<string>("auto");
  const [cancelledCollapsed, setCancelledCollapsed] = useState(true);
  const [showTests, setShowTests] = useState(false);
  
  const [createBookingOpen, setCreateBookingOpen] = useState(false);
  const { section } = useParams<{ section?: string }>();
  // "users" est l'ancien nom de l'onglet Guests — on garde la redirection.
  const normalizedSection = section === "users" ? "guests" : section;
  const view = normalizedSection && SECTION_TITLES[normalizedSection] ? normalizedSection : "dashboard";

  // Onglets autorisés (onglet Staff) : si l'onglet demandé n'est pas visible
  // pour cet admin, redirection vers son premier onglet autorisé.
  const { allowed: allowedTabs, loaded: tabsLoaded } = useAllowedTabs();

  // Prénom de l'admin connecté pour le "Olá" (fiche staff, sinon repli).
  const { user: authUser } = useAuth();
  const [adminName, setAdminName] = useState<string | null>(null);
  useEffect(() => {
    const email = authUser?.email?.toLowerCase().trim();
    if (!email) return;
    if (email === "hello@quintamor.com") { setAdminName("Geo"); return; }
    supabase.from("staff_profiles").select("name").eq("email", email).maybeSingle()
      .then(({ data: sp }) => {
        const first = sp?.name?.trim().split(/\s+/)[0];
        setAdminName(first || (email.split("@")[0] ?? null));
      });
  }, [authUser?.email]);

  const [installments, setInstallments] = useState<Installment[]>([]);

  // Multi-lieux (phase 0, 18 nov 2026) : le serveur renvoie TOUT, le filtre par
  // lieu se fait ici, en un seul point — bookings + échéances (par booking_id).
  // Tous les écrans de cette page (dashboard, bookings, catering, guests…)
  // héritent du lieu sélectionné sans autre changement. Le brut reste en ref
  // pour re-filtrer instantanément quand on change de lieu (pas de refetch).
  const [property] = usePropertyFilter();
  const rawRef = useRef<{ data: Data | null; installments: Installment[] }>({ data: null, installments: [] });
  const applyPropertyFilter = (prop: string) => {
    const raw = rawRef.current;
    if (!raw.data) return;
    // Position "All" (P0b) : vue consolidée Grupo OHM, aucun filtre.
    if (prop === "all") {
      setData(raw.data);
      setInstallments(raw.installments);
      return;
    }
    {
      const bookings = (raw.data.bookings || []).filter((b) => bookingProperty(b) === prop);
      const keep = new Set(bookings.map((b) => b.id));
      // Trips, chambres et plans repas ne passent pas tous par data.bookings :
      // on les filtre aussi (booking_id d'abord, repli user_id pour les lignes
      // d'avant le rattachement par booking) — sans ça, Transportation et
      // Housekeeping montraient les données Quinta sur Terra (bug vu par
      // Geoffroy le 18 nov, jour de la phase 0).
      const keepUsers = new Set(bookings.map((b) => b.user_id).filter(Boolean));
      const byBooking = <T extends { booking_id?: string | null; user_id?: string }>(rows: T[] | undefined): T[] =>
        (rows || []).filter((r) => (r.booking_id ? keep.has(r.booking_id) : r.user_id ? keepUsers.has(r.user_id) : true));
      setData({
        ...raw.data,
        bookings,
        trips: byBooking(raw.data.trips),
        rooms: byBooking(raw.data.rooms),
        food: byBooking(raw.data.food),
      });
      setInstallments(raw.installments.filter((i) => keep.has(i.booking_id)));
    }
  };
  // Au changement de lieu : re-filtre instantané depuis le brut, puis reload
  // silencieux (resynchronise les patchs locaux faits depuis le dernier fetch).
  const propertyMounted = useRef(false);
  useEffect(() => {
    if (!propertyMounted.current) { propertyMounted.current = true; return; }
    applyPropertyFilter(property);
    load({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [property]);

  const load = async (opts?: { silent?: boolean }) => {
    const silent = !!opts?.silent;
    if (!silent) setLoading(true);
    const [res, instRes] = await Promise.all([
      supabase.functions.invoke("admin-list-data"),
      supabase.from("payment_installments").select("id,booking_id,label,amount_due,amount_excl_vat,due_date,status,category,invoice_file_url,invoice_file_name,payment_link,is_cash,moloni_document_id,invoice_number,paid_on,discount_reason,processing_since,processing_method"),
    ]);
    if (res.error) {
      toast({ title: "Error", description: res.error.message, variant: "destructive" });
    }
    if (instRes.error) {
      // Jamais silencieux : sinon badges Payment et KPI € affichent 0 sans prévenir
      toast({ title: "Failed to load payments", description: instRes.error.message, variant: "destructive" });
    }
    rawRef.current = {
      data: res.error ? rawRef.current.data : (res.data as Data),
      installments: !instRes.error && instRes.data ? (instRes.data as Installment[]) : rawRef.current.installments,
    };
    applyPropertyFilter(property);
    if (!silent) setLoading(false);
  };


  const patchTrip = (id: string, patch: Partial<Trip>) => {
    setData((d) => d ? { ...d, trips: d.trips.map((t) => t.id === id ? { ...t, ...patch } : t) } : d);
  };

  useEffect(() => { load(); }, []);


  const profileById = useMemo(() => new Map((data?.profiles || []).map((p) => [p.user_id, p])), [data]);
  const guestName = (uid: string) => {
    const p = profileById.get(uid);
    if (!p) return "Unknown";
    return p.full_name || `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.email;
  };

  const todayIso = useMemo(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  }, []);


  // Unified event row: one entry per booking (claimed or manual).
  type EventRow = {
    bookingId: string;
    userId: string | null;
    retreatName: string;
    clientId: string | null;
    isTest: boolean;
    firstName: string | null;
    lastName: string | null;
    email: string;
    checkIn: string | null;
    checkOut: string | null;
    guestsCount: number | null;
    statusOverall: string;
    submittedAt: string | null;
    invitationClaimed: boolean;
    invitationToken: string | null;
    paymentStatusOverride: string | null;
    eventType: string;
    isCancelled: boolean;
  };

  const events: EventRow[] = useMemo(() => {
    const list: EventRow[] = [];
    const seen = new Set<string>();
    for (const b of data?.bookings || []) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      // Tool status (room/food submission state) still comes from the user's profile,
      // but all displayed booking fields (names, email, dates, guest count) MUST be
      // read directly from the booking row — bookings is the single source of truth.
      const p = b.user_id ? profileById.get(b.user_id) : undefined;
      list.push({
        bookingId: b.id,
        userId: b.user_id,
        retreatName: b.retreat_name || "",
        clientId: b.client_id ?? null,
        isTest: !!b.is_test,
        isCancelled: !!(b as any).cancelled_at,
        firstName: b.first_name,
        lastName: b.last_name,
        email: b.email,
        checkIn: b.check_in_date,
        checkOut: b.check_out_date,
        guestsCount: b.guest_count,
        statusOverall: p?.status_overall ?? "draft",
        submittedAt: p?.submitted_at ?? null,
        invitationClaimed: b.invitation_claimed,
        invitationToken: b.invitation_token,
        paymentStatusOverride: b.payment_status_override ?? null,
        eventType: b.event_type ?? "retreat",
      });
    }
    return list;
  }, [data, profileById]);

  const categoryOfEvent = (e: EventRow): "upcoming" | "past" | "live" | "none" => {
    if (!e.checkIn) return "none";
    if (e.checkOut && e.checkOut < todayIso) return "past";
    if (e.checkIn <= todayIso && (e.checkOut ?? todayIso) >= todayIso) return "live";
    if (e.checkIn > todayIso) return "upcoming";
    return "past";
  };

  const filteredEvents = useMemo(() => {
    const s = search.toLowerCase().trim();
    return events.filter((e) => {
      if (!showTests && e.isTest) return false;
      if (statusFilter !== "all" && e.statusOverall !== statusFilter) return false;
      if (!s) return true;
      return (
        (e.firstName || "").toLowerCase().includes(s) ||
        (e.lastName || "").toLowerCase().includes(s) ||
        (e.email || "").toLowerCase().includes(s) ||
        `${e.firstName ?? ""} ${e.lastName ?? ""}`.toLowerCase().includes(s)
      );
    });
  }, [events, search, statusFilter, showTests]);

  const { upcomingEvents, pastEvents, unscheduledEvents, cancelledEvents } = useMemo(() => {
    const upcoming: EventRow[] = [];
    const past: EventRow[] = [];
    const none: EventRow[] = [];
    const cancelled: EventRow[] = [];
    for (const e of filteredEvents) {
      // Bookings annulés : section dédiée en bas de page, hors calendrier/années
      if (e.isCancelled) { cancelled.push(e); continue; }
      const c = categoryOfEvent(e);
      if (c === "past") past.push(e);
      else if (c === "none") none.push(e);
      else upcoming.push(e); // upcoming + live
    }
    upcoming.sort((a, b) => (a.checkIn || "").localeCompare(b.checkIn || ""));
    past.sort((a, b) => (b.checkOut || "").localeCompare(a.checkOut || ""));
    cancelled.sort((a, b) => (b.checkIn || "").localeCompare(a.checkIn || ""));
    return { upcomingEvents: upcoming, pastEvents: past, unscheduledEvents: none, cancelledEvents: cancelled };
  }, [filteredEvents, todayIso]);

  const visibleUpcoming = upcomingEvents;
  const visiblePast = pastEvents;
  const visibleUnscheduled = unscheduledEvents;

  // Événements à venir groupés par année (demande Geoffroy, 3 août 2026)
  const upcomingByYear = useMemo(() => {
    const m = new Map<string, EventRow[]>();
    for (const e of visibleUpcoming) {
      const y = (e.checkIn ?? "").slice(0, 4) || "Undated";
      const a = m.get(y) || [];
      a.push(e);
      m.set(y, a);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [visibleUpcoming]);

  // Pilules : année courante toujours, puis chaque année future avec bookings, puis Past
  const yearPills = useMemo(() => {
    const current = String(new Date().getFullYear());
    const years = new Set<string>([current]);
    for (const [y] of upcomingByYear) {
      if (/^\d{4}$/.test(y) && y >= current) years.add(y);
    }
    return [...years].sort();
  }, [upcomingByYear]);

  // Si la pilule active n'existe plus (recherche qui vide une année), on retombe sur la 1re
  // Par défaut ("auto") : l'année courante si elle a encore des bookings à venir,
  // sinon la première année suivante qui en a (demande Geoffroy, 10 nov 2026).
  const firstPillWithEvents = yearPills.find((y) => upcomingByYear.some(([yy, evs]) => yy === y && evs.length > 0)) ?? yearPills[0];
  const activePill = yearPill === "past" || yearPills.includes(yearPill) ? yearPill : firstPillWithEvents;
  const pillEvents = useMemo(() => {
    if (activePill === "past") return [];
    return upcomingByYear.find(([y]) => y === activePill)?.[1] ?? [];
  }, [upcomingByYear, activePill]);

  // Chevauchements de dates entre séjours à venir / en cours (hors passés) :
  // deux événements se chevauchent si l'un commence avant la fin de l'autre
  // (les back-to-back check-out/check-in le même jour ne comptent pas).
  const overlaps = useMemo(() => {
    // Les bookings annules ne bloquent plus les dates : pas de faux warning
    // entre un annule et son remplacant (25 aout 2026).
    const evs = filteredEvents.filter((e) => !e.isCancelled && e.checkIn && e.checkOut && e.checkOut >= todayIso);
    const pairs: { a: EventRow; b: EventRow }[] = [];
    const ids = new Set<string>();
    for (let i = 0; i < evs.length; i++) {
      for (let j = i + 1; j < evs.length; j++) {
        const a = evs[i], b = evs[j];
        if (a.checkIn! < b.checkOut! && b.checkIn! < a.checkOut!) {
          pairs.push({ a, b });
          ids.add(a.bookingId);
          ids.add(b.bookingId);
        }
      }
    }
    return { pairs, ids };
  }, [filteredEvents, todayIso]);

  const toolStatus = (uid: string | null, bookingId?: string | null) => {
    // booking_id d'abord ; repli user_id UNIQUEMENT pour les lignes legacy sans
    // booking_id — sinon les statuts fuient entre deux séjours du même guest.
    const matchScoped = (r: any) =>
      bookingId
        ? r.booking_id === bookingId || (!r.booking_id && uid && r.user_id === uid)
        : !!uid && r.user_id === uid;
    const matchRoom = matchScoped;
    const matchTrip = matchScoped;
    const matchFood = matchScoped;
    const room = data?.rooms.find(matchRoom);
    const trip = data?.trips.find(matchTrip);
    const food = data?.food.find(matchFood);
    const hasFood = food?.selections && Array.isArray(food.selections) &&
      (food.selections as any[]).some((s: any) => s.fullBoard || s.breakfast || s.lunch || s.dinner);
    return {
      room: room ? (room.status_roomsetup || "draft") : "—",
      trip: trip ? "set" : "—",
      food: hasFood ? (food?.status_food || "draft") : "—",
    };
  };

  const installmentsByBooking = useMemo(() => {
    const m = new Map<string, Installment[]>();
    for (const i of installments) {
      const arr = m.get(i.booking_id) || [];
      arr.push(i);
      m.set(i.booking_id, arr);
    }
    return m;
  }, [installments]);

  const navigateToGuest = (ev: { clientId: string | null; email: string }) => {
    navigate(`/admin/guests?guest=${encodeURIComponent(ev.clientId || (ev.email || "").toLowerCase())}`);
  };

  const navigateToBooking = (bookingId: string) => {
    navigate(`/admin/guest/${bookingId}?bookingId=${bookingId}`);
  };

  const paymentForEvent = (e: EventRow): ResolvedPaymentStatus => {
    const inst = installmentsByBooking.get(e.bookingId) || [];
    return resolvePaymentStatus({ payment_status_override: e.paymentStatusOverride }, inst);
  };

  // Progression de paiement — colonne Payment du tableau. Hors lignes
  // discount (gestes commerciaux) et bar, SAUF les remboursements
  // d'annulation (discount_reason = 'cancellation', montants négatifs payés) :
  // ils réduisent le payé ET le dû, pour montrer le net réellement conservé
  // (cas Lauren O'Donohue, 1er déc 2026 : 2 370 payés − 1 870 remboursés
  // = 500/500, pas 2 370/2 370).
  const paymentProgressFor = (e: EventRow) => {
    const inst = (installmentsByBooking.get(e.bookingId) || []).filter(
      (i) => i.category !== "bar" &&
        (i.category !== "discount" || (i.discount_reason === "cancellation" && i.status === "paid"))
    );
    const total = inst.reduce((s, i) => s + Number(i.amount_due || 0), 0);
    const paid = inst.filter((i) => i.status === "paid").reduce((s, i) => s + Number(i.amount_due || 0), 0);
    return { paid, total };
  };

  // Nationalités des guests (drapeau dans la colonne Guest)
  const [clientNats, setClientNats] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    supabase.from("client_profiles").select("id,email,nationality").then(({ data: d }) => {
      const m = new Map<string, string>();
      for (const p of d ?? []) {
        if (!p.nationality) continue;
        m.set(p.id, p.nationality);
        if (p.email) m.set(p.email.toLowerCase(), p.nationality);
      }
      setClientNats(m);
    });
  }, []);
  const natForEvent = (e: EventRowProps) =>
    (e.clientId && clientNats.get(e.clientId)) || clientNats.get((e.email || "").toLowerCase()) || null;

  const deleteBookingDirect = async (bookingId: string, _label: string) => {
    const ok = confirm(
      "Delete this booking and all its data (rooms, food, transport, payments)?\n\nThe guest's account and other bookings are kept."
    );
    if (!ok) return;
    const res = await supabase.functions.invoke("admin-delete-guest", {
      body: { booking_id: bookingId },
    });
    if (res.error || (res.data && (res.data as any).error)) {
      const msg = (res.data as any)?.error || res.error?.message || "Delete failed";
      toast({ title: "Delete failed", description: String(msg), variant: "destructive" });
      return;
    }
    setData((d) => d ? { ...d, bookings: (d.bookings || []).filter((b) => b.id !== bookingId) } : d);
    toast({ title: "Booking deleted" });
    load({ silent: true });
  };

  const setEventTypeDirect = async (bookingId: string, v: string) => {
    const { error } = await supabase.from("bookings").update({ event_type: v } as any).eq("id", bookingId);
    if (error) {
      toast({ title: "Could not save event type", description: error.message, variant: "destructive" });
      return;
    }
    setData((d) =>
      d ? { ...d, bookings: (d.bookings || []).map((b) => b.id === bookingId ? { ...b, event_type: v } : b) } : d
    );
  };

  const renameBookingDirect = async (
    bookingId: string,
    patch: { first_name?: string | null; last_name?: string | null; retreat_name?: string }
  ) => {
    const { error } = await supabase.from("bookings").update(patch).eq("id", bookingId);
    if (error) {
      toast({ title: "Could not save name", description: error.message, variant: "destructive" });
      return;
    }
    // Le nom d'event alimente le titre Google Calendar
    if (patch.retreat_name !== undefined) {
      supabase.functions.invoke("sync-booking-calendar", { body: { booking_id: bookingId } }).catch(() => {});
    }
    setData((d) =>
      d
        ? {
            ...d,
            bookings: (d.bookings || []).map((b) =>
              b.id === bookingId ? { ...b, ...patch } : b
            ),
          }
        : d
    );
    toast({ title: "Saved" });
  };



    if (tabsLoaded && allowedTabs && !allowedTabs.has(view)) {
    const order = ["dashboard", "bookings", "guests", "emails", "payments", "catering", "transportation", "rooms", "finance", "staff"];
    const first = order.find((t) => allowedTabs.has(t)) ?? "dashboard";
    return <Navigate to={first === "dashboard" ? "/admin" : `/admin/${first}`} replace />;
  }

  if (loading || !data) {
    return (
      <AdminLayout>
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-[#8FC46A]" />
        </div>
      </AdminLayout>
    );
  }

  // Sous-titre contextuel du Dashboard (refonte "Olá" — juillet 2026)
  const dashboardSubtitle = (() => {
    const todayStr = new Date().toLocaleDateString("en-GB", { weekday: "long", month: "long", day: "numeric" });
    const upcoming = (data.bookings || [])
      .filter((b) => !b.is_test && !(b as any).cancelled_at && b.check_in_date && b.check_in_date > todayIso)
      .sort((a, b) => ((a.check_in_date ?? "") < (b.check_in_date ?? "") ? -1 : 1))[0];
    if (!upcoming?.check_in_date) return todayStr;
    const days = Math.round(
      (new Date(`${upcoming.check_in_date}T12:00:00`).getTime() - new Date(`${todayIso}T12:00:00`).getTime()) / 86400000
    );
    const when = days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    return `${todayStr} · next check-in ${when}`;
  })();

  return (
    <AdminLayout>
      <main className="px-4 md:px-6 py-6 max-w-[1400px]">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-5">
          {view === "dashboard" ? (
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Olá{adminName ? `, ${adminName}` : ""} 🌿</h1>
              <div className="text-sm text-muted-foreground mt-0.5">{dashboardSubtitle}</div>
            </div>
          ) : (
            <h1 className="text-xl font-semibold">{SECTION_TITLES[view]}</h1>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setCreateBookingOpen(true)}>
              <Plus className="w-4 h-4 mr-1" />New booking
            </Button>
            <Button size="sm" variant="outline" onClick={() => load()}><RefreshCw className="w-4 h-4 mr-1" />Refresh</Button>
          </div>
        </div>

        {view === "dashboard" && (
          <DashboardView
            data={data}
            installments={installments}
            events={events}
            categoryOf={categoryOfEvent}
            todayIso={todayIso}
            onOpen={navigateToBooking}
          />
        )}

        {view === "guests" && (
          <GuestsView bookings={data.bookings || []} installments={installments} onOpen={navigateToBooking} onReload={() => load({ silent: true })} />
        )}

        {view === "catering" && (
          <CateringView bookings={(data.bookings || []).filter((b) => !b.is_test && !(b as any).cancelled_at)} food={data.food || []} todayIso={todayIso} onOpen={navigateToBooking} />
        )}

        {view === "bookings" && (
          <div>
            <div className="flex flex-wrap gap-2 mb-3">
              <Input placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="border border-border rounded-md px-3 py-2 text-sm bg-background">
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="submitted">Submitted</option>
              </select>
              <Button
                size="sm"
                variant={showTests ? "default" : "outline"}
                onClick={() => setShowTests((v) => !v)}
                title="Show or hide test bookings"
              >
                <FlaskConical className="w-4 h-4 mr-1" />
                {showTests ? "Hide tests" : "Show tests"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => downloadCSV("guests.csv", [
                ["First name","Last name","Email","Check-in","Check-out","Guests","Room","Food","Transport","Status","Submitted at","Claimed"],
                ...filteredEvents.map((e) => {
                  const ts = toolStatus(e.userId, e.bookingId);
                  return [e.firstName||"", e.lastName||"", e.email, e.checkIn||"", e.checkOut||"", e.guestsCount ?? "", ts.room, ts.food, ts.trip, e.statusOverall, e.submittedAt||"", e.invitationClaimed ? "yes" : "no"];
                }),
              ])}><Download className="w-4 h-4 mr-1" />CSV</Button>
            </div>

            {overlaps.pairs.length > 0 && (
              <div className="mb-4 rounded-xl border border-[#F36F63]/50 bg-[#FFEAE7]/70 px-4 py-3 text-sm space-y-1">
                <div className="font-semibold text-[#A03028] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Overlapping stays
                </div>
                {overlaps.pairs.map(({ a, b }, i) => (
                  <div key={i} className="text-[13px] text-[#7a2a23]">
                    <button type="button" className="font-medium hover:underline" onClick={() => navigateToBooking(a.bookingId)}>{a.retreatName || a.email}</button>
                    {" "}({fmtShort(a.checkIn)} → {fmtShort(a.checkOut)}) overlaps{" "}
                    <button type="button" className="font-medium hover:underline" onClick={() => navigateToBooking(b.bookingId)}>{b.retreatName || b.email}</button>
                    {" "}({fmtShort(b.checkIn)} → {fmtShort(b.checkOut)})
                  </div>
                ))}
              </div>
            )}

            {/* Pilules années + Past events */}
            <div className="flex flex-wrap items-center gap-2 mb-4">
              {yearPills.map((y) => {
                const count = upcomingByYear.find(([yy]) => yy === y)?.[1].length ?? 0;
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setYearPill(y)}
                    className={`px-3.5 py-1.5 rounded-full text-sm border transition-colors ${
                      activePill === y
                        ? "bg-primary text-primary-foreground border-primary font-medium"
                        : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-primary/40"
                    }`}
                  >
                    {y} <span className="opacity-70">({count})</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setYearPill("past")}
                className={`px-3.5 py-1.5 rounded-full text-sm border transition-colors ${
                  activePill === "past"
                    ? "bg-primary text-primary-foreground border-primary font-medium"
                    : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-primary/40"
                }`}
              >
                Past events <span className="opacity-70">({visiblePast.length})</span>
              </button>
            </div>

            {activePill !== "past" && (
              <section className="mb-6">
                {pillEvents.length === 0 ? (
                  <div className="border border-border rounded-lg bg-card p-6 text-sm text-muted-foreground text-center">No events in {activePill}.</div>
                ) : (
                  <EventTable
                    events={pillEvents}
                    toolStatus={toolStatus}
                    categoryOf={categoryOfEvent}
                    paymentForEvent={paymentForEvent}
                    paymentProgress={paymentProgressFor}
                    natFor={natForEvent}
                    todayIso={todayIso}
                    overlapIds={overlaps.ids}
                    onRowClick={(bookingId) => navigateToBooking(bookingId)}
                    onOpenGuest={navigateToGuest}
                    onDeleteBooking={deleteBookingDirect}
                    onRenameBooking={renameBookingDirect}
                    onSetEventType={setEventTypeDirect}
                    showLive
                  />
                )}
              </section>
            )}

            {activePill === "past" && (
              <section className="mb-6">
                {visiblePast.length === 0 ? (
                  <div className="border border-border rounded-lg bg-card p-6 text-sm text-muted-foreground text-center">No past events.</div>
                ) : (
                  <EventTable
                    events={visiblePast}
                    toolStatus={toolStatus}
                    categoryOf={categoryOfEvent}
                    paymentForEvent={paymentForEvent}
                    paymentProgress={paymentProgressFor}
                    natFor={natForEvent}
                    todayIso={todayIso}
                    onRowClick={(bookingId) => navigateToBooking(bookingId)}
                    onOpenGuest={navigateToGuest}
                    onDeleteBooking={deleteBookingDirect}
                    onRenameBooking={renameBookingDirect}
                    onSetEventType={setEventTypeDirect}
                  />
                )}
              </section>
            )}

            {visibleUnscheduled.length > 0 && (
              <section className="mb-6">
                <h2 className="text-base font-medium mb-2">No dates set <span className="text-muted-foreground text-sm font-normal">({visibleUnscheduled.length})</span></h2>
                <EventTable
                  events={visibleUnscheduled}
                  toolStatus={toolStatus}
                  categoryOf={categoryOfEvent}
                  paymentForEvent={paymentForEvent}
                  paymentProgress={paymentProgressFor}
                  natFor={natForEvent}
                  todayIso={todayIso}
                  onRowClick={(bookingId) => navigateToBooking(bookingId)}
                  onOpenGuest={navigateToGuest}
                  onDeleteBooking={deleteBookingDirect}
                    onRenameBooking={renameBookingDirect}
                    onSetEventType={setEventTypeDirect}
                />
              </section>
            )}

            {/* Bookings annulés — section repliée en bas de page */}
            {cancelledEvents.length > 0 && (
              <section className="mb-6">
                <button
                  type="button"
                  onClick={() => setCancelledCollapsed((v) => !v)}
                  className="flex items-center gap-1 text-base font-medium mb-2 hover:underline text-muted-foreground"
                >
                  {cancelledCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  Cancelled bookings <span className="text-sm font-normal">({cancelledEvents.length})</span>
                </button>
                {!cancelledCollapsed && (
                  <div className="opacity-70">
                    <EventTable
                      events={cancelledEvents}
                      toolStatus={toolStatus}
                      categoryOf={categoryOfEvent}
                      paymentForEvent={paymentForEvent}
                      paymentProgress={paymentProgressFor}
                      natFor={natForEvent}
                      todayIso={todayIso}
                      onRowClick={(bookingId) => navigateToBooking(bookingId)}
                      onOpenGuest={navigateToGuest}
                      onDeleteBooking={deleteBookingDirect}
                      onRenameBooking={renameBookingDirect}
                      onSetEventType={setEventTypeDirect}
                    />
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {view === "payments" && (
          <div className="space-y-4">
            <HonestyBarCard />
            {/* Les rappels automatiques vivent désormais dans l'onglet Emails
                (règles "Payment reminder" / "Payment follow-up"). */}
            <PaymentsPage
              bookings={data.bookings || []}
              installments={installments}
              onReload={() => load({ silent: true })}
              onOpen={navigateToBooking}
            />
          </div>
        )}

        {view === "transportation" && (
          <TransportView data={data} guestName={guestName} onTripPatched={patchTrip} onReload={() => load({ silent: true })} onInvalidateTransport={(bookingId, userId) => Promise.all([
            queryClient.invalidateQueries({ queryKey: ['transportation_trips', bookingId ?? userId] }),
            queryClient.invalidateQueries({ queryKey: ['booking_summary', bookingId ?? userId] }),
            queryClient.invalidateQueries({ queryKey: ['guest_overview', bookingId ?? userId] }),
            queryClient.invalidateQueries({ queryKey: ['booking_totals', bookingId ?? userId] }),
          ]).then(() => undefined)} />
        )}

        {view === "rooms" && <RoomsView data={data} onOpen={navigateToBooking} />}

        {view === "emails" && <EmailsView />}

        {view === "staff" && <StaffPage />}

        {view === "products" && <ProductsPage />}

        {(view === "finance" || view === "analytics") && (
          <FinancePage
            mode={view === "analytics" ? "analytics" : "accounting"}
            bookings={(data.bookings || []).map((b) => ({
              id: b.id,
              name: b.retreat_name || `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim() || b.email,
              check_in_date: b.check_in_date,
              check_out_date: b.check_out_date,
              event_type: b.event_type ?? null,
              is_test: !!b.is_test,
              cancelled_at: (b as any).cancelled_at ?? null,
              rental_discount: b.rental_discount ?? null,
              rental_discount_reason: (b as any).rental_discount_reason ?? null,
            }))}
            installments={installments}
          />
        )}

        {view === "receipts" && <ReceiptsTab />}
      </main>

      <CreateBookingDialog
        open={createBookingOpen}
        onOpenChange={setCreateBookingOpen}
        onCreated={load}
      />
    </AdminLayout>
  );
};

// ------------------------------------------------------- Booking calendar
// Vue mensuelle maison : une barre par booking (nom de l'événement), couleurs
// par type, clic → fiche booking. Reflète la table bookings (source de vérité).
// Barres du calendrier — pastels avec texte foncé (refonte light & vibrant)
const EVENT_TYPE_COLOR: Record<string, { bg: string; ink: string }> = {
  retreat: { bg: "#CAE8BD", ink: "#35532A" },
  wedding: { bg: "#A8CBF7", ink: "#1D4F96" },
  other: { bg: "#F6C69B", ink: "#8A4A1B" },
  day_retreat: { bg: "#F3E0A2", ink: "#6F5B15" },
  in_house: { bg: "#F7CADB", ink: "#86335B" },
};

function BookingCalendar({ bookings, todayIso, onOpen }: {
  bookings: BookingRow[];
  todayIso: string;
  onOpen: (bookingId: string) => void;
}) {
  const [month, setMonth] = useState(() => todayIso.slice(0, 7)); // "YYYY-MM"
  const [yy, mm] = month.split("-").map(Number);

  const shift = (delta: number) => {
    const d = new Date(yy, mm - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // Semaines du mois (lundi → dimanche), avec débordement sur les mois voisins.
  const weeks = useMemo(() => {
    const first = new Date(yy, mm - 1, 1);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    const out: Date[][] = [];
    const cur = new Date(start);
    do {
      const week: Date[] = [];
      for (let i = 0; i < 7; i++) { week.push(new Date(cur)); cur.setDate(cur.getDate() + 1); }
      out.push(week);
    } while (cur.getMonth() === mm - 1 && cur.getFullYear() === yy);
    return out;
  }, [yy, mm]);

  const monthLabel = new Date(yy, mm - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  const eventName = (b: BookingRow) =>
    b.retreat_name || `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim() || b.email;

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <div className="font-medium text-sm">Booking calendar</div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => shift(-1)} className="w-7 h-7 rounded-md border border-border hover:bg-muted flex items-center justify-center" aria-label="Previous month"><ChevronLeft className="w-4 h-4" /></button>
          <span className="text-sm font-medium w-36 text-center">{monthLabel}</span>
          <button type="button" onClick={() => shift(1)} className="w-7 h-7 rounded-md border border-border hover:bg-muted flex items-center justify-center" aria-label="Next month"><ChevronRight className="w-4 h-4" /></button>
          <button type="button" onClick={() => setMonth(todayIso.slice(0, 7))} className="ml-1 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted">Today</button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-[11px] uppercase tracking-wide text-muted-foreground mb-1">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="px-1.5">{d}</div>)}
      </div>
      <div className="space-y-px">
        {weeks.map((week, wi) => {
          const wStart = iso(week[0]);
          const wEnd = iso(week[6]);
          // Segments des bookings qui touchent cette semaine (check-out inclus).
          type Seg = { b: BookingRow; s: number; e: number; startsHere: boolean; lane: number };
          const segs: Seg[] = [];
          for (const b of bookings) {
            if (!b.check_in_date || !b.check_out_date) continue;
            if (b.check_in_date > wEnd || b.check_out_date < wStart) continue;
            const s = b.check_in_date <= wStart ? 0 : week.findIndex((d) => iso(d) === b.check_in_date);
            const e = b.check_out_date >= wEnd ? 6 : week.findIndex((d) => iso(d) === b.check_out_date);
            if (s === -1 || e === -1) continue;
            segs.push({ b, s, e, startsHere: b.check_in_date >= wStart, lane: 0 });
          }
          segs.sort((a, b) => a.s - b.s || b.e - a.e);
          const laneEnds: number[] = [];
          for (const seg of segs) {
            let lane = laneEnds.findIndex((end) => end < seg.s);
            if (lane === -1) { lane = laneEnds.length; laneEnds.push(seg.e); }
            else laneEnds[lane] = seg.e;
            seg.lane = lane;
          }
          const lanes = Math.min(3, Math.max(1, laneEnds.length));
          return (
            <div key={wi} className="relative">
              <div className="grid grid-cols-7 gap-px">
                {week.map((d, di) => {
                  const inMonth = d.getMonth() === mm - 1;
                  const isToday = iso(d) === todayIso;
                  return (
                    <div key={di} className={`rounded-sm px-1.5 pt-1 ${inMonth ? "bg-muted/40" : "bg-muted/10"}`} style={{ height: `${26 + lanes * 24}px` }}>
                      <span className={`inline-flex items-center justify-center text-[11px] w-5 h-5 rounded-full ${isToday ? "bg-primary text-primary-foreground font-semibold" : inMonth ? "text-foreground" : "text-muted-foreground/50"}`}>
                        {d.getDate()}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="absolute left-0 right-0 top-[26px] grid grid-cols-7 gap-px pointer-events-none">
                {segs.filter((seg) => seg.lane < 3).map((seg) => (
                  <button
                    key={seg.b.id + wi}
                    type="button"
                    onClick={() => onOpen(seg.b.id)}
                    title={`${eventName(seg.b)} · ${seg.b.check_in_date?.split("-").reverse().join("/")} → ${seg.b.check_out_date?.split("-").reverse().join("/")}`}
                    className="pointer-events-auto text-left text-[11px] leading-none font-medium px-1.5 h-[20px] flex items-center truncate hover:opacity-85"
                    style={{
                      gridColumn: `${seg.s + 1} / ${seg.e + 2}`,
                      gridRow: 1,
                      marginTop: `${seg.lane * 24}px`,
                      background: (EVENT_TYPE_COLOR[seg.b.event_type ?? "retreat"] ?? EVENT_TYPE_COLOR.retreat).bg,
                      color: (EVENT_TYPE_COLOR[seg.b.event_type ?? "retreat"] ?? EVENT_TYPE_COLOR.retreat).ink,
                      borderRadius: seg.startsHere && (seg.b.check_out_date! <= wEnd) ? "6px" : seg.startsHere ? "6px 2px 2px 6px" : (seg.b.check_out_date! <= wEnd) ? "2px 6px 6px 2px" : "2px",
                    }}
                  >
                    <span className="truncate">{(seg.startsHere || seg.s === 0) ? eventName(seg.b) : ""}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 mt-3 text-[11px] text-muted-foreground flex-wrap">
        {Object.entries(EVENT_TYPE_COLOR).map(([k, c]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: c.bg, border: `1px solid ${c.ink}33` }} />
            {EVENT_TYPE_LABEL[k]}
          </span>
        ))}
        <a
          className="ml-auto underline hover:text-foreground"
          href="https://calendar.google.com/calendar/u/1?cid=Y18yNGY1NmEwZTgxYjY4OWVkMjk0MDU0NjdiZDJjMWRhZDg2ZTA0MWE5NWVlNWEyNGExMTU2YjE0ZWRlZWNiMzA0QGdyb3VwLmNhbGVuZGFyLmdvb2dsZS5jb20"
          target="_blank" rel="noreferrer"
        >
          Open in Google Calendar
        </a>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Dashboard
/**
 * Widget « My tasks » (25 nov 2026, demande Geoffroy) : l'aperçu personnel du
 * task tracker sur le Dashboard — tâches ouvertes de l'admin connecté
 * (assignées à sa fiche staff par email, ou créées par lui et non assignées),
 * overdue en rouge, lien vers l'onglet Tasks. Données autonomes (léger).
 */
function MyTasksCard({ todayIso, className = "" }: { todayIso: string; className?: string }) {
  const { user } = useAuth();
  const myEmail = (user?.email ?? "").normalize("NFC").toLowerCase().trim();
  const [tasks, setTasks] = useState<{ id: string; title: string; due_date: string | null; priority: string; status: string }[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [t, s] = await Promise.all([
        supabase.from("admin_tasks").select("id,title,due_date,priority,status,assignee_id,created_by").neq("status", "done")
          .is("parent_id", null)
          .order("due_date", { ascending: true, nullsFirst: false }).limit(200),
        supabase.from("staff_profiles").select("id,email"),
      ]);
      if (cancelled) return;
      const myIds = new Set(((s.data ?? []) as { id: string; email: string | null }[])
        .filter((r) => (r.email ?? "").toLowerCase().trim() === myEmail).map((r) => r.id));
      const mine = ((t.data ?? []) as (typeof tasks[number] & { assignee_id: string | null; created_by: string | null })[])
        .filter((r) => (r.assignee_id && myIds.has(r.assignee_id)) || (!r.assignee_id && (r.created_by ?? "").toLowerCase() === myEmail));
      setTasks(mine);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [myEmail]);
  if (!loaded) return null;
  const overdue = tasks.filter((t) => t.due_date && t.due_date < todayIso).length;
  return (
    <section className={`rounded-2xl bg-card p-4 shadow-sm border border-border/60 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-muted-foreground">My tasks</div>
        <a href="/admin/tasks" className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline">
          Open Tasks →
        </a>
      </div>
      <div className="flex items-baseline gap-2 mt-1.5 flex-wrap">
        <div className="text-2xl font-bold tracking-tight">{tasks.length}</div>
        <span className="text-xs text-muted-foreground">open</span>
        {overdue > 0 && <span className="text-xs font-semibold text-destructive">{overdue} overdue</span>}
      </div>
      {tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground italic mt-2">Nothing on your plate. 🎉</p>
      ) : (
        <div className="mt-2 divide-y divide-border/60">
          {tasks.slice(0, 5).map((t) => {
            const late = t.due_date && t.due_date < todayIso;
            return (
              <div key={t.id} className="py-1.5 flex items-baseline gap-2 text-sm">
                <span className={`truncate flex-1 ${t.status === "in_progress" ? "font-medium" : ""}`}>{t.title}</span>
                {t.priority === "high" && <span className="text-[10px] font-bold text-[#C84B3F]">HIGH</span>}
                {t.due_date && (
                  <span className={`text-xs whitespace-nowrap ${late ? "text-destructive font-semibold" : "text-muted-foreground"}`}>
                    {new Date(`${t.due_date}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                  </span>
                )}
              </div>
            );
          })}
          {tasks.length > 5 && <div className="pt-1.5 text-xs text-muted-foreground">+ {tasks.length - 5} more</div>}
        </div>
      )}
    </section>
  );
}

/**
 * Camembert des types d'événements (23 nov 2026) — SVG maison, pattern
 * DashboardCharts. Interactif : hover sur une part (ou la légende) → la part
 * s'écarte et le centre affiche le détail ; sinon le centre = total.
 * Couleurs = variables CSS --evt-* (palette light/dark validée dataviz,
 * ordre des parts FIXE), 2px d'écart entre les parts (stroke = fond carte).
 */
function EventsDonut({ rows, total }: {
  rows: { type: string; label: string; css: string; count: number }[];
  total: number;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const R = 72, r = 45, C = 80;
  const visible = rows.filter((s) => s.count > 0);
  let angle = -Math.PI / 2;
  const slices = visible.map((s) => {
    const frac = s.count / total;
    const a0 = angle, a1 = angle + frac * 2 * Math.PI;
    angle = a1;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const pt = (a: number, rad: number) => `${C + rad * Math.cos(a)} ${C + rad * Math.sin(a)}`;
    const d = `M ${pt(a0, R)} A ${R} ${R} 0 ${large} 1 ${pt(a1, R)} L ${pt(a1, r)} A ${r} ${r} 0 ${large} 0 ${pt(a0, r)} Z`;
    return { ...s, d, mid: (a0 + a1) / 2, frac };
  });
  const active = slices.find((s) => s.type === hover) ?? null;
  const ring = (R + r) / 2;
  return (
    <svg viewBox="0 0 160 160" className="w-[168px] h-[168px] shrink-0" role="img"
      aria-label={visible.map((s) => `${s.label}: ${s.count}`).join(", ")}>
      {slices.length === 1 ? (
        // Une seule part : un anneau plein (l'arc dégénère à 360°).
        <circle cx={C} cy={C} r={ring} fill="none" stroke={slices[0].css} strokeWidth={R - r}
          onMouseEnter={() => setHover(slices[0].type)} onMouseLeave={() => setHover(null)} />
      ) : (
        slices.map((s) => (
          <path
            key={s.type}
            d={s.d}
            fill={s.css}
            stroke="hsl(var(--card))"
            strokeWidth={2}
            transform={hover === s.type ? `translate(${3 * Math.cos(s.mid)} ${3 * Math.sin(s.mid)})` : undefined}
            style={{ transition: "transform 150ms ease" }}
            onMouseEnter={() => setHover(s.type)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${s.label}: ${s.count} (${Math.round(s.frac * 100)}%)`}</title>
          </path>
        ))
      )}
      <text x={C} y={active ? C - 4 : C - 2} textAnchor="middle"
        className="fill-foreground" style={{ font: "700 26px Inter, sans-serif" }}>
        {active ? active.count : total}
      </text>
      <text x={C} y={C + 16} textAnchor="middle"
        className="fill-muted-foreground" style={{ font: "500 10px Inter, sans-serif" }}>
        {active ? `${active.label.toLowerCase()} · ${Math.round(active.frac * 100)}%` : `event${total === 1 ? "" : "s"}`}
      </text>
    </svg>
  );
}

function DashboardView({
  data, installments, events, categoryOf, todayIso, onOpen,
}: {
  data: Data;
  installments: Installment[];
  events: { bookingId: string; firstName: string | null; lastName: string | null; email: string; checkIn: string | null; checkOut: string | null; guestsCount: number | null }[];
  categoryOf: (e: any) => "upcoming" | "past" | "live" | "none";
  todayIso: string;
  onOpen: (bookingId: string) => void;
}) {
  // Mode test : les bookings marqués is_test n'entrent dans AUCUNE stat du dashboard.
  // Les bookings ANNULÉS sortent de l'occupation/du calendrier, mais leur argent
  // ENCAISSÉ reste au P&L (non remboursé) — seules leurs échéances impayées disparaissent.
  const bookings = useMemo(() => (data.bookings || []).filter((b) => !b.is_test && !(b as any).cancelled_at), [data]);
  const bookingById = useMemo(() => new Map(bookings.map((b) => [b.id, b])), [bookings]);
  const finBookingById = useMemo(
    () => new Map((data.bookings || []).filter((b) => !b.is_test).map((b) => [b.id, b])),
    [data],
  );
  // Une échéance compte dans les chiffres si son booking est actif, ou si elle
  // est PAYÉE sur un booking annulé (revenu conservé).
  const countsForMoney = (i: Installment) => {
    const b = finBookingById.get(i.booking_id);
    if (!b) return false;
    return !(b as any).cancelled_at || i.status === "paid";
  };
  const years = useMemo(() => {
    const ys = new Set<string>();
    for (const b of bookings) if (b.check_in_date) ys.add(b.check_in_date.slice(0, 4));
    return [...ys].sort();
  }, [bookings]);
  const currentYear = todayIso.slice(0, 4);
  const [year, setYear] = useState(currentYear);
  useEffect(() => {
    if (years.length && !years.includes(year)) setYear(years.includes(currentYear) ? currentYear : years[years.length - 1]);
  }, [years, year, currentYear]);

  const eventName = (bookingId: string) => {
    const b = bookingById.get(bookingId);
    if (!b) return "Unknown";
    return b.retreat_name || `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim() || b.email;
  };

  // Répartition des nationalités (la data préférée de l'investisseur) :
  // un point par booking de l'année, nationalité lue sur la fiche guest.
  const [natProfiles, setNatProfiles] = useState<{ id: string; email: string; nationality: string | null }[]>([]);
  useEffect(() => {
    supabase.from("client_profiles").select("id,email,nationality")
      .then(({ data: d }) => setNatProfiles(d ?? []));
  }, []);
  const nationalityStats = useMemo(() => {
    // Anciennes valeurs saisies en gentilé -> pays (pour le drapeau et l'agrégat)
    const DEMONYMS: Record<string, string> = {
      belgian: "Belgium", french: "France", portuguese: "Portugal", dutch: "Netherlands",
      german: "Germany", british: "United Kingdom", english: "United Kingdom",
      american: "United States", swiss: "Switzerland", spanish: "Spain", italian: "Italy",
      irish: "Ireland", polish: "Poland", canadian: "Canada", australian: "Australia",
    };
    const byId = new Map(natProfiles.map((p) => [p.id, p]));
    const byEmail = new Map(natProfiles.map((p) => [(p.email || "").toLowerCase(), p]));
    const counts = new Map<string, number>();
    let total = 0;
    for (const b of bookings) {
      if (!(b.check_in_date || "").startsWith(year)) continue;
      // Les bookings "internal+" sont de VRAIS clients (gérés sans guest area) :
      // ils comptent dans les stats — l'exclusion internal+ ne vaut que pour les emails.
      const prof = (b.client_id && byId.get(b.client_id)) || byEmail.get((b.email || "").toLowerCase());
      let nat = (prof?.nationality || "").trim();
      if (nat) nat = DEMONYMS[nat.toLowerCase()] ?? nat;
      const key = nat || "Unknown";
      counts.set(key, (counts.get(key) ?? 0) + 1);
      total++;
    }
    const rows = [...counts.entries()].sort((a, b2) => {
      if (a[0] === "Unknown") return 1;
      if (b2[0] === "Unknown") return -1;
      return b2[1] - a[1];
    });
    return { rows, total };
  }, [natProfiles, bookings, year]);
  const flagFor = (name: string) => {
    const hit = COUNTRIES.find(([, n]) => n.toLowerCase() === name.toLowerCase());
    return hit ? flagOf(hit[0]) : null;
  };

  const kpis = useMemo(() => {
    const thisYear = installments.filter((i) =>
      countsForMoney(i) && (finBookingById.get(i.booking_id)?.check_in_date || "").startsWith(year)
    );
    const contracted = thisYear.reduce((s, i) => s + Number(i.amount_due || 0), 0);
    // Même règle que la carte "Revenue vs target" : HT manquant estimé
    // (13 % catering, 23 % ailleurs) pour que les deux chiffres concordent.
    const contractedHt = thisYear.reduce((s, i) =>
      s + (i.amount_excl_vat != null
        ? Number(i.amount_excl_vat)
        : Number(i.amount_due || 0) / (i.category === "catering" ? 1.13 : 1.23)), 0);
    const collected = thisYear.filter((i) => i.status === "paid").reduce((s, i) => s + Number(i.amount_due || 0), 0);
    // Overdue (15 sept 2026, demande Geoffroy) : le chiffre principal est
    // scopé à l'année affichée (année de check-in du booking, comme le reste
    // du dashboard) ; le total TOUTES années reste visible en sous-ligne —
    // une échéance en retard reste due quelle que soit l'année.
    // Outstanding : scoped à l'année affichée (thisYear).
    const real = installments.filter((i) => bookingById.has(i.booking_id));
    const overdueAll = real.filter((i) => i.status !== "paid" && i.due_date && i.due_date < todayIso);
    const overdueAllTotal = overdueAll.reduce((s, i) => s + Number(i.amount_due || 0), 0);
    const overdueYear = overdueAll.filter((i) =>
      (finBookingById.get(i.booking_id)?.check_in_date || "").startsWith(year));
    const overdueTotal = overdueYear.reduce((s, i) => s + Number(i.amount_due || 0), 0);
    const outstanding = thisYear.filter((i) => i.status !== "paid").reduce((s, i) => s + Number(i.amount_due || 0), 0);
    // Ventilation rental / catering / extras&bar / service credits (demande
    // Geoffroy, 23 nov 2026) : le rental est connu longtemps à l'avance, le
    // catering dépend des participants. EN HT (même règle d'estimation que
    // contractedHt). Les discounts (service credits, annulations) sont une
    // ligne À PART — fondus dans « Other » ils rendaient le net négatif.
    const instHt = (i: Installment) => i.amount_excl_vat != null
      ? Number(i.amount_excl_vat)
      : Number(i.amount_due || 0) / (i.category === "catering" ? 1.13 : 1.23);
    // Discounts dissociés par raison (1er déc 2026, cas Yuna/Lauren) :
    // discount_reason='cancellation' = remboursement partiel d'annulation,
    // le reste = service credits (gestes post-séjour pour un manquement).
    const byCat = { rental: 0, catering: 0, extrabar: 0, discount: 0, cancellation: 0 };
    for (const i of thisYear) {
      const c = i.category === "catering" ? "catering"
        : i.category === "discount" ? (i.discount_reason === "cancellation" ? "cancellation" : "discount")
        : (i.category === "rental" || !i.category) ? "rental" : "extrabar";
      byCat[c] += instHt(i);
    }

    return {
      contracted, contractedHt, collected, overdueTotal, outstanding,
      byCat,
      overdueCount: overdueYear.length,
      overdueAllTotal, overdueAllCount: overdueAll.length,
    };
  }, [installments, bookingById, finBookingById, todayIso, year]);

  // Prochains paiements attendus (carte dashboard — refonte juil. 2026)
  const nextPayments = useMemo(() =>
    installments
      .filter((i) => i.status !== "paid" && i.due_date && i.category !== "discount" && bookingById.has(i.booking_id))
      .sort((a, b) => ((a.due_date ?? "") < (b.due_date ?? "") ? -1 : 1))
      .slice(0, 5),
  [installments, bookingById]);

  const charts = useMemo(() => {
    const rev = Array.from({ length: 12 }, () => ({ rental: 0, catering: 0, extra: 0, bar: 0, collected: 0 }));
    for (const i of installments) {
      if (!countsForMoney(i)) continue;
      const ci = finBookingById.get(i.booking_id)?.check_in_date || "";
      if (!ci.startsWith(year)) continue;
      const m = Number(ci.slice(5, 7)) - 1;
      if (m < 0 || m > 11) continue;
      const cat = i.category === "catering" ? "catering" : i.category === "extra" ? "extra" : i.category === "bar" ? "bar" : "rental";
      const amount = Number(i.amount_due || 0);
      rev[m][cat] += amount;
      if (i.status === "paid") rev[m].collected += amount;
    }
    const yNum = Number(year);
    const occupied: Set<string>[] = Array.from({ length: 12 }, () => new Set());
    for (const b of bookings) {
      if (!b.check_in_date || !b.check_out_date) continue;
      const d = new Date(`${b.check_in_date}T12:00:00`);
      const end = new Date(`${b.check_out_date}T12:00:00`);
      while (d < end) {
        if (d.getFullYear() === yNum) occupied[d.getMonth()].add(localIsoDay(d));
        d.setDate(d.getDate() + 1);
        if (d.getFullYear() > yNum) break;
      }
    }
    const occ = occupied.map((s, m) => ({ nights: s.size, days: new Date(yNum, m + 1, 0).getDate() }));
    return { rev, occ };
  }, [installments, bookings, finBookingById, year]);

  // Objectifs P&L + saison d'exploitation — PAR LIEU depuis P3 (19 nov 2026) :
  // app_settings 'targets' = Quinta (clé historique), 'targets_terra' = Terra.
  // Vue All = somme champ à champ (saison = celle de la Quinta). Éditables
  // directement dans la carte « Revenue vs target » (demande Geoffroy).
  type TargetsYear = { net_revenue?: number; rental?: number; catering?: number; extras?: number; season_start?: string; season_end?: string };
  type TargetsCfg = Record<string, TargetsYear>;
  const [propertyFilter] = usePropertyFilter();
  const [targetsByProp, setTargetsByProp] = useState<{ quinta: TargetsCfg | null; terra: TargetsCfg | null }>({ quinta: null, terra: null });
  useEffect(() => {
    supabase.from("app_settings").select("key,value").in("key", ["targets", "targets_terra"])
      .then(({ data }) => {
        const m: { quinta: TargetsCfg | null; terra: TargetsCfg | null } = { quinta: null, terra: null };
        for (const row of data ?? []) {
          if (row.key === "targets") m.quinta = (row.value as TargetsCfg) ?? null;
          if (row.key === "targets_terra") m.terra = (row.value as TargetsCfg) ?? null;
        }
        setTargetsByProp(m);
      });
  }, []);
  const targets = useMemo<TargetsCfg | null>(() => {
    if (propertyFilter === "quinta") return targetsByProp.quinta;
    if (propertyFilter === "terra") return targetsByProp.terra;
    const q = targetsByProp.quinta, t = targetsByProp.terra;
    if (!t) return q;
    if (!q) return t;
    const out: TargetsCfg = {};
    for (const y of new Set([...Object.keys(q), ...Object.keys(t)])) {
      const a = q[y] ?? {}, b = t[y] ?? {};
      out[y] = {
        ...a,
        net_revenue: ((a.net_revenue ?? 0) + (b.net_revenue ?? 0)) || undefined,
        rental: ((a.rental ?? 0) + (b.rental ?? 0)) || undefined,
        catering: ((a.catering ?? 0) + (b.catering ?? 0)) || undefined,
        extras: ((a.extras ?? 0) + (b.extras ?? 0)) || undefined,
      };
    }
    return out;
  }, [targetsByProp, propertyFilter]);

  // Édition inline des objectifs de l'année courante (lieu précis uniquement —
  // la vue All est une somme, elle ne s'édite pas).
  const [editingTargets, setEditingTargets] = useState(false);
  const [targetsDraft, setTargetsDraft] = useState({ net_revenue: "", rental: "", catering: "", extras: "" });
  const [savingTargets, setSavingTargets] = useState(false);
  const openTargetsEditor = () => {
    const cfg = targets?.[year] ?? {};
    setTargetsDraft({
      net_revenue: cfg.net_revenue != null ? String(cfg.net_revenue) : "",
      rental: cfg.rental != null ? String(cfg.rental) : "",
      catering: cfg.catering != null ? String(cfg.catering) : "",
      extras: cfg.extras != null ? String(cfg.extras) : "",
    });
    setEditingTargets(true);
  };
  const saveTargets = async () => {
    if (propertyFilter === "all") return;
    const num = (s: string) => { const n = Number(String(s).replace(/[^\d.,-]/g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined; };
    const vals: TargetsYear = {
      net_revenue: num(targetsDraft.net_revenue),
      rental: num(targetsDraft.rental),
      catering: num(targetsDraft.catering),
      extras: num(targetsDraft.extras),
    };
    // Total vide mais lignes remplies : le total = la somme des lignes.
    if (vals.net_revenue == null) {
      const sum = (vals.rental ?? 0) + (vals.catering ?? 0) + (vals.extras ?? 0);
      if (sum > 0) vals.net_revenue = sum;
    }
    setSavingTargets(true);
    const key = propertyFilter === "terra" ? "targets_terra" : "targets";
    const cur = targetsByProp[propertyFilter] ?? {};
    const next: TargetsCfg = { ...cur, [year]: { ...(cur[year] ?? {}), ...vals } };
    const { error } = await supabase.from("app_settings")
      .upsert({ key, value: next as unknown as Json, updated_at: new Date().toISOString() }, { onConflict: "key" });
    setSavingTargets(false);
    if (error) { alert(`Could not save targets: ${error.message}`); return; }
    setTargetsByProp((prev) => ({ ...prev, [propertyFilter]: next }));
    setEditingTargets(false);
  };

  const seasonStats = useMemo(() => {
    const cfg = targets?.[year];
    const start = cfg?.season_start ?? `${year}-05-01`;
    const end = cfg?.season_end ?? `${year}-11-01`;
    const s = new Date(`${start}T12:00:00`);
    const e = new Date(`${end}T12:00:00`);
    const totalNights = Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000));
    const occupied = new Set<string>();
    for (const b of bookings) {
      if (!b.check_in_date || !b.check_out_date) continue;
      const d = new Date(`${b.check_in_date}T12:00:00`);
      const endB = new Date(`${b.check_out_date}T12:00:00`);
      while (d < endB) {
        if (d >= s && d < e) occupied.add(localIsoDay(d));
        if (d > e) break;
        d.setDate(d.getDate() + 1);
      }
    }
    // Nuit de turnaround : la nuit du jour de check-out est bloquée (ménage,
    // pas de check-in le même jour) — comptée seulement si elle est dans la
    // saison et pas déjà occupée par un autre séjour.
    const turnaround = new Set<string>();
    for (const b of bookings) {
      if (!b.check_out_date) continue;
      const d = new Date(`${b.check_out_date}T12:00:00`);
      const iso = localIsoDay(d);
      if (d >= s && d < e && !occupied.has(iso)) turnaround.add(iso);
    }
    const inSeasonMonths = Array.from({ length: 12 }, (_, m) => {
      const mid = new Date(Number(year), m, 15, 12);
      return mid >= s && mid < e;
    });
    return {
      start, end, totalNights,
      nights: occupied.size,
      pct: (occupied.size / totalNights) * 100,
      turnaround: turnaround.size,
      pctBlocked: ((occupied.size + turnaround.size) / totalNights) * 100,
      inSeasonMonths,
    };
  }, [bookings, year, targets]);

  // Catering ATTENDU (projection) — sorti de targetStats le 23 nov 2026 pour
  // alimenter AUSSI la carte Revenue (ventilation rental/catering) :
  // événements pas encore commencés, sans catering validé.
  //  - Retraites : guest_count du booking (vide tant que le retreat leader ne
  //    l'a pas rempli → 14 participants par défaut) × prix moyen des
  //    3 formules : dîner à l'arrivée + full board + petit-déj au départ.
  //  - Mariages : forfait 10 000 € HT catering/bar (Geoffroy, 4 sept 2026).
  const cateringProj = useMemo(() => {
    const dp = getDietPricing(year);
    const avg = {
      fullBoard: (dp.vegetarian.fullBoard + dp.meat_dinner.fullBoard + dp.meat_lunch_dinner.fullBoard) / 3,
      dinner: (dp.vegetarian.dinner + dp.meat_dinner.dinner + dp.meat_lunch_dinner.dinner) / 3,
      breakfast: (dp.vegetarian.breakfast + dp.meat_dinner.breakfast + dp.meat_lunch_dinner.breakfast) / 3,
    };
    const WEDDING_CATERING_EXPECTED_HT = 10000;
    const hasCatering = new Set(
      installments.filter((i) => i.category === "catering").map((i) => i.booking_id)
    );
    // Mariage : le forfait tombe dès qu'un installment catering OU bar existe.
    const hasCateringOrBar = new Set(
      installments.filter((i) => i.category === "catering" || i.category === "bar").map((i) => i.booking_id)
    );
    let expectedCateringTvac = 0;
    let expectedWeddingHt = 0;
    for (const b of bookings) {
      const type = b.event_type ?? "retreat";
      if (type !== "retreat" && type !== "wedding") continue;
      if (b.catering_expected === false) continue; // organisateur sans catering
      if ((b as { cancelled_at?: string | null }).cancelled_at) continue;
      if (!b.check_in_date || !b.check_out_date) continue;
      if (!b.check_in_date.startsWith(year)) continue;
      if (b.check_in_date <= todayIso) continue; // déjà commencé / passé
      if (type === "wedding") {
        if (!hasCateringOrBar.has(b.id)) expectedWeddingHt += WEDDING_CATERING_EXPECTED_HT;
        continue;
      }
      if (hasCatering.has(b.id)) continue; // catering déjà validé
      const nights = Math.round(
        (new Date(`${b.check_out_date}T12:00:00`).getTime() - new Date(`${b.check_in_date}T12:00:00`).getTime()) / 86400000
      );
      if (nights <= 0) continue;
      const perPax = avg.dinner + Math.max(0, nights - 1) * avg.fullBoard + avg.breakfast;
      expectedCateringTvac += (Number(b.guest_count) > 0 ? Number(b.guest_count) : 14) * perPax;
    }
    return {
      ht: expectedCateringTvac / 1.13 + expectedWeddingHt,
      tvac: expectedCateringTvac + expectedWeddingHt * 1.13,
    };
  }, [installments, bookings, year, todayIso]);

  const targetStats = useMemo(() => {
    const cfg = targets?.[year];
    if (!cfg?.net_revenue) return null;
    // CA contracté HT de l'année, ventilé rental / catering / extras, vs P&L.
    // HT manquant : estimation à TVA 23 % (13 % pour le catering — taux food PT).
    // Service credits (echeances categorie "discount", montants negatifs)
    // SEPARES du rental (22 oct 2026, demande Geoffroy) : la ligne Rental
    // montre le brut facture — comparable a l'objectif brut du plan et au
    // deck board — et les gestes commerciaux ont leur propre ligne. Le total
    // (et le % de l'en-tete) reste NET, inchange.
    const actual = { rental: 0, catering: 0, extra: 0, bar: 0, discount: 0 };
    for (const i of installments) {
      // Meme regle d'argent que les KPI : les paiements encaisses d'un booking
      // annule comptent, les impayes d'un annule non (25 aout 2026).
      if (!countsForMoney(i)) continue;
      const ci = finBookingById.get(i.booking_id)?.check_in_date || "";
      if (!ci.startsWith(year)) continue;
      const cat = i.category === "catering" ? "catering" : i.category === "extra" ? "extra"
        : i.category === "bar" ? "bar" : i.category === "discount" ? "discount" : "rental";
      const vat = cat === "catering" ? 1.13 : 1.23;
      actual[cat] += i.amount_excl_vat != null ? Number(i.amount_excl_vat) : Number(i.amount_due || 0) / vat;
    }
    // Catering ATTENDU : projection factorisée dans cateringProj (23 nov 2026
    // — partagée avec la carte Revenue). HT ici (P&L).
    const expectedCatering = cateringProj.ht;

    const total = actual.rental + actual.catering + actual.extra + actual.bar + actual.discount;
    const rows = [
      { label: "Rental", actual: actual.rental, target: cfg.rental ?? null, expected: 0 },
      { label: "Catering", actual: actual.catering, target: cfg.catering ?? null, expected: expectedCatering },
      { label: "Extras", actual: actual.extra, target: cfg.extras ?? null, expected: 0 },
      ...(actual.bar > 0 ? [{ label: "Bar", actual: actual.bar, target: null as number | null, expected: 0 }] : []),
      ...(Math.abs(actual.discount) > 0.005
        ? [{ label: "Service credits", actual: actual.discount, target: null as number | null, expected: 0 }]
        : []),
    ];
    return {
      target: cfg.net_revenue,
      actual: total,
      pct: ((total + expectedCatering) / cfg.net_revenue) * 100,
      rows,
    };
  }, [installments, bookings, finBookingById, targets, year, todayIso, cateringProj]);

  // Nombre d'événements de l'année + nature (demande Geoffroy, 23 nov 2026).
  // bookings exclut déjà tests et annulés ; les annulés de l'année restent
  // mentionnés en sous-ligne. Guests = somme des guest_count renseignés.
  // Ordre des parts FIXE (palette validée dataviz — voir index.css) :
  // retreat → day_retreat → in_house → other → wedding ; un type inconnu
  // rejoint other. In-house inséré le 26 nov 2026 (rose #F08CB4, adjacences
  // lavender-rose et rose-apricot re-validées ΔE/deutan).
  const eventsKpi = useMemo(() => {
    const ofYear = bookings.filter((b) => (b.check_in_date || "").startsWith(year));
    const counts: Record<string, number> = { retreat: 0, day_retreat: 0, in_house: 0, other: 0, wedding: 0 };
    let guests = 0;
    for (const b of ofYear) {
      const raw = ((b as { event_type?: string | null }).event_type ?? "retreat") || "retreat";
      const t = raw in counts ? raw : "other";
      counts[t] += 1;
      if (Number(b.guest_count) > 0) guests += Number(b.guest_count);
    }
    const rows = [
      { type: "retreat", label: "Retreats", css: "var(--evt-retreat)", count: counts.retreat },
      { type: "day_retreat", label: "Day retreats", css: "var(--evt-day)", count: counts.day_retreat },
      { type: "in_house", label: "In-house", css: "var(--evt-inhouse)", count: counts.in_house },
      { type: "other", label: "Other", css: "var(--evt-other)", count: counts.other },
      { type: "wedding", label: "Weddings", css: "var(--evt-wedding)", count: counts.wedding },
    ];
    const cancelled = (data.bookings || []).filter((b) =>
      !b.is_test && (b as { cancelled_at?: string | null }).cancelled_at && (b.check_in_date || "").startsWith(year)
    ).length;
    return { total: ofYear.length, rows, guests, cancelled };
  }, [bookings, data, year]);

  // Clients récurrents (4 déc 2026, demande Geoffroy) : part des NUITS de
  // l'année venant d'organisateurs qui avaient déjà un événement l'année
  // précédente (métrique principale — les events varient trop en taille),
  // % d'events en lecture secondaire. Organisateur = client_id, repli email.
  // Hors in-house (événements internes) et bookings internal+.
  const returningStats = useMemo(() => {
    const prevYear = String(Number(year) - 1);
    const orgOf = (b: BookingRow) => b.client_id ?? b.email.toLowerCase().trim();
    const eligible = (b: BookingRow) =>
      !!b.check_in_date && !!b.check_out_date
      && (((b.event_type ?? "retreat") || "retreat") !== "in_house")
      && !b.email.toLowerCase().startsWith("internal+");
    const prevOrgs = new Set(bookings.filter((b) => eligible(b) && b.check_in_date!.startsWith(prevYear)).map(orgOf));
    if (!prevOrgs.size) return null;
    let events = 0, nights = 0, recEvents = 0, recNights = 0;
    for (const b of bookings) {
      if (!eligible(b) || !b.check_in_date!.startsWith(year)) continue;
      const n = Math.max(1, Math.round((new Date(`${b.check_out_date}T12:00:00Z`).getTime() - new Date(`${b.check_in_date}T12:00:00Z`).getTime()) / 86400000));
      events += 1; nights += n;
      if (prevOrgs.has(orgOf(b))) { recEvents += 1; recNights += n; }
    }
    if (!events) return null;
    return {
      prevYear, events, nights, recEvents, recNights,
      pctNights: (recNights / nights) * 100, pctEvents: (recEvents / events) * 100,
    };
  }, [bookings, year]);

  // Comparaison à l'année précédente (demande Geoffroy, 23 nov 2026) :
  // petit +x% / −x% sur Revenue, Occupancy et Events quand l'année d'avant a
  // des données. Collected/Overdue : pas de comparaison honnête en milieu de
  // cycle (2026 est encaissée, 2027 à peine entamée).
  const yoy = useMemo(() => {
    const prevYear = String(Number(year) - 1);
    if (!years.includes(prevYear)) return null;
    // HT (« tout hors TVA », 23 nov) — même estimation que contractedHt,
    // ventilé par catégorie pour les deltas par ligne de la carte Revenue.
    let contracted = 0;
    const byCat = { rental: 0, catering: 0, extrabar: 0, discount: 0 };
    for (const i of installments) {
      if (!countsForMoney(i)) continue;
      const ci = finBookingById.get(i.booking_id)?.check_in_date || "";
      if (!ci.startsWith(prevYear)) continue;
      const ht = i.amount_excl_vat != null
        ? Number(i.amount_excl_vat)
        : Number(i.amount_due || 0) / (i.category === "catering" ? 1.13 : 1.23);
      contracted += ht;
      // Les remboursements d'annulation ne polluent pas le yoy des discounts.
      if (i.category === "discount" && i.discount_reason === "cancellation") continue;
      const c = i.category === "catering" ? "catering"
        : i.category === "discount" ? "discount"
        : (i.category === "rental" || !i.category) ? "rental" : "extrabar";
      byCat[c] += ht;
    }
    const events = bookings.filter((b) => (b.check_in_date || "").startsWith(prevYear)).length;
    // Occupation saison N-1 — mêmes règles que seasonStats (sans turnaround).
    const cfg = targets?.[prevYear];
    const s0 = new Date(`${cfg?.season_start ?? `${prevYear}-05-01`}T12:00:00`);
    const e0 = new Date(`${cfg?.season_end ?? `${prevYear}-11-01`}T12:00:00`);
    const totalNights = Math.max(1, Math.round((e0.getTime() - s0.getTime()) / 86400000));
    const occupied = new Set<string>();
    for (const b of bookings) {
      if (!b.check_in_date || !b.check_out_date) continue;
      const d = new Date(`${b.check_in_date}T12:00:00`);
      const endB = new Date(`${b.check_out_date}T12:00:00`);
      while (d < endB) {
        if (d >= s0 && d < e0) occupied.add(localIsoDay(d));
        if (d > e0) break;
        d.setDate(d.getDate() + 1);
      }
    }
    return { prevYear, contracted, byCat, events, occPct: (occupied.size / totalNights) * 100 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [years, year, installments, bookings, finBookingById, targets]);

  // Chip ±x% (ou points / unités) vs N-1. kind pct exige une base > 0.
  const yoyChip = (now: number, prev: number | null | undefined, kind: "pct" | "pts" | "count") => {
    if (!yoy || prev == null || (kind === "pct" && !(prev > 0))) return null;
    const diff = kind === "pct" ? ((now - prev) / prev) * 100 : now - prev;
    if (!Number.isFinite(diff)) return null;
    const r = Math.round(diff);
    const cls = r > 0 ? "text-success" : r < 0 ? "text-destructive" : "text-muted-foreground";
    const txt = r === 0 ? "=" : `${r > 0 ? "+" : "−"}${Math.abs(r)}${kind === "pct" ? "%" : kind === "pts" ? " pts" : ""}`;
    return <span className={`text-xs font-semibold whitespace-nowrap ${cls}`}>{txt} vs {yoy.prevYear}</span>;
  };

  // Cartes KPI "héro" — icône sur pastille pastel (palette Geoffroy, juil. 2026)
  const Tile = ({ label, value, sub, tone, icon, chip, delta }: {
    label: string; value: string; sub?: ReactNode; tone?: "danger" | "success";
    icon?: ReactNode; chip?: string; delta?: ReactNode;
  }) => (
    <div className="rounded-2xl bg-card p-4 shadow-sm border border-border/60">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        {icon && (
          <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${chip ?? "bg-secondary text-secondary-foreground"}`}>
            {icon}
          </span>
        )}
      </div>
      <div className={`text-2xl font-bold tracking-tight mt-1.5 flex items-baseline gap-2 flex-wrap ${tone === "danger" ? "text-destructive" : ""}`}>
        {value}
        {delta}
      </div>
      {sub && <div className="text-xs text-muted-foreground mt-1">{sub}</div>}
    </div>
  );

  return (
    <div className="space-y-6">
      {years.length > 1 && (
        <div className="flex items-center gap-1.5">
          <span className="text-sm text-muted-foreground mr-1">Year</span>
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYear(y)}
              className={`rounded-full px-3 py-1 text-sm border transition-colors ${
                y === year
                  ? "bg-primary text-primary-foreground border-primary font-medium"
                  : "bg-background border-border hover:bg-muted"
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      )}

      {/* Redesign 23 nov 2026 (demande Geoffroy) : la carte Revenue — la plus
          importante — occupe la gauche en grand : ventilation rental /
          catering / extras&bar / service credits (sortis d'« Other », qui
          devenait négatif), delta N-1 PAR ligne, barre de composition aux
          couleurs des graphes (DashboardCharts). À droite : Collected
          (Overdue intégré) et Events (Season occupancy intégrée). */}
      {/* Rééquilibrage 27 nov (demande Geoffroy — trop de blanc dans Revenue) :
          My tasks passe à GAUCHE sous Revenue et absorbe la hauteur restante
          (flex-1) ; la droite garde Collected + Events (flex-1). Aucun trou
          entre les blocs des deux colonnes. */}
      <div className="grid gap-3 xl:grid-cols-[1.2fr_1fr] items-stretch">
        <div className="flex flex-col gap-3">
        <section className="rounded-2xl bg-card p-5 shadow-sm border border-border/60">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-muted-foreground">Revenue {year} · excl. VAT</div>
            <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-[#EAF6DF] text-[#679E3F]">
              <Euro className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-3 mt-1.5 flex-wrap">
            <div className="text-4xl font-bold tracking-tight">{fmtMoney(kpis.contractedHt)}</div>
            {yoyChip(kpis.contractedHt, yoy?.contracted, "pct")}
          </div>
          {(() => {
            const segs = [
              { key: "rental" as const, label: "Rental", color: "#8FC46A", value: kpis.byCat.rental },
              { key: "catering" as const, label: "Catering", color: "#6EA6FF", value: kpis.byCat.catering },
              { key: "extrabar" as const, label: "Extras & bar", color: "#EF9455", value: kpis.byCat.extrabar },
            ];
            const posTotal = segs.reduce((s, x) => s + Math.max(0, x.value), 0);
            return (
              <>
                {posTotal > 0 && (
                  <div className="mt-4 h-2.5 flex gap-[2px]">
                    {segs.filter((s) => s.value > 0).map((s) => (
                      <div key={s.key} className="h-full rounded-full" style={{ width: `${(s.value / posTotal) * 100}%`, background: s.color }} />
                    ))}
                  </div>
                )}
                <div className="mt-3.5 space-y-2.5">
                  {segs.map((s) => (
                    <div key={s.key} className="flex items-baseline gap-2 text-sm flex-wrap">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0 self-center" style={{ background: s.color }} />
                      <span className="text-muted-foreground">{s.label}</span>
                      {s.key === "catering" && cateringProj.ht > 0.5 && (
                        <span className="text-xs text-muted-foreground whitespace-nowrap">+{fmtMoney(cateringProj.ht)} expected</span>
                      )}
                      <span className="flex-1" />
                      <b className="tabular-nums">{fmtMoney(s.value)}</b>
                      <span className="text-xs text-muted-foreground w-9 text-right tabular-nums">
                        {kpis.contractedHt > 0 ? `${Math.round((s.value / kpis.contractedHt) * 100)}%` : "—"}
                      </span>
                      <span className="w-[92px] text-right">{yoyChip(s.value, yoy?.byCat?.[s.key], "pct")}</span>
                    </div>
                  ))}
                  {Math.abs(kpis.byCat.discount) > 0.005 && (
                    <div className="flex items-baseline gap-2 text-sm flex-wrap">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0 self-center border border-border bg-muted" />
                      <span className="text-muted-foreground">Service credits</span>
                      <span className="flex-1" />
                      <b className="tabular-nums text-destructive">{fmtMoney(kpis.byCat.discount)}</b>
                      <span className="text-xs text-muted-foreground w-9 text-right tabular-nums">
                        {kpis.contractedHt > 0 ? `${Math.round((kpis.byCat.discount / kpis.contractedHt) * 100)}%` : "—"}
                      </span>
                      <span className="w-[92px]" />
                    </div>
                  )}
                  {/* Remboursements d'annulation (discount_reason='cancellation') —
                      dissociés des service credits (1er déc 2026, cas Yuna/Lauren). */}
                  {Math.abs(kpis.byCat.cancellation) > 0.005 && (
                    <div className="flex items-baseline gap-2 text-sm flex-wrap">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0 self-center border border-border bg-muted" />
                      <span className="text-muted-foreground">Cancellation refunds</span>
                      <span className="flex-1" />
                      <b className="tabular-nums text-destructive">{fmtMoney(kpis.byCat.cancellation)}</b>
                      <span className="text-xs text-muted-foreground w-9 text-right tabular-nums">
                        {kpis.contractedHt > 0 ? `${Math.round((kpis.byCat.cancellation / kpis.contractedHt) * 100)}%` : "—"}
                      </span>
                      <span className="w-[92px]" />
                    </div>
                  )}
                </div>
              </>
            );
          })()}
          <div className="text-xs text-muted-foreground mt-3">{fmtMoney(kpis.contracted)} incl. VAT (invoiced)</div>
        </section>
        <MyTasksCard todayIso={todayIso} className="flex-1" />
        </div>

        <div className="flex flex-col gap-3">
          <Tile
            label={`Collected ${year}`}
            value={fmtMoney(kpis.collected)}
            tone="success"
            sub={
              <>
                {kpis.contracted > 0 && (
                  <div>{Math.round((kpis.collected / kpis.contracted) * 100)}% of contracted · {fmtMoney(kpis.outstanding)} outstanding</div>
                )}
                <div className={kpis.overdueAllTotal > 0 ? "text-destructive font-medium" : undefined}>
                  Overdue {fmtMoney(kpis.overdueTotal)} ({kpis.overdueCount} this year) · all years {fmtMoney(kpis.overdueAllTotal)} ({kpis.overdueAllCount})
                </div>
              </>
            }
            icon={kpis.overdueAllTotal > 0 ? <AlertTriangle className="w-4 h-4" /> : <TrendingUp className="w-4 h-4" />}
            chip={kpis.overdueAllTotal > 0 ? "bg-[#FFEAE7] text-[#F36F63]" : "bg-[#EDF5FF] text-[#4a86e0]"}
          />

          <section className="rounded-2xl bg-card p-4 shadow-sm border border-border/60 flex flex-col flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-muted-foreground flex items-baseline gap-2 flex-wrap">
              Events {year}
              {yoyChip(eventsKpi.total, yoy?.events, "count")}
            </div>
            <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-[#FFEFF6] text-[#d16a9f]">
              <UsersIcon className="w-4 h-4" />
            </span>
          </div>
          {eventsKpi.total === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground italic py-8">
              No events in {year}.
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center gap-5 flex-wrap py-2">
              <EventsDonut rows={eventsKpi.rows} total={eventsKpi.total} />
              <div className="space-y-1.5 min-w-[150px]">
                {eventsKpi.rows.filter((r) => r.count > 0).map((r) => (
                  <div key={r.type} className="flex items-center gap-2 text-sm">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: r.css }} />
                    <span className="text-muted-foreground flex-1">{r.label}</span>
                    <span className="font-semibold">{r.count}</span>
                    <span className="text-xs text-muted-foreground w-9 text-right">{Math.round((r.count / eventsKpi.total) * 100)}%</span>
                  </div>
                ))}
                <div className="pt-1.5 mt-1 border-t border-border/60 text-xs text-muted-foreground">
                  {eventsKpi.guests > 0 && <div>{eventsKpi.guests} guests expected</div>}
                  {eventsKpi.cancelled > 0 && <div>{eventsKpi.cancelled} cancelled</div>}
                </div>
              </div>
            </div>
          )}
          {/* Season occupancy, intégrée à la carte Events (redesign 23 nov). */}
          <div className="pt-2.5 mt-2 border-t border-border/60 flex items-baseline justify-between gap-2 flex-wrap text-xs text-muted-foreground">
            <span>Season occupancy</span>
            <span className="flex items-baseline gap-2 flex-wrap justify-end">
              <b className="text-foreground text-sm">{Math.round(seasonStats.pct)}%</b>
              {yoyChip(seasonStats.pct, yoy?.occPct, "pts")}
              <span>{seasonStats.nights}/{seasonStats.totalNights} nights · {Math.round(seasonStats.pctBlocked)}% incl. turnaround</span>
            </span>
          </div>
          {/* Clients récurrents (4 déc 2026, demande Geoffroy). */}
          {returningStats && (
            <div className="pt-2.5 mt-2 border-t border-border/60 flex items-baseline justify-between gap-2 flex-wrap text-xs text-muted-foreground"
              title={`Share of ${year}'s booked nights from organisers who already hosted an event in ${returningStats.prevYear} — ${returningStats.recNights}/${returningStats.nights} nights, ${returningStats.recEvents}/${returningStats.events} events. In-house and internal events excluded.`}>
              <span>Returning clients</span>
              <span className="flex items-baseline gap-2 flex-wrap justify-end">
                <b className="text-foreground text-sm">{Math.round(returningStats.pctNights)}%</b>
                <span>of nights · {Math.round(returningStats.pctEvents)}% of events vs {returningStats.prevYear}</span>
              </span>
            </div>
          )}
        </section>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1.55fr_1fr] gap-4 items-start">
        <div className="space-y-4">
          <BookingCalendar bookings={bookings} todayIso={todayIso} onOpen={onOpen} />
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="font-medium text-sm mb-2">Revenue by month · {year} <span className="text-muted-foreground font-normal">(incl. VAT)</span></div>
            <MonthlyRevenueChart months={charts.rev} />
          </section>
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="font-medium text-sm mb-2">Occupancy · {year} <span className="text-muted-foreground font-normal">(nights with guests on site — off-season dimmed)</span></div>
            <OccupancyChart months={charts.occ} inSeason={seasonStats.inSeasonMonths} />
          </section>
        </div>

        <div className="space-y-4">
        {editingTargets && propertyFilter !== "all" ? (
          <section className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-medium text-sm">Targets · {year} — {propertyFilter === "terra" ? "Terra da Paz" : "Quinta do Amor"}</div>
              <div className="text-xs text-muted-foreground">€ net of VAT</div>
            </div>
            {([
              ["rental", "Rental"],
              ["catering", "Catering"],
              ["extras", "Extras"],
              ["net_revenue", "Total net revenue"],
            ] as const).map(([k, label]) => (
              <label key={k} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{label}</span>
                <input
                  type="text" inputMode="numeric"
                  value={targetsDraft[k]}
                  onChange={(e) => setTargetsDraft((d) => ({ ...d, [k]: e.target.value }))}
                  placeholder={k === "net_revenue" ? "auto (sum)" : "—"}
                  className="h-8 w-[130px] rounded-md border border-input bg-background px-2 text-right text-sm"
                />
              </label>
            ))}
            <p className="text-[11px] text-muted-foreground">
              Total left empty = sum of the three lines. These targets feed this card and the P&L.
            </p>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="outline" disabled={savingTargets} onClick={() => setEditingTargets(false)}>Cancel</Button>
              <Button size="sm" disabled={savingTargets} onClick={saveTargets}>
                {savingTargets ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null} Save targets
              </Button>
            </div>
          </section>
        ) : targetStats ? (
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div className="font-medium text-sm">Revenue vs target · {year}</div>
              <div className="flex items-center gap-2">
                <div className="text-xs text-muted-foreground">net of VAT (P&L)</div>
                {propertyFilter !== "all" && (
                  <button onClick={openTargetsEditor} title="Edit targets" className="text-muted-foreground hover:text-foreground">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-baseline gap-3 mt-2">
              <div className="text-3xl font-semibold">{Math.round(targetStats.pct)}%</div>
              <div className="text-xs text-muted-foreground">
                {fmtMoney(targetStats.actual)} contracted
                {targetStats.rows.some((r) => r.expected > 0) &&
                  ` + ${fmtMoney(targetStats.rows.reduce((s, r) => s + r.expected, 0))} expected`}
                {" "}of {fmtMoney(targetStats.target)}
              </div>
            </div>
            <div className="mt-2 space-y-2">
              {targetStats.rows.map((r) => {
                const pct = r.target ? (r.actual / r.target) * 100 : null;
                const pctExp = r.target ? (r.expected / r.target) * 100 : 0;
                return (
                  <div key={r.label}>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-muted-foreground">{r.label}</span>
                      <span>
                        {fmtMoney(r.actual)}
                        {r.expected > 0 && <span className="text-muted-foreground"> + {fmtMoney(r.expected)} expected</span>}
                        {r.target != null && (
                          <span className="text-muted-foreground">
                            {" "}/ {fmtMoney(r.target)} · {Math.round((pct ?? 0) + pctExp)}%
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-muted overflow-hidden flex">
                      <div className="h-full bg-primary" style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
                      {r.expected > 0 && (
                        <div className="h-full bg-primary/40" style={{ width: `${Math.max(0, Math.min(100, (pct ?? 0) + pctExp) - Math.min(100, pct ?? 0))}%` }} />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="rounded-xl border border-border bg-card p-4 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <span className="italic">No revenue target set for {year}{propertyFilter === "terra" ? " at Terra da Paz" : ""}.</span>
            {propertyFilter !== "all" && (
              <Button size="sm" variant="outline" onClick={openTargetsEditor}>
                <Pencil className="w-3.5 h-3.5 mr-1" /> Set targets
              </Button>
            )}
          </section>
        )}

        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="font-medium text-sm">Next payments</div>
            {nextPayments.length > 0 && <div className="text-xs text-muted-foreground">by due date</div>}
          </div>
          {nextPayments.length === 0 ? (
            <p className="text-sm text-muted-foreground italic mt-2">Nothing pending — all settled.</p>
          ) : (
            <div className="mt-1 divide-y divide-border/60">
              {nextPayments.map((i) => {
                const late = (i.due_date ?? "") < todayIso;
                const days = Math.round((new Date(`${i.due_date}T12:00:00`).getTime() - new Date(`${todayIso}T12:00:00`).getTime()) / 86400000);
                const when = late
                  ? `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} late`
                  : days === 0 ? "due today" : days === 1 ? "due tomorrow" : `in ${days} days`;
                return (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => onOpen(i.booking_id)}
                    className="w-full flex items-center gap-2 py-2 text-left hover:bg-muted/50 rounded-md px-1 -mx-1 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{eventName(i.booking_id)}</div>
                      <div className={`text-xs ${late ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                        {i.label || "Installment"} · {fmtShort(i.due_date!)} · {when}
                      </div>
                    </div>
                    <div className="text-sm font-semibold whitespace-nowrap tabular-nums">{fmtMoney(Number(i.amount_due || 0))}</div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="font-medium text-sm">Guest nationalities · {year}</div>
            <div className="text-xs text-muted-foreground">{nationalityStats.total} booking{nationalityStats.total === 1 ? "" : "s"}</div>
          </div>
          {nationalityStats.total === 0 ? (
            <p className="text-sm text-muted-foreground italic mt-2">No bookings for {year}.</p>
          ) : (
            <div className="mt-2.5 space-y-2">
              {nationalityStats.rows.map(([name, count]) => {
                const pct = (count / nationalityStats.total) * 100;
                const flag = flagFor(name);
                return (
                  <div key={name}>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className={name === "Unknown" ? "text-muted-foreground italic" : ""}>
                        {flag && <span className="mr-1.5">{flag}</span>}{name}
                      </span>
                      <span className="text-muted-foreground">{count} · {Math.round(pct)}%</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-muted overflow-hidden">
                      <div className={`h-full ${name === "Unknown" ? "bg-primary/30" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {nationalityStats.rows.some(([n]) => n === "Unknown") && (
            <p className="text-[11px] text-muted-foreground mt-2">Fill in Nationality on guest files to shrink the Unknown share.</p>
          )}
        </section>
        </div>
      </div>

    </div>
  );
}

// ---------------------------------------------------------------- Catering
// Staff assigné par événement : nom, rémunération journalière, jours payés.
// Convention maison : kitchen staff payé (nuits + 1) jours — pré-rempli.
type StaffRow = {
  id: string; booking_id: string; name: string; role: string | null;
  daily_fee: number; paid_days: number;
  rate_type: "daily" | "hourly"; method: "bank" | "cash";
  paid: boolean; paid_on: string | null; fin_tx_id: string | null;
};

function CateringView({ bookings, food, todayIso, onOpen }: {
  bookings: BookingRow[];
  food: FoodPlan[];
  todayIso: string;
  onOpen: (bookingId: string) => void;
}) {
  // Food plan d'un booking (par booking_id, fallback user_id)
  const foodFor = (b: BookingRow) =>
    food.find((f) => f.booking_id === b.id) ??
    food.find((f) => !f.booking_id && b.user_id && f.user_id === b.user_id) ?? null;
  const { toast } = useToast();
  const [staff, setStaff] = useState<StaffRow[]>([]);
  // Pilules Upcoming / Past + recherche en tete d'onglet (demande Geoffroy, 24 sept 2026)
  const [eventsPill, setEventsPill] = useState<"upcoming" | "past">("upcoming");
  const [eventSearch, setEventSearch] = useState("");

  const loadStaff = async () => {
    const { data, error } = await supabase.from("event_staff")
      .select("id,booking_id,name,role,daily_fee,paid_days,rate_type,method,paid,paid_on,fin_tx_id");
    if (!error && data) setStaff(data as StaffRow[]);
  };
  useEffect(() => { loadStaff(); }, []);

  const byBooking = useMemo(() => {
    const m = new Map<string, StaffRow[]>();
    for (const s of staff) {
      const arr = m.get(s.booking_id) || [];
      arr.push(s);
      m.set(s.booking_id, arr);
    }
    return m;
  }, [staff]);

  const knownNames = useMemo(() => [...new Set(staff.map((s) => s.name))].sort(), [staff]);

  const q = eventSearch.toLowerCase().trim();
  const matchesSearch = (b: BookingRow) =>
    !q ||
    b.retreat_name.toLowerCase().includes(q) ||
    `${b.first_name ?? ""} ${b.last_name ?? ""}`.toLowerCase().includes(q) ||
    b.email.toLowerCase().includes(q);
  const dated = bookings.filter((b) => b.check_in_date && b.check_out_date && matchesSearch(b));
  const upcoming = dated
    .filter((b) => b.check_out_date! >= todayIso)
    .sort((a, b) => a.check_in_date!.localeCompare(b.check_in_date!));
  const past = dated
    .filter((b) => b.check_out_date! < todayIso)
    .sort((a, b) => b.check_in_date!.localeCompare(a.check_in_date!));

  const addStaff = async (bookingId: string, v: { name: string; role: string | null; daily_fee: number; paid_days: number; rate_type: "daily" | "hourly"; method: "bank" | "cash" }) => {
    const { error } = await supabase.from("event_staff").insert({ booking_id: bookingId, ...v });
    if (error) toast({ title: "Save failed", description: error.message, variant: "destructive" });
    else await loadStaff();
    return !error;
  };
  const updateStaff = async (id: string, patch: Partial<Pick<StaffRow, "daily_fee" | "paid_days" | "rate_type" | "method">>) => {
    setStaff((rows) => rows.map((r) => r.id === id ? { ...r, ...patch } : r));
    const { error } = await supabase.from("event_staff").update(patch).eq("id", id);
    if (error) { toast({ title: "Save failed", description: error.message, variant: "destructive" }); await loadStaff(); }
  };

  // Marquer payé / non payé. Cash -> crée (ou supprime) la transaction
  // finance liée à l'événement : cash flow + P&L (catégorie staff de
  // l'event_type). Virement -> flag seulement : la ligne bancaire arrivera
  // par la synchro Revolut et sera catégorisée dans Finance.
  const setPaid = async (r: StaffRow, b: BookingRow, paid: boolean) => {
    const total = Math.round(Number(r.daily_fee) * r.paid_days * 100) / 100;
    try {
      if (paid && r.method === "cash") {
        const category = (b.event_type ?? "retreat") === "wedding"
          ? "Wedding — catering / staff" : "Retreat — catering / staff";
        const { data: tx, error: txErr } = await supabase.from("fin_transactions").insert({
          source: "manual", dedup_key: `eventstaff|${r.id}`,
          date: todayIso, description: `${r.name} — catering staff (cash)`,
          amount: -total, currency: "EUR", kind: "expense",
          category, vat_rate: 0, amount_net: total, reviewed: true,
          booking_id: b.id, payer: "Cash", is_cash: true,
          // Cash = jamais de reçu à attendre (convention 1er sept 2026)
          receipt_waived: true,
          notes: `Paiement staff en espèces — créé automatiquement depuis l'onglet Catering (${r.paid_days} ${r.rate_type === "hourly" ? "h" : "j"} × €${r.daily_fee})`,
        } as never).select("id").single();
        if (txErr) throw txErr;
        const { error } = await supabase.from("event_staff")
          .update({ paid: true, paid_on: todayIso, fin_tx_id: (tx as { id: string }).id }).eq("id", r.id);
        if (error) throw error;
        toast({ title: `${r.name} marked paid (cash)`, description: `€${total} added to Finance — cash flow and P&L, linked to the event.` });
      } else if (paid) {
        const { error } = await supabase.from("event_staff")
          .update({ paid: true, paid_on: todayIso }).eq("id", r.id);
        if (error) throw error;
        toast({ title: `${r.name} marked paid (bank transfer)`, description: "No Finance entry created — the bank line will arrive via the Revolut sync." });
      } else {
        if (r.fin_tx_id) {
          const { error: delErr } = await supabase.from("fin_transactions").delete().eq("id", r.fin_tx_id);
          if (delErr) throw delErr;
        }
        const { error } = await supabase.from("event_staff")
          .update({ paid: false, paid_on: null, fin_tx_id: null }).eq("id", r.id);
        if (error) throw error;
        toast({ title: `${r.name} marked unpaid`, description: r.fin_tx_id ? "The cash transaction has been removed from Finance." : undefined });
      }
      await loadStaff();
    } catch (e) {
      toast({ title: "Save failed", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    }
  };
  const removeStaff = async (id: string, name: string) => {
    if (!window.confirm(`Remove ${name} from this event?`)) return;
    const { error } = await supabase.from("event_staff").delete().eq("id", id);
    if (error) toast({ title: "Delete failed", description: error.message, variant: "destructive" });
    else await loadStaff();
  };

  const totalFor = (rows: StaffRow[]) => rows.reduce((s, r) => s + Number(r.daily_fee) * r.paid_days, 0);

  return (
    <div className="space-y-4">
      <datalist id="staff-names">
        {knownNames.map((n) => <option key={n} value={n} />)}
      </datalist>

      {/* Pilules Upcoming / Past events + recherche */}
      <div className="flex flex-wrap items-center gap-2">
        <Input placeholder="Search event, name or email" value={eventSearch} onChange={(e) => setEventSearch(e.target.value)} className="max-w-xs h-9" />
        {([["upcoming", "Upcoming & current", upcoming.length], ["past", "Past events", past.length]] as const).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setEventsPill(key)}
            className={`px-3.5 py-1.5 rounded-full text-sm border transition-colors ${
              eventsPill === key
                ? "bg-primary text-primary-foreground border-primary font-medium"
                : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-primary/40"
            }`}
          >
            {label} <span className="opacity-70">({count})</span>
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {(eventsPill === "upcoming" ? upcoming : past).map((b) => (
          <CateringEventCard key={b.id} booking={b} rows={byBooking.get(b.id) || []} todayIso={todayIso} foodPlan={foodFor(b)}
            onOpen={onOpen} onAdd={addStaff} onUpdate={updateStaff} onRemove={removeStaff} onSetPaid={setPaid} totalFor={totalFor} />
        ))}
        {eventsPill === "upcoming" && upcoming.length === 0 && <p className="text-sm text-muted-foreground italic">{q ? "No events match your search." : "No upcoming events."}</p>}
        {eventsPill === "past" && past.length === 0 && <p className="text-sm text-muted-foreground italic">{q ? "No events match your search." : "No past events."}</p>}
      </div>
    </div>
  );
}

function CateringEventCard({ booking: b, rows, todayIso, foodPlan, onOpen, onAdd, onUpdate, onRemove, onSetPaid, totalFor }: {
  booking: BookingRow;
  rows: StaffRow[];
  todayIso: string;
  foodPlan: FoodPlan | null;
  onOpen: (id: string) => void;
  onAdd: (bookingId: string, v: { name: string; role: string | null; daily_fee: number; paid_days: number; rate_type: "daily" | "hourly"; method: "bank" | "cash" }) => Promise<boolean>;
  onUpdate: (id: string, patch: Partial<Pick<StaffRow, "daily_fee" | "paid_days" | "rate_type" | "method">>) => void;
  onRemove: (id: string, name: string) => void;
  onSetPaid: (r: StaffRow, b: BookingRow, paid: boolean) => void;
  totalFor: (rows: StaffRow[]) => number;
}) {
  const nights = Math.max(0, Math.round(
    (new Date(`${b.check_out_date}T12:00:00`).getTime() - new Date(`${b.check_in_date}T12:00:00`).getTime()) / 86400000
  ));
  const suggestedDays = nights + 1;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [fee, setFee] = useState("");
  const [days, setDays] = useState(String(suggestedDays));
  const [rateType, setRateType] = useState<"daily" | "hourly">("daily");
  const [method, setMethod] = useState<"bank" | "cash">("bank");
  const [saving, setSaving] = useState(false);

  const isLive = b.check_in_date! <= todayIso && b.check_out_date! >= todayIso;
  const eventName = b.retreat_name || `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim() || b.email;

  const submit = async () => {
    if (!name.trim() || !fee) return;
    setSaving(true);
    const ok = await onAdd(b.id, {
      name: name.trim(),
      role: role.trim() || null,
      daily_fee: Number(fee),
      paid_days: Math.max(1, Number(days) || (rateType === "daily" ? suggestedDays : 1)),
      rate_type: rateType,
      method,
    });
    setSaving(false);
    if (ok) { setName(""); setRole(""); setFee(""); setDays(String(suggestedDays)); setRateType("daily"); setMethod("bank"); setAdding(false); }
  };

  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <button type="button" onClick={() => onOpen(b.id)} className="font-medium text-sm hover:underline text-left">
            {eventName}
          </button>
          {isLive && <span className="ml-2 text-[10px] uppercase px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground">Live</span>}
          <span className="ml-2 text-[10px] uppercase px-1.5 py-0.5 rounded-full border border-border bg-muted text-muted-foreground">
            {EVENT_TYPE_LABEL[b.event_type ?? "retreat"] ?? "Retreat"}
          </span>
          <div className="text-xs text-muted-foreground mt-0.5">
            {fmtShort(b.check_in_date)} → {fmtShort(b.check_out_date)} · <strong className="text-foreground">{nights} night{nights !== 1 ? "s" : ""}</strong>
            <span> · kitchen staff usually paid {suggestedDays} days (nights + 1)</span>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {foodPlan && Array.isArray(foodPlan.selections) && foodPlan.selections.some((s: any) => s?.fullBoard || s?.breakfast || s?.lunch || s?.dinner) && (
            <Button
              size="sm"
              variant="outline"
              title="Printable food plan for the kitchen — day by day, portions by diet, dietary notes"
              onClick={() => openKitchenSheet(b, foodPlan)}
            >
              <FileDown className="w-4 h-4 mr-1" /> Kitchen sheet
            </Button>
          )}
          <div className="text-right">
            <div className="text-sm font-semibold">{rows.length ? fmtMoney(totalFor(rows)) : "—"}</div>
            <div className="text-[11px] text-muted-foreground">staff cost</div>
          </div>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="divide-y divide-border">
          {rows.map((r) => (
            <div key={r.id} className="px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-medium min-w-[120px]">{r.name}</span>
              {r.role && <span className="text-xs text-muted-foreground">{r.role}</span>}
              <span className="flex items-center gap-1.5 ml-auto">
                <Input type="number" min="0" step="1" value={String(r.daily_fee)} disabled={r.paid}
                  onChange={(e) => onUpdate(r.id, { daily_fee: Number(e.target.value) || 0 })}
                  className="h-7 w-20 text-right px-1.5" aria-label="Rate" />
                <select className="h-7 rounded-md border border-input bg-background px-1 text-xs" disabled={r.paid}
                  value={r.rate_type} onChange={(e) => onUpdate(r.id, { rate_type: e.target.value as "daily" | "hourly" })}>
                  <option value="daily">€/day</option>
                  <option value="hourly">€/hour</option>
                </select>
                <span className="text-xs text-muted-foreground">×</span>
                <Input type="number" min="0.5" step={r.rate_type === "hourly" ? "0.5" : "1"} value={String(r.paid_days)} disabled={r.paid}
                  onChange={(e) => onUpdate(r.id, { paid_days: Math.max(0.5, Number(e.target.value) || 1) })}
                  className="h-7 w-14 text-right px-1.5" aria-label="Quantity" />
                <span className="text-xs text-muted-foreground">{r.rate_type === "hourly" ? "hours" : "days"}</span>
              </span>
              <select className="h-7 rounded-md border border-input bg-background px-1 text-xs" disabled={r.paid}
                title="Cash: marking paid creates a Finance transaction linked to this event (cash flow + P&L). Bank transfer: no entry — the bank line arrives via the Revolut sync."
                value={r.method} onChange={(e) => onUpdate(r.id, { method: e.target.value as "bank" | "cash" })}>
                <option value="bank">Bank transfer</option>
                <option value="cash">Cash</option>
              </select>
              <span className="w-20 text-right font-medium tabular-nums">{fmtMoney(Number(r.daily_fee) * r.paid_days)}</span>
              {r.paid ? (
                <button type="button"
                  className="inline-flex items-center rounded-full bg-[#E5F5EA] px-2 py-0.5 text-[10px] font-semibold text-[#178A3F] hover:brightness-95"
                  title={`Paid${r.paid_on ? ` on ${r.paid_on.split("-").reverse().join("/")}` : ""}${r.method === "cash" ? " — cash transaction in Finance" : " (bank transfer)"} — click to undo`}
                  onClick={() => onSetPaid(r, b, false)}>
                  ✓ Paid
                </button>
              ) : (
                <button type="button"
                  className="inline-flex items-center rounded-full bg-[#35532A] px-2.5 py-0.5 text-[10px] font-semibold text-white hover:bg-[#2A4221]"
                  title={r.method === "cash"
                    ? "Mark paid in cash — creates a Finance transaction linked to this event (cash flow + P&L)"
                    : "Mark paid by bank transfer — no Finance entry, the bank line arrives via the Revolut sync"}
                  onClick={() => onSetPaid(r, b, true)}>
                  Mark paid
                </button>
              )}
              <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" disabled={r.paid} onClick={() => onRemove(r.id, r.name)} aria-label={`Remove ${r.name}`}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="px-4 py-2.5 border-t border-border">
        {adding ? (
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-0.5">
              <div className="text-[11px] text-muted-foreground">Name *</div>
              <Input list="staff-names" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jake" className="h-8 w-36" autoFocus />
            </label>
            <label className="space-y-0.5">
              <div className="text-[11px] text-muted-foreground">Role</div>
              <Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Chef…" className="h-8 w-28" />
            </label>
            <label className="space-y-0.5">
              <div className="text-[11px] text-muted-foreground">Rate (€) *</div>
              <Input type="number" min="0" step="1" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="200" className="h-8 w-24" />
            </label>
            <label className="space-y-0.5">
              <div className="text-[11px] text-muted-foreground">Per</div>
              <select className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                value={rateType} onChange={(e) => { const v = e.target.value as "daily" | "hourly"; setRateType(v); setDays(v === "daily" ? String(suggestedDays) : "8"); }}>
                <option value="daily">Day</option>
                <option value="hourly">Hour</option>
              </select>
            </label>
            <label className="space-y-0.5">
              <div className="text-[11px] text-muted-foreground">{rateType === "hourly" ? "Hours" : "Paid days"}</div>
              <Input type="number" min="0.5" step={rateType === "hourly" ? "0.5" : "1"} value={days} onChange={(e) => setDays(e.target.value)} className="h-8 w-20" />
            </label>
            <label className="space-y-0.5">
              <div className="text-[11px] text-muted-foreground">Payment</div>
              <select className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                value={method} onChange={(e) => setMethod(e.target.value as "bank" | "cash")}>
                <option value="bank">Bank transfer</option>
                <option value="cash">Cash</option>
              </select>
            </label>
            <Button size="sm" className="h-8" onClick={submit} disabled={saving || !name.trim() || !fee}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add"}
            </Button>
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setAdding(false)} disabled={saving}>Cancel</Button>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="h-8" onClick={() => { setDays(String(suggestedDays)); setAdding(true); }}>
            <Plus className="w-3.5 h-3.5 mr-1" /> Add staff member
          </Button>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Guests
// Fiche client façon "PMS" : liste à gauche, profil + historique à droite.
// Un guest = une fiche client_profiles ; chaque booking pointe vers elle via
// bookings.client_id (fallback : regroupement par email pour les bookings
// pas encore rattachés). Merge = re-pointer les bookings vers une autre fiche.

type ClientProfile = {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  phone: string | null;
  tax_number: string | null;
  address: string | null;
  zip_code: string | null;
  city: string | null;
  country: string | null;
  nationality: string | null;
  notes: string | null;
  // Adresses secondaires : tous les emails guests partent avec elles en CC.
  cc_emails: string[] | null;
};

type ClientForm = Omit<ClientProfile, "id">;

const EMPTY_CLIENT: ClientForm = {
  email: "", first_name: null, last_name: null, company_name: null, phone: null,
  tax_number: null, address: null, zip_code: null, city: null, country: null, nationality: null,
  notes: null, cc_emails: null,
};

function GuestsView({ bookings, installments, onOpen, onReload }: {
  bookings: BookingRow[];
  installments: Installment[];
  onOpen: (bookingId: string) => void;
  onReload: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [profilesArr, setProfilesArr] = useState<ClientProfile[]>([]);

  // Deep-link depuis l'onglet Bookings : /admin/guests?guest=<client_id|email>
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const g = searchParams.get("guest");
    if (g) {
      setSelected(g);
      const next = new URLSearchParams(searchParams);
      next.delete("guest");
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [form, setForm] = useState<ClientForm>(EMPTY_CLIENT);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  const fetchProfiles = async () => {
    const { data, error } = await supabase.from("client_profiles")
      .select("id,email,first_name,last_name,company_name,phone,tax_number,address,zip_code,city,country,nationality,notes,cc_emails");
    if (!error && data) setProfilesArr(data as ClientProfile[]);
  };
  useEffect(() => { fetchProfiles(); }, []);

  const profileById = useMemo(() => new Map(profilesArr.map((p) => [p.id, p])), [profilesArr]);
  const profileByEmail = useMemo(() => new Map(profilesArr.map((p) => [p.email.toLowerCase(), p])), [profilesArr]);

  type SpendSplit = { rental: number; catering: number; extra: number; total: number };
  const splitFor = (instList: Installment[]): SpendSplit => {
    const s: SpendSplit = { rental: 0, catering: 0, extra: 0, total: 0 };
    for (const i of instList) {
      const amt = Number(i.amount_due || 0);
      const cat = i.category ?? "rental";
      // Les discounts (montants négatifs) sont aujourd'hui tous liés au rental.
      if (cat === "rental" || cat === "discount") s.rental += amt;
      else if (cat === "catering") s.catering += amt;
      else s.extra += amt;
      s.total += amt;
    }
    return s;
  };

  const instByBooking = useMemo(() => {
    const m = new Map<string, Installment[]>();
    for (const i of installments) {
      const arr = m.get(i.booking_id) || [];
      arr.push(i);
      m.set(i.booking_id, arr);
    }
    return m;
  }, [installments]);

  type GuestRow = {
    key: string;                    // client_id, sinon email (bookings non rattachés)
    profile: ClientProfile | null;
    name: string;
    email: string;
    bookings: BookingRow[];
    spend: SpendSplit;
  };

  const rows: GuestRow[] = useMemo(() => {
    const byKey = new Map<string, BookingRow[]>();
    for (const b of bookings) {
      const key = b.client_id || (b.email || "").toLowerCase();
      const arr = byKey.get(key) || [];
      arr.push(b);
      byKey.set(key, arr);
    }
    const list: GuestRow[] = [];
    for (const [key, bs] of byKey) {
      const sorted = [...bs].sort((a, b) => (a.check_in_date || "").localeCompare(b.check_in_date || ""));
      const ref = sorted[sorted.length - 1];
      const profile = profileById.get(key) ?? profileByEmail.get((ref.email || "").toLowerCase()) ?? null;
      const name =
        `${profile?.first_name ?? ref.first_name ?? ""} ${profile?.last_name ?? ref.last_name ?? ""}`.trim() ||
        ref.retreat_name || ref.email;
      list.push({
        key,
        profile,
        name,
        email: profile?.email ?? ref.email,
        bookings: sorted,
        spend: splitFor(sorted.flatMap((b) => instByBooking.get(b.id) || [])),
      });
    }
    // Profils sans booking (guests créés à la main depuis l'onglet Guests) :
    // ils doivent apparaître dans la liste même sans séjour rattaché.
    for (const p of profilesArr) {
      if (byKey.has(p.id) || byKey.has((p.email || "").toLowerCase())) continue;
      list.push({
        key: p.id,
        profile: p,
        name: `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.email,
        email: p.email,
        bookings: [],
        spend: { rental: 0, catering: 0, extra: 0, total: 0 },
      });
    }
    const s = search.toLowerCase().trim();
    return list
      .filter((r) => !s || r.name.toLowerCase().includes(s) || r.email.toLowerCase().includes(s))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [bookings, search, profilesArr, profileById, profileByEmail, instByBooking]);

  const current = rows.find((r) => r.key === selected) ?? null;

  // Recharge le formulaire quand on change de client sélectionné.
  useEffect(() => {
    if (!current) return;
    // ref peut être absent : guest créé à la main, sans booking
    const ref = (current.bookings[current.bookings.length - 1] ?? {}) as Partial<BookingRow>;
    const hydrated: ClientForm = {
      email: current.email,
      first_name: current.profile?.first_name ?? ref.first_name ?? null,
      last_name: current.profile?.last_name ?? ref.last_name ?? null,
      company_name: current.profile?.company_name ?? null,
      phone: current.profile?.phone ?? null,
      tax_number: current.profile?.tax_number ?? null,
      address: current.profile?.address ?? null,
      zip_code: current.profile?.zip_code ?? null,
      city: current.profile?.city ?? null,
      country: current.profile?.country ?? null,
      nationality: current.profile?.nationality ?? null,
      notes: current.profile?.notes ?? null,
      cc_emails: current.profile?.cc_emails ?? null,
    };
    setForm(hydrated);
    lastSavedRef.current = JSON.stringify({ ...hydrated, email: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, profilesArr]);

  // Auto-save (débouncé) de tous les champs SAUF l'email — lui garde le bouton
  // Save et sa confirmation (il se propage à tous les bookings du guest).
  const lastSavedRef = useRef<string>("");
  const [autoSaved, setAutoSaved] = useState<"idle" | "saving" | "saved">("idle");
  useEffect(() => {
    if (!current) return;
    const snapshot = JSON.stringify({ ...form, email: "" });
    if (snapshot === lastSavedRef.current) return;
    const t = setTimeout(async () => {
      setAutoSaved("saving");
      try {
        const payload = { ...form, email: current.email }; // jamais l'email en auto
        let profileId = current.profile?.id;
        if (profileId) {
          const { error } = await supabase.from("client_profiles").update(payload).eq("id", profileId);
          if (error) throw error;
        } else {
          const { data: d2, error } = await supabase.from("client_profiles")
            .upsert(payload, { onConflict: "email" }).select("id").single();
          if (error) throw error;
          profileId = d2.id;
          await linkBookings(profileId, current.bookings.filter((b) => !b.client_id).map((b) => b.id));
        }
        // Le prénom/nom change pour le guest -> répercute sur SES bookings
        // (le tableau Bookings et les emails lisent bookings.first_name).
        try {
          const prev = JSON.parse(lastSavedRef.current || "{}");
          if (prev.first_name !== form.first_name || prev.last_name !== form.last_name) {
            const namePatch = { first_name: form.first_name ?? null, last_name: form.last_name ?? null };
            await supabase.from("bookings").update(namePatch).eq("client_id", profileId);
            await supabase.from("bookings").update(namePatch).eq("email", current.email.toLowerCase()).is("client_id", null);
            onReload();
          }
        } catch (e) {
          console.warn("[name propagation]", e);
        }
        lastSavedRef.current = snapshot;
        setAutoSaved("saved");
        setProfilesArr((arr) => {
          const rest = arr.filter((pr) => pr.id !== profileId);
          return [...rest, { id: profileId!, ...payload } as ClientProfile];
        });
        setTimeout(() => setAutoSaved((v) => (v === "saved" ? "idle" : v)), 2000);
      } catch (e) {
        setAutoSaved("idle");
        toast({ title: "Auto-save failed", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
      }
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  const linkBookings = async (clientId: string, bookingIds: string[]) => {
    if (!bookingIds.length) return;
    const { error } = await supabase.from("bookings").update({ client_id: clientId }).in("id", bookingIds);
    if (error) throw error;
  };

  const saveProfile = async () => {
    if (!current) return;
    const newEmail = (form.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      toast({ title: "Invalid email", description: "Please enter a valid email address.", variant: "destructive" });
      return;
    }
    const emailChanged = newEmail !== (current.email || "").toLowerCase();
    if (emailChanged) {
      const ok = window.confirm(
        `Change this guest's email to ${newEmail}?\n\n` +
        `It will be applied to their ${current.bookings.length} booking${current.bookings.length === 1 ? "" : "s"} ` +
        `and used for guest-area invitations and payment reminders.`
      );
      if (!ok) return;
    }
    setSaving(true);
    try {
      const payload = { ...form, email: newEmail };
      let profileId = current.profile?.id;
      if (profileId) {
        const { error } = await supabase.from("client_profiles")
          .update(payload).eq("id", profileId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("client_profiles")
          .upsert(payload, { onConflict: "email" }).select("id").single();
        if (error) throw error;
        profileId = data.id;
        await linkBookings(profileId, current.bookings.filter((b) => !b.client_id).map((b) => b.id));
      }
      if (emailChanged) {
        const { error } = await supabase.from("bookings")
          .update({ email: newEmail })
          .in("id", current.bookings.map((b) => b.id));
        if (error) throw error;
        await onReload();
      }
      await fetchProfiles();
      toast({ title: "Guest profile saved" });
    } catch (e: any) {
      const msg = /duplicate|unique/i.test(e.message || "")
        ? "Another guest already uses this email — use Merge into… instead."
        : e.message;
      toast({ title: "Save failed", description: msg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const mergeInto = async (targetKey: string) => {
    const target = rows.find((r) => r.key === targetKey);
    if (!current || !target || target.key === current.key) return;
    if (!target.profile) {
      toast({ title: "Cannot merge", description: "Target guest has no profile yet — open it and save its profile first.", variant: "destructive" });
      return;
    }
    const ok = window.confirm(
      `Merge "${current.name}" into "${target.name}"?\n\n` +
      `${current.bookings.length} booking${current.bookings.length === 1 ? "" : "s"} will be moved to ${target.name}. ` +
      `The duplicate guest entry will disappear. Nothing is deleted from the bookings themselves.`
    );
    if (!ok) return;
    setBusy(true);
    try {
      await linkBookings(target.profile.id, current.bookings.map((b) => b.id));
      if (current.profile && current.profile.id !== target.profile.id) {
        await supabase.from("client_profiles").delete().eq("id", current.profile.id);
      }
      await Promise.all([fetchProfiles(), onReload()]);
      setSelected(target.key);
      toast({ title: "Guests merged", description: `${current.name} → ${target.name}` });
    } catch (e: any) {
      toast({ title: "Merge failed", description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  // Création d'un guest sans booking (demande Geoffroy, 20 août 2026)
  const [showNewGuest, setShowNewGuest] = useState(false);
  const [newGuest, setNewGuest] = useState({ first_name: "", last_name: "", email: "" });
  const createGuest = async () => {
    const email = newGuest.email.trim().toLowerCase();
    if (!email) return;
    setBusy(true);
    try {
      // Si une fiche existe deja pour cet email, on l'ouvre au lieu d'ecraser
      // ses noms avec ce qui vient d'etre tape (25 aout 2026).
      const { data: existing } = await supabase.from("client_profiles")
        .select("id").eq("email", email).maybeSingle();
      if (existing?.id) {
        await fetchProfiles();
        setSelected(existing.id);
        setShowNewGuest(false);
        setNewGuest({ first_name: "", last_name: "", email: "" });
        toast({ title: "Guest already exists", description: `${email} — opened the existing profile` });
        return;
      }
      const { data: created, error } = await supabase.from("client_profiles")
        .insert({
          email,
          first_name: newGuest.first_name.trim() || null,
          last_name: newGuest.last_name.trim() || null,
        })
        .select("id")
        .single();
      if (error) throw error;
      await fetchProfiles();
      setSelected(created.id);
      setShowNewGuest(false);
      setNewGuest({ first_name: "", last_name: "", email: "" });
      toast({ title: "Guest created", description: email });
    } catch (e: any) {
      toast({ title: "Could not create guest", description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const deleteGuest = async () => {
    if (!current) return;
    const n = current.bookings.length;
    const ok = window.confirm(
      `Delete guest "${current.name}"?\n\n` +
      `This permanently deletes their ${n} booking${n === 1 ? "" : "s"} (${current.bookings.map((b) => b.retreat_name).join(", ")}) ` +
      `including room setups, food plans, transportation and payment installments. This cannot be undone.\n\n` +
      `If this guest is a duplicate, use "Merge into…" instead.`
    );
    if (!ok) return;
    setBusy(true);
    try {
      for (const b of current.bookings) {
        const res = await supabase.functions.invoke("admin-delete-guest", { body: { booking_id: b.id } });
        if (res.error) throw new Error(`${b.retreat_name}: ${res.error.message}`);
      }
      if (current.profile) {
        await supabase.from("client_profiles").delete().eq("id", current.profile.id);
      }
      setSelected(null);
      await Promise.all([fetchProfiles(), onReload()]);
      toast({ title: "Guest deleted", description: current.name });
    } catch (e: any) {
      toast({ title: "Delete failed", description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const initials = (name: string) =>
    name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

  const nightsOf = (b: BookingRow) => {
    if (!b.check_in_date || !b.check_out_date) return null;
    const n = Math.round((new Date(b.check_out_date).getTime() - new Date(b.check_in_date).getTime()) / 86400000);
    return n > 0 ? n : null;
  };

  const field = (label: string, key: keyof ClientForm, placeholder: string) => (
    <div>
      <label className="block text-xs text-muted-foreground mb-1">{label}</label>
      <Input
        value={form[key] ?? ""}
        placeholder={placeholder}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value || null }))}
        className={PLACEHOLDER_CLS}
      />
    </div>
  );

  const CAT_STYLE = {
    rental: { label: "Rental", dot: "#57761f" },
    catering: { label: "Catering", dot: "#2a78d6" },
    extra: { label: "Extras", dot: "#c2622f" },
  } as const;

  return (
    <div className="grid gap-4 lg:grid-cols-[300px,1fr] items-start">
      {/* -------- Liste des guests -------- */}
      <div className="border border-border rounded-xl bg-card overflow-hidden">
        <div className="p-3 border-b border-border space-y-2">
          <div className="flex gap-2">
            <Input placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Button
              type="button"
              size="icon"
              variant={showNewGuest ? "default" : "outline"}
              title="Create a new guest (no booking needed)"
              onClick={() => setShowNewGuest((v) => !v)}
            >
              <Plus className="w-4 h-4" />
            </Button>
          </div>
          {showNewGuest && (
            <div className="rounded-lg border border-border bg-muted/30 p-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="First name" value={newGuest.first_name} onChange={(e) => setNewGuest((g) => ({ ...g, first_name: e.target.value }))} />
                <Input placeholder="Last name" value={newGuest.last_name} onChange={(e) => setNewGuest((g) => ({ ...g, last_name: e.target.value }))} />
              </div>
              <Input placeholder="Email *" type="email" value={newGuest.email} onChange={(e) => setNewGuest((g) => ({ ...g, email: e.target.value }))} />
              <div className="flex gap-2 justify-end">
                <Button size="sm" variant="ghost" onClick={() => { setShowNewGuest(false); setNewGuest({ first_name: "", last_name: "", email: "" }); }}>Cancel</Button>
                <Button size="sm" onClick={createGuest} disabled={busy || !newGuest.email.trim()}>
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Create guest"}
                </Button>
              </div>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{rows.length} guest{rows.length === 1 ? "" : "s"}</p>
        </div>
        <ul className="divide-y divide-border max-h-[70vh] overflow-y-auto">
          {rows.map((r) => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => setSelected(r.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60 ${r.key === selected ? "bg-primary/10 border-l-2 border-primary" : "border-l-2 border-transparent"}`}
              >
                <span className="shrink-0 w-9 h-9 rounded-full bg-primary/30 text-[#35532A] text-xs font-semibold flex items-center justify-center">
                  {initials(r.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium truncate">{r.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{r.email}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground text-right">
                  <span className="block font-medium text-foreground">{fmtMoney(r.spend.total)}</span>
                  <span>{r.bookings.length} booking{r.bookings.length === 1 ? "" : "s"}</span>
                </span>
              </button>
            </li>
          ))}
          {rows.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground italic">No guests found.</li>}
        </ul>
      </div>

      {/* -------- Fiche du guest sélectionné -------- */}
      {!current ? (
        <div className="border border-dashed border-border rounded-xl bg-card/50 p-10 text-center text-sm text-muted-foreground">
          Select a guest on the left to see their profile and booking history.
        </div>
      ) : (
        <div className="space-y-4 min-w-0">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr),260px]">
            {/* Profil */}
            <section className="border border-border rounded-xl bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-4 min-w-0">
                  <span className="w-14 h-14 shrink-0 rounded-full bg-primary/30 text-[#35532A] text-lg font-semibold flex items-center justify-center">
                    {initials(current.name)}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold leading-tight truncate">{current.name}</h2>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-0.5 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" />{current.email}</span>
                      {form.phone && <span className="inline-flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" />{form.phone}</span>}
                      {form.nationality && <span className="inline-flex items-center gap-1.5"><Globe2 className="w-3.5 h-3.5" />{form.nationality}</span>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    className="border border-border rounded-md px-2 py-1.5 text-xs bg-background text-muted-foreground max-w-[160px]"
                    value=""
                    disabled={busy}
                    onChange={(e) => { if (e.target.value) mergeInto(e.target.value); e.target.value = ""; }}
                    title="Move all bookings of this guest to another guest"
                  >
                    <option value="">Merge into…</option>
                    {rows.filter((r) => r.key !== current.key).map((r) => (
                      <option key={r.key} value={r.key}>{r.name} — {r.email}</option>
                    ))}
                  </select>
                  <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={deleteGuest} disabled={busy} title="Delete guest and all their bookings">
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  </Button>
                </div>
              </div>
              <div className="mt-4 pt-4 border-t border-border">
                <h3 className="text-sm font-medium mb-3">Personal information</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {field("First name", "first_name", "First name")}
                  {field("Last name", "last_name", "Last name")}
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-muted-foreground mb-1">Email</label>
                    <Input
                      type="email"
                      value={form.email ?? ""}
                      placeholder="guest@email.com"
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      className={PLACEHOLDER_CLS}
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Used for guest-area invitations and payment reminders — applies to all this guest's bookings.
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-muted-foreground mb-1">Additional emails (CC)</label>
                    <Input
                      value={(form.cc_emails ?? []).join(", ")}
                      placeholder="partner@email.com, assistant@email.com"
                      onChange={(e) => setForm((f) => ({
                        ...f,
                        cc_emails: e.target.value.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean).length
                          ? e.target.value.split(/[,;]+/).map((x) => x.trim()).filter(Boolean)
                          : null,
                      }))}
                      className={PLACEHOLDER_CLS}
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Every email sent to this guest (payment requests, confirmations, reminders, invitations…) goes to the main address with these in CC.
                    </p>
                  </div>
                  {field("Company name", "company_name", "Optional — invoiced entity")}
                  {field("Tax number", "tax_number", "VAT / NIF")}
                  {field("Phone number", "phone", "+351 …")}
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">Nationality</label>
                    <NationalityCombobox
                      value={form.nationality ?? ""}
                      onChange={(v) => setForm((f) => ({ ...f, nationality: v || null }))}
                    />
                  </div>
                  <div className="sm:col-span-2 grid gap-3 sm:grid-cols-[2fr,1fr]">
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">Street address</label>
                      <AddressAutocomplete
                        value={form.address ?? ""}
                        onChange={(v) => setForm((f) => ({ ...f, address: v || null }))}
                        onSelect={(a) => setForm((f) => ({
                          ...f,
                          address: a.street || f.address,
                          zip_code: a.zip || f.zip_code,
                          city: a.city || f.city,
                          country: a.country || f.country,
                        }))}
                      />
                    </div>
                    {field("Zip code", "zip_code", "1050-174")}
                  </div>
                  {field("City", "city", "Lisboa")}
                  {field("Country", "country", "Portugal")}
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-muted-foreground mb-1">Notes</label>
                    <Textarea
                      value={form.notes ?? ""}
                      placeholder="Internal notes — preferences, context, anything useful. Never shown to the guest."
                      onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value || null }))}
                      rows={3}
                      className="placeholder:italic placeholder:text-muted-foreground/50"
                    />
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-end gap-3">
                  <span className="text-xs text-muted-foreground">
                    {autoSaved === "saving" ? "Saving…" : autoSaved === "saved" ? "Saved ✓" : "Changes save automatically — except the email."}
                  </span>
                  {current && form.email.trim().toLowerCase() !== (current.email || "").toLowerCase() && (
                    <Button size="sm" onClick={saveProfile} disabled={saving}>
                      {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Apply new email"}
                    </Button>
                  )}
                </div>
              </div>
            </section>

            {/* Total dépensé, par catégorie */}
            <section className="border border-border rounded-xl bg-card p-5">
              <h3 className="text-sm font-medium mb-1 flex items-center gap-1.5"><ReceiptText className="w-4 h-4 text-muted-foreground" />Total spent</h3>
              <p className="text-2xl font-semibold">{fmtMoney(current.spend.total)}</p>
              <p className="text-xs text-muted-foreground mb-3">incl. VAT · discounts deducted</p>
              <ul className="space-y-2">
                {(Object.keys(CAT_STYLE) as Array<keyof typeof CAT_STYLE>).map((k) => (
                  <li key={k} className="flex items-center justify-between text-sm">
                    <span className="inline-flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: CAT_STYLE[k].dot }} />
                      {CAT_STYLE[k].label}
                    </span>
                    <span className="font-medium">{fmtMoney(current.spend[k])}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Historique des bookings */}
          <section className="border border-border rounded-xl bg-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border font-medium text-sm">Booking history</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">Event</th>
                    <th className="px-4 py-2.5 font-medium">Check-in</th>
                    <th className="px-4 py-2.5 font-medium">Check-out</th>
                    <th className="px-4 py-2.5 font-medium">Nights</th>
                    <th className="px-4 py-2.5 font-medium">Guests</th>
                    <th className="px-4 py-2.5 font-medium text-right">Rental</th>
                    <th className="px-4 py-2.5 font-medium text-right">Catering</th>
                    <th className="px-4 py-2.5 font-medium text-right">Extras</th>
                    <th className="px-4 py-2.5 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...current.bookings].reverse().map((b) => {
                    const sp = splitFor(instByBooking.get(b.id) || []);
                    const nights = nightsOf(b);
                    return (
                      <tr key={b.id} className="hover:bg-muted/50 cursor-pointer" onClick={() => onOpen(b.id)}>
                        <td className="px-4 py-2.5">
                          <span className="font-medium">{b.retreat_name}</span>
                          <span className="ml-2 text-[10px] uppercase px-1.5 py-0.5 rounded-full border border-border bg-muted text-muted-foreground">
                            {EVENT_TYPE_LABEL[b.event_type ?? "retreat"] ?? "Retreat"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">{b.check_in_date ?? "—"}</td>
                        <td className="px-4 py-2.5">{b.check_out_date ?? "—"}</td>
                        <td className="px-4 py-2.5">{nights ?? "—"}</td>
                        <td className="px-4 py-2.5">{b.guest_count || "—"}</td>
                        <td className="px-4 py-2.5 text-right">{sp.rental ? fmtMoney(sp.rental) : "—"}</td>
                        <td className="px-4 py-2.5 text-right">{sp.catering ? fmtMoney(sp.catering) : "—"}</td>
                        <td className="px-4 py-2.5 text-right">{sp.extra ? fmtMoney(sp.extra) : "—"}</td>
                        <td className="px-4 py-2.5 text-right font-medium">{sp.total ? fmtMoney(sp.total) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function TransportView({ data, guestName, onTripPatched, onReload, onInvalidateTransport }: { data: Data; guestName: (u: string) => string; onTripPatched: (id: string, patch: Partial<Trip>) => void; onReload: () => void; onInvalidateTransport: (bookingId: string | null | undefined, userId: string) => Promise<void> }) {
  const { toast } = useToast();
  const [syncingAll, setSyncingAll] = useState(false);
  const [forceResyncing, setForceResyncing] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const todayIso = useMemo(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  }, []);

  const { groups, tripNames } = useMemo(() => {
    const bookingsById = new Map((data.bookings || []).map((b) => [b.id, b]));
    // pick a "primary" booking per user_id (latest by check_in_date) for trips with no booking_id
    const bookingsByUser = new Map<string, BookingRow>();
    for (const b of data.bookings || []) {
      if (!b.user_id) continue;
      const cur = bookingsByUser.get(b.user_id);
      if (!cur || (b.check_in_date || "") > (cur.check_in_date || "")) {
        bookingsByUser.set(b.user_id, b);
      }
    }

    type Group = {
      key: string;
      retreatName: string;
      checkIn: string | null;
      checkOut: string | null;
      sortKey: string;
      trips: Trip[];
    };
    const map = new Map<string, Group>();
    const tripNames = new Map<string, string>();

    for (const t of data.trips) {
      const b = (t.booking_id && bookingsById.get(t.booking_id)) || bookingsByUser.get(t.user_id);
      // Bookings de test ou annules : leurs trajets ne polluent pas l'onglet
      // Transportation (25 aout 2026)
      if (b && ((b as { is_test?: boolean }).is_test || (b as { cancelled_at?: string | null }).cancelled_at)) continue;

      const paxNames = ((t as any).passengers || [])
        .map((p: any) => (p.first_name || "").trim())
        .filter(Boolean);
      let name = "";
      if (paxNames.length > 0) {
        name = paxNames.join(", ");
      } else if (b) {
        name = [b.first_name, b.last_name].filter(Boolean).join(" ").trim()
          || b.retreat_name || b.email || "";
      }
      if (!name) {
        const g = guestName(t.user_id);
        name = g && g !== "Unknown" ? g : "Guest";
      }
      tripNames.set(t.id, name);

      const key = b?.id || `user:${t.user_id}`;
      const retreatName = b?.retreat_name?.trim() || guestName(t.user_id);
      const checkIn = b?.check_in_date || null;
      const checkOut = b?.check_out_date || null;
      // Sort key: upcoming first (future check-in ascending), then past (descending);
      // Fallback to earliest trip date for groups with no stay dates.
      const stayRef = checkIn || t.trip_date;
      const isPast = (checkOut || stayRef) < todayIso;
      const sortKey = `${isPast ? "2" : "1"}_${stayRef || "9999-99-99"}`;
      if (!map.has(key)) {
        map.set(key, { key, retreatName, checkIn, checkOut, sortKey, trips: [] });
      }
      map.get(key)!.trips.push(t);
    }

    const groups = Array.from(map.values())
      .map((g) => ({
        ...g,
        trips: g.trips.sort((a, b) => `${a.trip_date} ${a.trip_time}`.localeCompare(`${b.trip_date} ${b.trip_time}`)),
        cost: calculateTransportationCost(g.trips as unknown as TransportationTrip[]),
        isPast: g.sortKey.startsWith("2"),
      }))
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    return { groups, tripNames };
  }, [data, guestName, todayIso]);


  const allTripsForCSV = useMemo(
    () => groups.flatMap((g) => g.trips),
    [groups]
  );

  const handleBackfill = async () => {
    setSyncingAll(true);
    const res = await backfillTripCalendars();
    setSyncingAll(false);
    if (!res) {
      toast({ title: "Sync failed", description: "Could not reach calendar sync.", variant: "destructive" });
      return;
    }
    toast({
      title: "Calendar sync complete",
      description: `${res.synced} synced, ${res.failed} failed (out of ${res.total}).`,
    });
    onReload();
  };

  const handleForceResync = async () => {
    if (!confirm("Delete and recreate calendar events for ALL trips? Existing event IDs will be replaced.")) return;
    setForceResyncing(true);
    const res = await forceResyncTripCalendars();
    setForceResyncing(false);
    if (!res) {
      toast({ title: "Force resync failed", description: "Could not reach calendar sync.", variant: "destructive" });
      return;
    }
    toast({
      title: "Force resync complete",
      description: `${res.synced} recreated, ${res.failed} failed (out of ${res.total}).`,
    });
    onReload();
  };

  const isCollapsed = (g: typeof groups[number]) =>
    g.key in collapsed ? collapsed[g.key] : g.isPast; // upcoming expanded by default

  const fmtDate = (d: string | null) =>
    d ? new Date(d + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2 flex-wrap">
        <Button size="sm" variant="outline" onClick={handleBackfill} disabled={syncingAll || forceResyncing}>
          {syncingAll ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <CalendarCheck className="w-4 h-4 mr-1" />}
          Sync all existing trips
        </Button>
        <Button size="sm" variant="outline" onClick={handleForceResync} disabled={syncingAll || forceResyncing}>
          {forceResyncing ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <CalendarCheck className="w-4 h-4 mr-1" />}
          Force resync all trips
        </Button>
        <Button size="sm" variant="outline" onClick={() => downloadCSV("transport.csv", [
          ["Date","Time","Guest","Direction","Pickup","Dropoff","Passengers","Price","Custom price (€)","Custom","Calendar event","Sync status"],
          ...allTripsForCSV.map((t) => {
            const isCustom = t.price_estimate?.toLowerCase().includes("custom");
            return [t.trip_date, t.trip_time, tripNames.get(t.id) || guestName(t.user_id), t.trip_direction, t.pickup_location, t.dropoff_location, t.passengers_count, t.price_estimate, t.custom_price ?? "", isCustom ? "yes" : "", t.google_calendar_event_id ?? "", t.sync_status ?? ""];
          }),
        ])}><Download className="w-4 h-4 mr-1" />CSV</Button>
      </div>

      {groups.length === 0 && (
        <div className="border border-border rounded-lg bg-card p-6 text-sm text-muted-foreground text-center">
          No transportation trips yet.
        </div>
      )}

      <div className="space-y-4">
        {groups.map((g) => {
          const collapsedNow = isCollapsed(g);
          const hasSubtotal = g.cost.subtotal > 0;
          return (
            <section key={g.key} className="border border-border rounded-lg bg-card overflow-hidden">
              <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [g.key]: !collapsedNow }))}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-muted/40 hover:bg-muted/60 text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {collapsedNow ? <ChevronRight className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                  <div className="min-w-0">
                    <div className="font-medium truncate">{g.retreatName}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtDate(g.checkIn)} → {fmtDate(g.checkOut)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground whitespace-nowrap">
                  <span>{g.cost.totalTrips} trip{g.cost.totalTrips === 1 ? "" : "s"}</span>
                  {hasSubtotal && <span className="font-medium text-foreground">Total: €{g.cost.subtotal}</span>}
                  {g.cost.customOfferCount > 0 && <span>{g.cost.customOfferCount} custom offer{g.cost.customOfferCount === 1 ? "" : "s"}</span>}
                  {/* Résumé prêt à coller (15 sept 2026) : une ligne par trip
                      avec son prix, + total — pour prévenir la retreat leader
                      que les prix sont à jour, ou récapituler à Luis. */}
                  <span
                    role="button"
                    tabIndex={0}
                    title="Copy a text summary of these trips (one line per trip, price, total)"
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 font-medium text-foreground hover:bg-muted"
                    onClick={(e) => {
                      e.stopPropagation();
                      const dayFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
                      const lines = g.trips.map((t) => {
                        const price = getEffectiveTripPrice(t as unknown as TransportationTrip);
                        const priceTxt = price !== null ? `€${price}` : "price to be confirmed";
                        const pax = t.passengers_count ? ` · ${t.passengers_count} pax` : "";
                        return `• ${dayFmt(t.trip_date)}, ${String(t.trip_time).slice(0, 5)} — ${t.pickup_location} → ${t.dropoff_location}${pax} — ${priceTxt}`;
                      });
                      const period = g.checkIn && g.checkOut ? ` (${fmtDate(g.checkIn)} → ${fmtDate(g.checkOut)})` : "";
                      const text = [
                        `Transportation — ${g.retreatName}${period}`,
                        "",
                        ...lines,
                        "",
                        `Total: €${g.cost.subtotal}${g.cost.customOfferCount > 0 ? ` (+ ${g.cost.customOfferCount} trip${g.cost.customOfferCount > 1 ? "s" : ""} pending a custom offer)` : ""}`,
                      ].join("\n");
                      navigator.clipboard.writeText(text).then(
                        () => toast({ title: "Trip summary copied", description: "Paste it in WhatsApp or an email." }),
                        () => toast({ title: "Copy failed", variant: "destructive" }),
                      );
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); (e.currentTarget as HTMLElement).click(); } }}
                  >
                    <Copy className="w-3 h-3" /> Copy info
                  </span>
                </div>
              </button>

              {!collapsedNow && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/20"><tr className="text-left">
                      {["Date","Time","Guest","Direction","Pickup","Dropoff","Pax","Price","Price (€)","Sign","Notify"].map((h) => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {g.trips.map((t) => {
                        const gName = tripNames.get(t.id) || guestName(t.user_id);
                        const hasManualPrice = t.custom_price !== null && t.custom_price !== undefined;
                        const syncFailed = t.sync_status === "failed";
                        const handleSign = () => {
                          const names = resolveAirportSignNames({ passengers: t.passengers, guestFullName: gName });
                          if (import.meta.env.DEV) console.log("[airport-sign] trip", { trip_id: t.id, names });
                          const slug = gName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "guest";
                          const filename = `airport-sign-${slug}-${t.trip_date}.pdf`;
                          const ok = generateAirportSignPdf(names, filename);
                          if (!ok) {
                            import("sonner").then(({ toast }) => toast.error("Unable to generate airport sign PDF."));
                          }
                        };
                        return (
                          <tr key={t.id} className="border-t border-border">
                            <td className="px-3 py-2"><TripDateEditor trip={t} onPatch={(d) => onTripPatched(t.id, { trip_date: d })} /></td>
                            <td className="px-3 py-2 whitespace-nowrap">{t.trip_time}</td>
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-2">
                                <span>{gName}</span>
                                {syncFailed && (
                                  <span title={t.sync_error || "Calendar sync failed"} className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 text-destructive px-2 py-0.5 text-[10px] font-medium whitespace-nowrap">
                                    <AlertTriangle className="w-3 h-3" />
                                    Calendar sync failed
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2">{t.trip_direction}</td>
                            <td className="px-3 py-2">{t.pickup_location}</td>
                            <td className="px-3 py-2">{t.dropoff_location}</td>
                            <td className="px-3 py-2">{t.passengers_count}</td>
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-2">
                                <span>{hasManualPrice ? `${Number(t.custom_price)}€` : t.price_estimate}</span>
                                {hasManualPrice && (
                                  <span className="inline-flex items-center rounded-full border border-primary bg-primary/25 text-[#35532A] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap">
                                    Manual price
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <CustomPriceEditor trip={t} bookingId={t.booking_id} userId={t.user_id} onPatch={(v) => onTripPatched(t.id, { custom_price: v })} onInvalidateTransport={onInvalidateTransport} />
                            </td>
                            <td className="px-3 py-2">
                              <Button size="sm" variant="outline" onClick={handleSign}>
                                <FileDown className="w-4 h-4 mr-1" />Airport sign
                              </Button>
                            </td>
                            <td className="px-3 py-2">
                              <NotifyGuestButton userId={t.user_id} bookingId={t.booking_id ?? null} guestName={gName} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function CustomPriceEditor({ trip, bookingId, userId, onSaved, onPatch, onInvalidateTransport }: { trip: { id: string; custom_price: number | null }; bookingId?: string | null; userId?: string; onSaved?: (v: number | null) => void; onPatch?: (v: number | null) => void; onInvalidateTransport?: (bookingId: string | null | undefined, userId: string) => Promise<void> }) {
  const [value, setValue] = useState<string>(
    trip.custom_price !== null && trip.custom_price !== undefined ? String(trip.custom_price) : ""
  );
  const [saving, setSaving] = useState(false);
  const [savedValue, setSavedValue] = useState<number | null>(trip.custom_price);
  const { toast } = useToast();

  // Keep local state in sync if the parent updates the trip's custom_price
  // (e.g., after optimistic patch from another control / reload).
  useEffect(() => {
    setSavedValue(trip.custom_price);
    setValue(trip.custom_price !== null && trip.custom_price !== undefined ? String(trip.custom_price) : "");
  }, [trip.id, trip.custom_price]);


  const dirty = (value === "" ? null : Number(value)) !== savedValue;
  const isMissing = savedValue === null || savedValue === undefined;

  const save = async () => {
    const trimmed = value.trim();
    let next: number | null = null;
    if (trimmed !== "") {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < 0 || n > 100000) {
        toast({ title: "Invalid price", description: "Enter a number between 0 and 100000.", variant: "destructive" });
        return;
      }
      next = Math.round(n * 100) / 100;
    }
    setSaving(true);
    const { error } = await supabase
      .from("transportation_trips")
      .update({ custom_price: next })
      .eq("id", trip.id);
    setSaving(false);
    if (error) {
      toast({ title: "Save failed", description: error.message, variant: "destructive" });
      return;
    }
    setSavedValue(next);
    onSaved?.(next);
    onPatch?.(next);
    if (import.meta.env.DEV) {
      console.debug('[transport-sync][admin]', {
        booking_id: bookingId ?? null,
        trip_id: trip.id,
        displayed_price: next,
        transportation_subtotal_source: 'transportation_trips_live',
        manual_override_value: next,
      });
    }
    if (onInvalidateTransport && userId) {
      await onInvalidateTransport(bookingId, userId);
    }
    // Push the new price to Google Calendar (fire-and-forget).
    syncTripCalendar(trip.id);
    toast({ title: "Saved", description: next === null ? "Custom price cleared" : `Custom price set to €${next}` });
  };

  return (
    <div className="flex items-center gap-2">
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="1"
        placeholder="€"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="h-8 w-24"
      />
      <Button size="sm" variant={dirty ? "default" : "outline"} disabled={saving || !dirty} onClick={save}>
        {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save"}
      </Button>
      {isMissing && (
        <span className="inline-flex items-center rounded-full border border-yellow-400 bg-yellow-100 text-yellow-900 px-2 py-0.5 text-[10px] font-medium whitespace-nowrap">
          Price missing
        </span>
      )}
    </div>
  );
}

export { CustomPriceEditor };

function TripDateEditor({ trip, onSaved, onPatch }: { trip: { id: string; trip_date: string; user_id: string }; onSaved?: () => void; onPatch?: (d: string) => void }) {
  const [value, setValue] = useState<string>(trip.trip_date || "");
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  // Check if guest has stay dates and compare
  const save = async (next: string) => {
    if (!next || next === trip.trip_date) return;
    setSaving(true);
    const { error } = await supabase
      .from("transportation_trips")
      .update({ trip_date: next })
      .eq("id", trip.id);
    setSaving(false);
    if (error) {
      toast({ title: "Save failed", description: error.message, variant: "destructive" });
      setValue(trip.trip_date);
      return;
    }
    toast({ title: "Trip date updated" });
    syncTripCalendar(trip.id);
    onSaved?.();
    onPatch?.(next);
  };

  return (
    <div className="flex items-center gap-1">
      <Input
        type="date"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => save(value)}
        disabled={saving}
        className="h-8 w-[150px]"
      />
      {saving && <Loader2 className="w-3 h-3 animate-spin" />}
    </div>
  );
}


function NotifyGuestButton({ userId, bookingId, guestName }: { userId: string; bookingId?: string | null; guestName: string }) {
  const [sending, setSending] = useState(false);
  const { toast } = useToast();
  const send = async () => {
    if (!confirm(`Send updated transportation pricing email to ${guestName}?`)) return;
    setSending(true);
    // booking_id : l'email ne liste que les trips de CE sejour (25 aout 2026)
    const { error } = await supabase.functions.invoke("notify-transport-pricing", { body: { user_id: userId, ...(bookingId ? { booking_id: bookingId } : {}) } });
    setSending(false);
    if (error) toast({ title: "Notify failed", description: error.message, variant: "destructive" });
    else toast({ title: `Notification sent to ${guestName}` });
  };
  return (
    <Button size="sm" variant="outline" onClick={send} disabled={sending}>
      {sending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Mail className="w-4 h-4 mr-1" />}
      Notify guest
    </Button>
  );
}

/**
 * Room setup admin : un plan de chambres annoté par séjour.
 * Le prochain séjour est mis en avant (plan affiché + téléchargement PDF) ;
 * les autres séjours sont listés et affichables/téléchargeables d'un clic.
 */
function RoomsView({ data, onOpen }: { data: Data; onOpen: (bookingId: string) => void }) {
  // Multi-lieux P3 (19 nov 2026) : les chambres de Terra (pas de plan dessiné)
  // se gèrent en liste via property_rooms — tool affiché quand le switcher est
  // sur TDP. Les 11 chambres Quinta restent codées en dur (plan + photos).
  const [propertyFilter] = usePropertyFilter();
  // Room plans par booking (bedroom arrangement rempli côté guest area)
  const planByBooking = useMemo(() => {
    const m = new Map<string, { entries: RoomMapEntry[]; remarks: string | null; guestsPlaced: number }>();
    for (const b of data.bookings || []) {
      const room: any = (data.rooms as any[]).find(
        (r) => r.booking_id === b.id || (b.user_id && r.user_id === b.user_id && !r.booking_id)
      );
      const plan = Array.isArray(room?.room_plan) ? (room.room_plan as any[]) : [];
      if (plan.length === 0) continue;
      const disabled = new Set<number>((b as any).disabled_rooms || []);
      const entries: RoomMapEntry[] = plan
        .filter((e) => Number.isFinite(Number(e?.roomId)) && !disabled.has(Number(e.roomId)))
        .map((e) => ({
          roomId: Number(e.roomId),
          guests: Array.isArray(e.guests) ? e.guests.filter((g: unknown) => typeof g === "string" && g.trim()) : [],
          bedType: Number(e.roomId) === 1 || Number(e.roomId) === 6 ? "king" : (e.bedType === "king" ? "king" : "twin"),
        }));
      if (entries.length === 0) continue;
      m.set(b.id, {
        entries,
        remarks: room?.remarks_roomsetup || room?.remarks || null,
        guestsPlaced: entries.reduce((s, e) => s + e.guests.length, 0),
      });
    }
    return m;
  }, [data]);

  // Tous les séjours réels (avec ou sans room plan) — une seule liste,
  // tout se déplie au clic (sessions, plan, incidents).
  const hkBookings = useMemo(() => (data.bookings || [])
    .filter((b) => !b.is_test && !(b as any).cancelled_at && b.check_in_date)
    .map((b) => ({
      id: b.id,
      name: b.retreat_name || `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim() || b.email,
      check_in_date: b.check_in_date,
      check_out_date: b.check_out_date,
      guest_count: b.guest_count ?? null,
    })), [data]);

  return (
    <div className="space-y-6">
      {propertyFilter === "terra" && <PropertyRoomsCard property="terra" />}
      <HousekeepingScheduler bookings={hkBookings} planByBooking={planByBooking} onOpenBooking={onOpen} />
    </div>
  );
}

const Admin = () => (
  <ProtectedRoute>
    <AdminGuard>
      <AdminContent />
    </AdminGuard>
  </ProtectedRoute>
);

export default Admin;

type EventRowProps = {
  bookingId: string;
  userId: string | null;
  retreatName: string;
  clientId: string | null;
  isTest: boolean;
  firstName: string | null;
  lastName: string | null;
  email: string;
  checkIn: string | null;
  checkOut: string | null;
  guestsCount: number | null;
  statusOverall: string;
  submittedAt: string | null;
  invitationClaimed: boolean;
  invitationToken: string | null;
  paymentStatusOverride: string | null;
  eventType: string;
};

function EventTable({
  events,
  toolStatus,
  categoryOf,
  paymentForEvent,
  paymentProgress,
  natFor,
  todayIso,
  overlapIds,
  onRowClick,
  onOpenGuest,
  onDeleteBooking,
  onRenameBooking,
  onSetEventType,
  showLive,
}: {
  events: EventRowProps[];
  toolStatus: (uid: string | null, bookingId?: string | null) => { room: string; food: string; trip: string };
  categoryOf: (e: EventRowProps) => "upcoming" | "past" | "live" | "none";
  paymentForEvent: (e: EventRowProps) => ResolvedPaymentStatus;
  paymentProgress: (e: EventRowProps) => { paid: number; total: number };
  natFor: (e: EventRowProps) => string | null;
  todayIso: string;
  overlapIds?: Set<string>;
  onRowClick: (bookingId: string) => void;
  onOpenGuest: (ev: EventRowProps) => void;
  onDeleteBooking: (bookingId: string, email: string) => void;
  onRenameBooking: (bookingId: string, patch: { first_name?: string | null; last_name?: string | null; retreat_name?: string }) => Promise<void> | void;
  onSetEventType: (bookingId: string, v: string) => Promise<void> | void;
  showLive?: boolean;
}) {
  const { toast } = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);


  const copyInvite = async (e: React.MouseEvent, token: string | null, bookingId: string) => {
    e.stopPropagation();
    let t = token;
    if (!t) {
      const { data, error } = await supabase.functions.invoke("admin-generate-invite-token", {
        body: { booking_id: bookingId },
      });
      if (error || !data?.token) {
        toast({ title: "Could not generate invite", description: error?.message || data?.error || "Unknown error", variant: "destructive" });
        return;
      }
      t = data.token;
    }
    // Domaine officiel des invitations (indépendant de l'URL d'accès à l'admin)
    const url = `https://guest.quintamor.com/invite/${t}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(bookingId);
    toast({ title: "Invite link copied" });
    setTimeout(() => setCopiedId((c) => (c === bookingId ? null : c)), 2000);
  };

  const [sendingInviteId, setSendingInviteId] = useState<string | null>(null);
  // Brouillon d'invitation éditable avant envoi (1er sept 2026) : le bouton
  // Mail ouvre une box avec sujet + corps (préremplis par la fonction,
  // variables déjà substituées) ; [[button]] marque la position du bouton
  // d'accès — il est réinséré en fin de mail s'il est supprimé.
  const [inviteDraft, setInviteDraft] = useState<{ bookingId: string; to: string; cc: string[]; subject: string; body: string; label: string } | null>(null);
  const [inviteSending, setInviteSending] = useState(false);
  const sendInvite = async (e: React.MouseEvent, bookingId: string, guestLabel: string) => {
    e.stopPropagation();
    setSendingInviteId(bookingId);
    try {
      const { data, error } = await supabase.functions.invoke("send-invite-email", {
        body: { booking_id: bookingId, preview: true },
      });
      if (error || data?.error) {
        toast({ title: "Could not prepare the invitation", description: error?.message || data?.error || "Unknown error", variant: "destructive" });
        return;
      }
      setInviteDraft({ bookingId, to: data.to, cc: data.cc ?? [], subject: data.subject, body: data.body_text, label: guestLabel });
    } finally {
      setSendingInviteId(null);
    }
  };
  const confirmSendInvite = async () => {
    if (!inviteDraft) return;
    setInviteSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-invite-email", {
        body: { booking_id: inviteDraft.bookingId, subject: inviteDraft.subject, body_text: inviteDraft.body },
      });
      if (error || data?.error) {
        toast({ title: "Invitation not sent", description: error?.message || data?.error || "Unknown error", variant: "destructive" });
      } else {
        toast({ title: "Invitation sent", description: `Email sent to ${data.sent_to}` });
        setInviteDraft(null);
      }
    } finally {
      setInviteSending(false);
    }
  };

  const openAsGuest = (e: React.MouseEvent, bookingId: string) => {
    e.stopPropagation();
    window.open(`/dashboard?impersonate=${bookingId}`, "_blank");
  };

  // "Jul 28" — format court pour la plage de dates
  const fmtDay = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { month: "short", day: "numeric" });

  return (
    <div className="overflow-auto rounded-2xl bg-card shadow-sm border border-border/60 max-h-[70vh]">
      {inviteDraft && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => !inviteSending && setInviteDraft(null)}>
          <div className="w-full max-w-xl rounded-2xl bg-card shadow-xl border border-border p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-semibold text-sm">Invitation email — {inviteDraft.label}</div>
            <div className="text-xs text-muted-foreground">
              To: {inviteDraft.to}{inviteDraft.cc.length > 0 && <> · CC: {inviteDraft.cc.join(", ")}</>}
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Subject</span>
              <input className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={inviteDraft.subject}
                onChange={(e) => setInviteDraft((d) => d && { ...d, subject: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Message — <code className="text-[11px]">[[button]]</code> marks where the "Open my Guest Area" button goes (added at the end if you remove it)</span>
              <textarea className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm leading-relaxed" rows={12}
                value={inviteDraft.body}
                onChange={(e) => setInviteDraft((d) => d && { ...d, body: e.target.value })} />
            </label>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={inviteSending} onClick={() => setInviteDraft(null)}>Cancel</Button>
              <Button size="sm" disabled={inviteSending} onClick={confirmSendInvite}>
                {inviteSending ? "Sending…" : "Send invitation"}
              </Button>
            </div>
          </div>
        </div>
      )}
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted/80 backdrop-blur">
          <tr className="text-left">
            {["Event","Guest","Type","Dates","Payment","Actions"].map((h, i) => (
              <th key={i} className="px-3 py-2.5 text-[11px] uppercase tracking-wider font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {events.map((ev) => {
            const label = (`${ev.firstName ?? ""} ${ev.lastName ?? ""}`.trim() || ev.email);
            const isLive = showLive && categoryOf(ev) === "live";
            const payStatus = paymentForEvent(ev);
            const { paid, total } = paymentProgress(ev);
            const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
            const barColor = payStatus === "overdue" ? "#F36F63" : pct >= 100 ? "#8FC46A" : "#EFC75B";
            const flag = flagForNationality(natFor(ev));
            const [avBg, avInk] = avatarTint(label);
            const nights = ev.checkIn && ev.checkOut
              ? Math.round((new Date(`${ev.checkOut}T12:00:00`).getTime() - new Date(`${ev.checkIn}T12:00:00`).getTime()) / 86400000)
              : 0;
            const daysUntil = ev.checkIn
              ? Math.round((new Date(`${ev.checkIn}T12:00:00`).getTime() - new Date(`${todayIso}T12:00:00`).getTime()) / 86400000)
              : null;
            const proximity = daysUntil != null && daysUntil > 0 && daysUntil <= 14
              ? (daysUntil === 1 ? "tomorrow" : `in ${daysUntil} days`)
              : null;
            return (
              <tr
                key={ev.bookingId}
                className="border-t border-border hover:bg-muted/40 cursor-pointer"
                onClick={() => onRowClick(ev.bookingId)}
              >
                <td className="px-3 py-2">
                  <div className="inline-flex items-center gap-2">
                    <InlineNameCell
                      value={ev.retreatName || null}
                      placeholder="Event name"
                      onSave={(v) => onRenameBooking(ev.bookingId, { retreat_name: v ?? "" })}
                    />
                    {ev.isTest && (
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
                        Test
                      </span>
                    )}
                    {isLive && (
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold bg-green-100 text-green-800 border border-green-300">
                        Live
                      </span>
                    )}
                    {overlapIds?.has(ev.bookingId) && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-[#FFEAE7] text-[#A03028] border border-[#F36F63]/60"
                        title="This stay overlaps another booking — check the dates"
                      >
                        <AlertTriangle className="w-3 h-3" /> Overlap
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <button
                    type="button"
                    className="flex items-center gap-2.5 text-left group"
                    title="Open the guest file"
                    onClick={(e) => { e.stopPropagation(); onOpenGuest(ev); }}
                  >
                    <span
                      className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                      style={{ background: avBg, color: avInk }}
                    >
                      {initialsOf(label)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[#35532A] font-medium group-hover:underline truncate max-w-[180px]">{label}</span>
                      {flag && <span className="block text-[11px] text-muted-foreground leading-tight">{flag} {NAT_DEMONYMS[(natFor(ev) || "").toLowerCase()] ?? natFor(ev)}</span>}
                    </span>
                  </button>
                </td>
                <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                  <select
                    className="h-7 rounded-md border border-input bg-background px-1.5 text-xs"
                    value={ev.eventType}
                    onChange={(e) => onSetEventType(ev.bookingId, e.target.value)}
                  >
                    <option value="retreat">Retreat</option>
                    <option value="wedding">Wedding</option>
                    <option value="other">Other</option>
                    <option value="day_retreat">Day retreat</option>
                    <option value="in_house">In-house</option>
                  </select>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {ev.checkIn ? (
                    <>
                      <span className="font-medium tabular-nums">{fmtDay(ev.checkIn)} → {ev.checkOut ? fmtDay(ev.checkOut) : "?"}</span>
                      <span className="block text-[11px] text-muted-foreground leading-tight">
                        {nights > 0 && `${nights} night${nights === 1 ? "" : "s"}`}
                        {proximity && <span className="text-[#35532A] font-medium"> · {proximity}</span>}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {total > 0 ? (
                    <button
                      type="button"
                      className="block text-left w-32"
                      title="Open payments"
                      onClick={(e) => { e.stopPropagation(); onRowClick(ev.bookingId); }}
                    >
                      <span className="flex items-baseline justify-between text-[11px] leading-tight mb-1">
                        <span className="text-muted-foreground tabular-nums">{fmtMoney(paid)} / {fmtMoney(total)}</span>
                        <span className="font-bold tabular-nums" style={{ color: payStatus === "overdue" ? "#C0392B" : "#35532A" }}>{pct}%</span>
                      </span>
                      <span className="block h-1.5 rounded-full bg-muted overflow-hidden">
                        <span className="block h-full rounded-full" style={{ width: `${Math.max(pct, 2)}%`, background: barColor }} />
                      </span>
                      {payStatus === "overdue" && (
                        <span className="block text-[10px] font-semibold text-destructive mt-0.5">Overdue</span>
                      )}
                    </button>
                  ) : (
                    <PaymentBadge
                      status={payStatus}
                      onClick={(e) => { e.stopPropagation(); onRowClick(ev.bookingId); }}
                    />
                  )}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <div className="flex items-center gap-1.5 justify-end">
                    <div className="w-16 flex justify-center gap-0.5">
                      {!ev.invitationClaimed && (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            onClick={(e) => copyInvite(e, ev.invitationToken, ev.bookingId)}
                            aria-label="Copy invite link"
                            title="Copy invite link"
                          >
                            {copiedId === ev.bookingId ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            disabled={sendingInviteId === ev.bookingId}
                            onClick={(e) => sendInvite(e, ev.bookingId, label)}
                            aria-label="Send invitation email"
                            title="Send invitation email"
                          >
                            {sendingInviteId === ev.bookingId ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                          </Button>
                        </>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="min-w-[140px] justify-center"
                      onClick={(e) => openAsGuest(e, ev.bookingId)}
                      title="Open guest dashboard in a new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5 mr-1" />
                      Open as guest
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Delete ${label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteBooking(ev.bookingId, ev.email);
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}





function InlineNameCell({
  value,
  placeholder,
  onSave,
}: {
  value: string | null;
  placeholder: string;
  onSave: (next: string | null) => Promise<void> | void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(value ?? "");
  }, [value, editing]);

  const start = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDraft(value ?? "");
    setEditing(true);
  };

  const cancel = () => {
    setDraft(value ?? "");
    setEditing(false);
  };

  const commit = async () => {
    const trimmed = draft.trim();
    const next = trimmed.length ? trimmed : null;
    if (next === (value ?? null)) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
    } finally {
      setSaving(false);
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <Input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          else if (e.key === "Escape") { e.preventDefault(); cancel(); }
        }}
        onBlur={commit}
        disabled={saving}
        placeholder={placeholder}
        className="h-7 px-2 py-1 text-sm w-32"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      className="group inline-flex items-center gap-1 text-left hover:underline underline-offset-2"
      title="Click to edit"
    >
      <span>{value || <span className="text-muted-foreground italic">{placeholder}</span>}</span>
      <Pencil className="w-3 h-3 opacity-0 group-hover:opacity-60 transition-opacity" />
    </button>
  );
}


// Onglet Emails : quatre capsules — règles automatiques / templates (TOUS les
// emails guests, 4 sept 2026) / phrases (les blocs composés dynamiquement) /
// historique global des envois avec statut d'ouverture (15 sept 2026).
function EmailsView() {
  const [sub, setSub] = useState<"auto" | "manual" | "phrases" | "sent">("auto");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {([["auto", "Automatic emails"], ["manual", "Templates"], ["phrases", "Phrases"], ["sent", "Sent"]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setSub(k)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold border ${sub === k ? "bg-foreground text-background border-foreground" : "bg-card text-muted-foreground border-border hover:text-foreground"}`}>
            {label}
          </button>
        ))}
      </div>
      {sub === "auto" && (
        <>
          {/* Un seul chemin de confirmation, jamais deux emails (4 sept 2026) */}
          <div className="rounded-2xl border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Automatic payment confirmation.</span>{" "}
            When a Stripe payment arrives, the guest automatically receives the{" "}
            <button type="button" className="underline decoration-dotted text-foreground" onClick={() => setSub("manual")}>
              "Payment confirmation" template
            </button>{" "}
            with the invoice attached. If you enable a payment-received rule below, that rule is sent{" "}
            <span className="font-medium text-foreground">instead</span> — the guest never gets both. Payments marked
            paid manually (bank transfers) don't trigger anything automatic: use the booking's ✉️ button.
          </div>
          <AutomatedEmailsCard />
        </>
      )}
      {sub === "manual" && <ManualEmailTemplatesCard />}
      {sub === "phrases" && <EmailSnippetsCard />}
      {sub === "sent" && <SentEmailsCard />}
    </div>
  );
}
