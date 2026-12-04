// partner-summary (1er déc 2026, demande Tommy Roch via Geoffroy) — pont
// lecture seule entre l'admin et MatriRoch (dashboard perso de Tommy).
// GET https://<project>.supabase.co/functions/v1/partner-summary?key=<token>
//   &year=2026           (défaut : année en cours, Europe/Lisbon)
//   &format=json|html    (défaut : html — page lisible ; json pour l'automation)
// Auth : token secret app_settings key='partner_share' (pattern investor_share).
// Contenu PAR LIEU (quinta / terra / all) et par année : revenus HT ventilés
// rental/catering/extras/bar/service credits, encaissé TTC + overdue, events
// par type + guests + occupation saison, revenus par mois. AUCUNE donnée
// guest (ni nom, ni email, ni booking individuel). Mêmes règles de calcul
// que le Dashboard admin (bookings test exclus ; annulés : argent encaissé
// conservé, échéances impayées ignorées, hors occupation/événements).
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const admin = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-partner-key",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

type Booking = {
  id: string; property: string | null; check_in_date: string | null; check_out_date: string | null;
  guest_count: number | null; event_type: string | null; is_test: boolean | null; cancelled_at: string | null;
  client_id: string | null; email: string | null;
};
type Inst = {
  booking_id: string; amount_due: number; amount_excl_vat: number | null;
  category: string | null; status: string; due_date: string | null;
  discount_reason: string | null;
};
type Tx = {
  booking_id: string | null; amount: number; amount_net: number | null;
  kind: string; category: string | null; pnl_month: string | null; date: string;
  amortize_months: number | null; reviewed: boolean | null;
};
type TargetVals = { net_revenue?: number; rental?: number; catering?: number; extras?: number } | null;
type Targets = Record<string, { season_start?: string; season_end?: string; net_revenue?: number; rental?: number; catering?: number; extras?: number }>;

const r2 = (v: number) => Math.round(v * 100) / 100;
const instHt = (i: Inst) => i.amount_excl_vat != null
  ? Number(i.amount_excl_vat)
  : Number(i.amount_due || 0) / (i.category === "catering" ? 1.13 : 1.23);

function summarise(allBookings: Booking[], insts: Inst[], txs: Tx[], checkInById: Map<string, string | null>, year: string, todayIso: string, targets: Targets | null, targetVals: TargetVals) {
  const fin = new Map(allBookings.filter((b) => !b.is_test).map((b) => [b.id, b]));
  const active = allBookings.filter((b) => !b.is_test && !b.cancelled_at);
  // Une échéance compte si son booking est actif, ou payée sur un annulé.
  const countsForMoney = (i: Inst) => {
    const b = fin.get(i.booking_id);
    if (!b) return false;
    return !b.cancelled_at || i.status === "paid";
  };
  const thisYear = insts.filter((i) =>
    countsForMoney(i) && (fin.get(i.booking_id)?.check_in_date || "").startsWith(year));

  // 1) Revenus HT ventilés (extras et bar séparés, contrairement à la carte admin).
  // Les échéances discount sont DISSOCIÉES par raison (1er déc 2026, demande
  // Geoffroy — cas Yuna/Lauren) : discount_reason='cancellation' = remboursement
  // partiel d'une annulation, le reste = service credits (gestes post-séjour).
  const rev = { rental: 0, catering: 0, extras: 0, bar: 0, service_credits: 0, cancellation_refunds: 0 };
  for (const i of thisYear) {
    const c = i.category === "catering" ? "catering"
      : i.category === "discount" ? (i.discount_reason === "cancellation" ? "cancellation_refunds" : "service_credits")
      : i.category === "bar" ? "bar"
      : (i.category === "rental" || !i.category) ? "rental" : "extras";
    rev[c as keyof typeof rev] += instHt(i);
  }
  const revTotal = rev.rental + rev.catering + rev.extras + rev.bar + rev.service_credits + rev.cancellation_refunds;

  // 2) Encaissé / dû TTC + overdue (année de check-in, comme le dashboard)
  const contracted = thisYear.reduce((s, i) => s + Number(i.amount_due || 0), 0);
  const collected = thisYear.filter((i) => i.status === "paid").reduce((s, i) => s + Number(i.amount_due || 0), 0);
  const outstanding = contracted - collected;
  const activeIds = new Set(active.map((b) => b.id));
  const overdueAll = insts.filter((i) => activeIds.has(i.booking_id) && i.status !== "paid" && i.due_date && i.due_date < todayIso);
  const overdueYear = overdueAll.filter((i) => (fin.get(i.booking_id)?.check_in_date || "").startsWith(year));

  // 3) Événements + occupation saison
  const ofYear = active.filter((b) => (b.check_in_date || "").startsWith(year));
  const byType: Record<string, number> = { retreat: 0, day_retreat: 0, in_house: 0, other: 0, wedding: 0 };
  let guests = 0;
  for (const b of ofYear) {
    const t = (b.event_type ?? "retreat") in byType ? (b.event_type ?? "retreat") : "other";
    byType[t] += 1;
    if (Number(b.guest_count) > 0) guests += Number(b.guest_count);
  }
  const cancelled = allBookings.filter((b) => !b.is_test && b.cancelled_at && (b.check_in_date || "").startsWith(year)).length;

  const seasonStart = targets?.[year]?.season_start ?? `${year}-05-01`;
  const seasonEnd = targets?.[year]?.season_end ?? `${year}-11-01`;
  const s = new Date(`${seasonStart}T12:00:00Z`);
  const e = new Date(`${seasonEnd}T12:00:00Z`);
  const totalNights = Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000));
  const occupied = new Set<string>();
  for (const b of active) {
    if (!b.check_in_date || !b.check_out_date) continue;
    const d = new Date(`${b.check_in_date}T12:00:00Z`);
    const endB = new Date(`${b.check_out_date}T12:00:00Z`);
    while (d < endB) {
      if (d >= s && d < e) occupied.add(d.toISOString().slice(0, 10));
      if (d > e) break;
      d.setUTCDate(d.getUTCDate() + 1);
    }
  }
  const turnaround = new Set<string>();
  for (const b of active) {
    if (!b.check_out_date) continue;
    const d = new Date(`${b.check_out_date}T12:00:00Z`);
    const iso = d.toISOString().slice(0, 10);
    if (d >= s && d < e && !occupied.has(iso)) turnaround.add(iso);
  }

  // 3ter) Clients récurrents (4 déc 2026, demande Geoffroy) : part des nuits
  // (métrique principale) et des events de l'année venant d'organisateurs
  // déjà présents l'année précédente. Organisateur = client_id, repli email —
  // utilisés UNIQUEMENT pour le calcul, jamais exposés (seuls comptes et %
  // sortent). Hors in-house (événements internes) et bookings internal+.
  const prevYear = String(Number(year) - 1);
  const orgOf = (b: Booking) => b.client_id ?? (b.email ?? "").toLowerCase().trim();
  const eligibleRet = (b: Booking) => !b.is_test && !b.cancelled_at
    && !!b.check_in_date && !!b.check_out_date
    && (b.event_type ?? "retreat") !== "in_house"
    && !(b.email ?? "").toLowerCase().startsWith("internal+");
  const prevOrgs = new Set(allBookings.filter((b) => eligibleRet(b) && (b.check_in_date ?? "").startsWith(prevYear)).map(orgOf));
  let retEvents = 0, retNights = 0, retRecEvents = 0, retRecNights = 0;
  if (prevOrgs.size) {
    for (const b of allBookings) {
      if (!eligibleRet(b) || !(b.check_in_date ?? "").startsWith(year)) continue;
      const n = Math.max(1, Math.round((new Date(`${b.check_out_date}T12:00:00Z`).getTime() - new Date(`${b.check_in_date}T12:00:00Z`).getTime()) / 86400000));
      retEvents += 1; retNights += n;
      if (prevOrgs.has(orgOf(b))) { retRecEvents += 1; retRecNights += n; }
    }
  }

  // 3bis) Coûts d'exploitation HT par catégorie (2 déc 2026, demande Tommy) —
  // mêmes règles que le P&L de l'onglet Finance / investor-report : dépenses
  // fin_transactions (kind='expense', catégorie posée), HT = amount_net sinon
  // |amount|, rattachement accrual = pnl_month, sinon check-in de l'event
  // rattaché, sinon date bancaire. Les dépenses immobilisées (amortize_months)
  // SORTENT des catégories et s'étalent en linéaire : ligne « Depreciation &
  // amortisation » = mois de `year` couverts par [achat, achat+n mois) —
  // aligné sur l'EBITDA/EBIT de l'admin (correctif 2 déc, écart relevé par
  // Geoffroy : v3 comptait l'immobilisation en entier l'année d'achat).
  const costByCat = new Map<string, number>();
  let costTotal = 0;
  let depTotal = 0;
  for (const t of txs) {
    if (t.kind !== "expense" || !t.category) continue;
    // Catégorie auto non confirmée (file To review de l'admin) : hors coûts
    // tant que Geoffroy n'a pas cliqué Confirm (v5, 2 déc 2026 — mêmes
    // règles que le P&L admin et l'investor update).
    if (!t.reviewed) continue;
    const accrual = t.pnl_month ? `${t.pnl_month}-01`
      : (t.booking_id ? (checkInById.get(t.booking_id) ?? t.date) : t.date);
    const v = t.amount_net != null ? Number(t.amount_net) : Math.abs(Number(t.amount));
    if (t.amortize_months && t.amortize_months > 0) {
      const ym = String(accrual).slice(0, 7);
      const startIdx = Number(ym.slice(0, 4)) * 12 + (Number(ym.slice(5, 7)) - 1);
      const yStart = Number(year) * 12;
      const months = Math.max(0, Math.min(startIdx + t.amortize_months, yStart + 12) - Math.max(startIdx, yStart));
      if (months > 0) depTotal += (v / t.amortize_months) * months;
      continue;
    }
    if (!String(accrual).startsWith(year)) continue;
    costTotal += v;
    costByCat.set(t.category, (costByCat.get(t.category) ?? 0) + v);
  }
  const costRows = [...costByCat.entries()].sort((a, b) => b[1] - a[1])
    .map(([category, amount]) => ({ category, amount: r2(amount) }));
  if (depTotal > 0.005) {
    costRows.push({ category: "Depreciation & amortisation", amount: r2(depTotal) });
    costTotal += depTotal;
  }

  // 4) Revenus par mois (TTC, mois du check-in — comme le graphe du dashboard)
  const months = Array.from({ length: 12 }, (_, m) => ({
    month: `${year}-${String(m + 1).padStart(2, "0")}`,
    rental: 0, catering: 0, extras: 0, bar: 0, total: 0, collected: 0,
  }));
  for (const i of thisYear) {
    const ci = fin.get(i.booking_id)?.check_in_date || "";
    const m = Number(ci.slice(5, 7)) - 1;
    if (m < 0 || m > 11) continue;
    const cat = i.category === "catering" ? "catering" : i.category === "extra" ? "extras" : i.category === "bar" ? "bar" : "rental";
    const amount = Number(i.amount_due || 0);
    months[m][cat as "rental" | "catering" | "extras" | "bar"] += amount;
    months[m].total += amount;
    if (i.status === "paid") months[m].collected += amount;
  }

  return {
    revenue_excl_vat: {
      total: r2(revTotal), rental: r2(rev.rental), catering: r2(rev.catering),
      extras: r2(rev.extras), bar: r2(rev.bar), service_credits: r2(rev.service_credits),
      cancellation_refunds: r2(rev.cancellation_refunds),
    },
    // Objectifs HT du business plan (app_settings targets/targets_terra) —
    // null si aucun objectif posé pour ce lieu/cette année.
    targets_excl_vat: targetVals ? {
      net_revenue: targetVals.net_revenue ?? null, rental: targetVals.rental ?? null,
      catering: targetVals.catering ?? null, extras: targetVals.extras ?? null,
    } : null,
    costs_excl_vat: {
      total: r2(costTotal),
      by_category: costRows,
    },
    result_excl_vat: r2(revTotal - costTotal),
    payments_incl_vat: {
      contracted: r2(contracted), collected: r2(collected), outstanding: r2(outstanding),
      overdue: { amount: r2(overdueYear.reduce((x, i) => x + Number(i.amount_due || 0), 0)), count: overdueYear.length },
      overdue_all_years: { amount: r2(overdueAll.reduce((x, i) => x + Number(i.amount_due || 0), 0)), count: overdueAll.length },
    },
    events: { total: ofYear.length, by_type: byType, guests_expected: guests, cancelled },
    occupancy: {
      season_start: seasonStart, season_end: seasonEnd, season_nights_total: totalNights,
      nights_occupied: occupied.size,
      pct: r2((occupied.size / totalNights) * 100),
      pct_incl_turnaround: r2(((occupied.size + turnaround.size) / totalNights) * 100),
    },
    // Part de l'année venant de clients déjà venus l'année d'avant — null
    // tant que l'année précédente n'a pas de données comparables.
    returning_clients: (prevOrgs.size > 0 && retEvents > 0) ? {
      vs_year: prevYear,
      events_total: retEvents, events_recurring: retRecEvents,
      events_pct: r2((retRecEvents / retEvents) * 100),
      nights_total: retNights, nights_recurring: retRecNights,
      nights_pct: r2((retRecNights / retNights) * 100),
    } : null,
    revenue_by_month_incl_vat: months.map((m) => ({
      month: m.month, rental: r2(m.rental), catering: r2(m.catering), extras: r2(m.extras),
      bar: r2(m.bar), total: r2(m.total), collected: r2(m.collected),
    })),
  };
}

type Summary = ReturnType<typeof summarise>;
const fmtEur = (v: number) => `€${v.toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

function htmlPage(year: string, years: string[], key: string, props: Record<string, Summary>, generatedAt: string) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const TITLES: Record<string, string> = { quinta: "Quinta do Amor", terra: "Terra da Paz", all: "Both locations" };
  const section = (slug: string, d: Summary) => `
  <section>
    <h2>${TITLES[slug] ?? slug}</h2>
    <div class="cards">
      <div class="card"><div class="lbl">Revenue ${esc(year)} · excl. VAT</div><div class="big">${fmtEur(d.revenue_excl_vat.total)}</div>
        <table class="mini">
          <tr><td>Rental</td><td>${fmtEur(d.revenue_excl_vat.rental)}</td></tr>
          <tr><td>Catering</td><td>${fmtEur(d.revenue_excl_vat.catering)}</td></tr>
          <tr><td>Extras</td><td>${fmtEur(d.revenue_excl_vat.extras)}</td></tr>
          <tr><td>Bar</td><td>${fmtEur(d.revenue_excl_vat.bar)}</td></tr>
          <tr><td>Service credits</td><td>${fmtEur(d.revenue_excl_vat.service_credits)}</td></tr>
          <tr><td>Cancellation refunds</td><td>${fmtEur(d.revenue_excl_vat.cancellation_refunds)}</td></tr>
          ${d.targets_excl_vat?.net_revenue != null ? `<tr><td>Target (net revenue)</td><td>${fmtEur(d.targets_excl_vat.net_revenue)}</td></tr>` : ""}
        </table></div>
      <div class="card"><div class="lbl">Operating costs · excl. VAT</div><div class="big">${fmtEur(d.costs_excl_vat.total)}</div>
        <table class="mini">
          ${d.costs_excl_vat.by_category.slice(0, 10).map((c) => `<tr><td>${esc(c.category)}</td><td>${fmtEur(c.amount)}</td></tr>`).join("")}
          <tr><td><b>Result (rev − costs)</b></td><td><b>${fmtEur(d.result_excl_vat)}</b></td></tr>
        </table></div>
      <div class="card"><div class="lbl">Collected · incl. VAT</div><div class="big">${fmtEur(d.payments_incl_vat.collected)}</div>
        <table class="mini">
          <tr><td>Contracted</td><td>${fmtEur(d.payments_incl_vat.contracted)}</td></tr>
          <tr><td>Outstanding</td><td>${fmtEur(d.payments_incl_vat.outstanding)}</td></tr>
          <tr><td>Overdue (${d.payments_incl_vat.overdue.count})</td><td>${fmtEur(d.payments_incl_vat.overdue.amount)}</td></tr>
          <tr><td>Overdue all years (${d.payments_incl_vat.overdue_all_years.count})</td><td>${fmtEur(d.payments_incl_vat.overdue_all_years.amount)}</td></tr>
        </table></div>
      <div class="card"><div class="lbl">Events ${esc(year)}</div><div class="big">${d.events.total}</div>
        <table class="mini">
          <tr><td>Retreats</td><td>${d.events.by_type.retreat}</td></tr>
          <tr><td>Day retreats</td><td>${d.events.by_type.day_retreat}</td></tr>
          <tr><td>In-house</td><td>${d.events.by_type.in_house}</td></tr>
          <tr><td>Other</td><td>${d.events.by_type.other}</td></tr>
          <tr><td>Weddings</td><td>${d.events.by_type.wedding}</td></tr>
          <tr><td>Guests expected</td><td>${d.events.guests_expected}</td></tr>
          <tr><td>Cancelled</td><td>${d.events.cancelled}</td></tr>
          <tr><td>Season occupancy</td><td>${d.occupancy.pct.toFixed(0)}% (${d.occupancy.nights_occupied}/${d.occupancy.season_nights_total} nights)</td></tr>
          ${d.returning_clients ? `<tr><td>Returning clients</td><td>${d.returning_clients.nights_pct.toFixed(0)}% of nights vs ${d.returning_clients.vs_year}</td></tr>` : ""}
        </table></div>
    </div>
    <table class="months">
      <tr><th>Month</th><th>Rental</th><th>Catering</th><th>Extras</th><th>Bar</th><th>Total</th><th>Collected</th></tr>
      ${d.revenue_by_month_incl_vat.map((m) => `<tr><td>${m.month}</td><td>${fmtEur(m.rental)}</td><td>${fmtEur(m.catering)}</td><td>${fmtEur(m.extras)}</td><td>${fmtEur(m.bar)}</td><td><b>${fmtEur(m.total)}</b></td><td>${fmtEur(m.collected)}</td></tr>`).join("")}
    </table>
    <div class="note">Monthly figures incl. VAT, by event check-in month.</div>
  </section>`;
  const yearLinks = years.map((y) => y === year
    ? `<b>${esc(y)}</b>`
    : `<a href="?key=${encodeURIComponent(key)}&year=${encodeURIComponent(y)}">${esc(y)}</a>`).join(" · ");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Grupo OHM — Partner summary ${esc(year)}</title>
<style>
  body{font-family:Inter,system-ui,sans-serif;margin:0;background:#F6F5F0;color:#26251F;padding:24px}
  h1{font-size:20px;margin:0 0 2px}h2{font-size:16px;margin:28px 0 10px}
  .sub{color:#77756A;font-size:12px;margin-bottom:6px}
  .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
  .card{background:#fff;border:1px solid #E4E2D8;border-radius:14px;padding:14px}
  .lbl{font-size:11px;color:#77756A;text-transform:uppercase;letter-spacing:.04em}
  .big{font-size:26px;font-weight:700;margin:4px 0 8px;font-variant-numeric:tabular-nums}
  table.mini{width:100%;font-size:12px;border-collapse:collapse}
  table.mini td{padding:2px 0;color:#55544B}table.mini td:last-child{text-align:right;font-variant-numeric:tabular-nums;color:#26251F}
  table.months{width:100%;margin-top:12px;background:#fff;border:1px solid #E4E2D8;border-radius:14px;border-collapse:separate;border-spacing:0;font-size:12px;overflow:hidden}
  table.months th,table.months td{padding:6px 10px;text-align:right;border-bottom:1px solid #F0EEE5}
  table.months th{font-size:10px;color:#77756A;text-transform:uppercase;letter-spacing:.04em}
  table.months th:first-child,table.months td:first-child{text-align:left}
  table.months tr:last-child td{border-bottom:none}
  .note{font-size:11px;color:#908E82;margin-top:4px}
  footer{margin-top:28px;font-size:11px;color:#908E82}
  code{background:#ECEAE0;padding:1px 5px;border-radius:5px}
  a{color:#4F6B3A}
</style></head><body>
<h1>Grupo OHM — Partner summary</h1>
<div class="sub">Read-only · year ${yearLinks} · generated ${esc(generatedAt.slice(0, 16).replace("T", " "))} UTC · no guest data</div>
${["quinta", "terra", "all"].map((p) => section(p, props[p])).join("")}
<footer>For automations (MatriRoch): same URL with <code>&amp;format=json</code> returns these figures as JSON.
Bookings, invoices and payments live in the Quinta do Amor admin.</footer>
</body></html>`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const key = String(url.searchParams.get("key") ?? req.headers.get("x-partner-key") ?? (body as { key?: string }).key ?? "");
    const { data: share } = await admin.from("app_settings").select("value").eq("key", "partner_share").maybeSingle();
    const expected = (share?.value as { token?: string } | null)?.token;
    if (!expected || !key || key !== expected) return json({ error: "Invalid key" }, 403);

    const [{ data: bookings }, { data: insts }, { data: settings }, { data: txsRaw }] = await Promise.all([
      admin.from("bookings").select("id,property,check_in_date,check_out_date,guest_count,event_type,is_test,cancelled_at,client_id,email"),
      admin.from("payment_installments").select("booking_id,amount_due,amount_excl_vat,category,status,due_date,discount_reason"),
      admin.from("app_settings").select("key,value").in("key", ["targets", "targets_terra"]),
      // Coûts d'exploitation (2 déc 2026) : lieu = fin_transactions.entity
      // (null = quinta, convention FinancePage). "all" = Quinta + Terra
      // STRICTEMENT ("Both locations") — Grupo Equilíbrio est une entité à
      // part, servie dans properties.equilibrio (correctif 2 déc : ses 57 k
      // de coûts noyaient le Result de Both, écart relevé par Geoffroy).
      admin.from("fin_transactions").select("booking_id,amount,amount_net,kind,category,entity,pnl_month,date,amortize_months,reviewed").eq("kind", "expense").not("category", "is", null),
    ]);
    const targets: Record<string, Targets | null> = { quinta: null, terra: null };
    for (const row of settings ?? []) {
      if (row.key === "targets") targets.quinta = row.value as Targets;
      if (row.key === "targets_terra") targets.terra = row.value as Targets;
    }

    const all = (bookings ?? []) as Booking[];
    const prop = (b: Booking) => b.property === "terra" ? "terra" : "quinta";
    const yearsSet = new Set<string>();
    for (const b of all) if (!b.is_test && b.check_in_date) yearsSet.add(b.check_in_date.slice(0, 4));
    const years = [...yearsSet].sort();
    const nowYear = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric" }).format(new Date());
    const yearReq = String(url.searchParams.get("year") ?? (body as { year?: string }).year ?? "");
    const year = years.includes(yearReq) ? yearReq : years.includes(nowYear) ? nowYear : (years[years.length - 1] ?? nowYear);
    const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date());

    const instArr = (insts ?? []) as Inst[];
    const txArr = (txsRaw ?? []) as (Tx & { entity: string | null })[];
    const checkInById = new Map<string, string | null>(all.map((b) => [b.id, b.check_in_date]));
    const quintaB = all.filter((b) => prop(b) === "quinta");
    const terraB = all.filter((b) => prop(b) === "terra");
    const idsOf = (bs: Booking[]) => new Set(bs.map((b) => b.id));
    const qIds = idsOf(quintaB), tIds = idsOf(terraB);
    const quintaTx = txArr.filter((t) => (t.entity ?? "quinta") === "quinta");
    const terraTx = txArr.filter((t) => t.entity === "terra");
    const bothTx = txArr.filter((t) => (t.entity ?? "quinta") === "quinta" || t.entity === "terra");
    const equilibrioTx = txArr.filter((t) => t.entity === "equilibrio");
    // Objectifs du business plan : quinta = app_settings.targets, terra =
    // targets_terra ; vue "all" = somme champ à champ (comme l'admin).
    const tv = (cfg: Targets | null): TargetVals => {
      const y = cfg?.[year];
      if (!y || (y.net_revenue == null && y.rental == null && y.catering == null && y.extras == null)) return null;
      return { net_revenue: y.net_revenue, rental: y.rental, catering: y.catering, extras: y.extras };
    };
    const tQ = tv(targets.quinta), tT = tv(targets.terra);
    const sumT = (a?: number, b?: number) => (a == null && b == null) ? undefined : (a ?? 0) + (b ?? 0);
    const tAll: TargetVals = (tQ || tT) ? {
      net_revenue: sumT(tQ?.net_revenue, tT?.net_revenue), rental: sumT(tQ?.rental, tT?.rental),
      catering: sumT(tQ?.catering, tT?.catering), extras: sumT(tQ?.extras, tT?.extras),
    } : null;
    const props: Record<string, Summary> = {
      quinta: summarise(quintaB, instArr.filter((i) => qIds.has(i.booking_id)), quintaTx, checkInById, year, todayIso, targets.quinta, tQ),
      terra: summarise(terraB, instArr.filter((i) => tIds.has(i.booking_id)), terraTx, checkInById, year, todayIso, targets.terra, tT),
      all: summarise(all, instArr, bothTx, checkInById, year, todayIso, targets.quinta, tAll),
      // Grupo Equilíbrio : coûts seulement (aucun booking/revenu dans l'outil).
      equilibrio: summarise([], [], equilibrioTx, checkInById, year, todayIso, null, null),
    };

    const generatedAt = new Date().toISOString();
    const format = String(url.searchParams.get("format") ?? (body as { format?: string }).format ?? "html");
    if (format === "json" || req.method === "POST") {
      return json({ generated_at: generatedAt, year, years, properties: props });
    }
    return new Response(htmlPage(year, years, key, props, generatedAt), {
      headers: { ...corsHeaders, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (e) {
    console.error("partner-summary error:", String((e as Error)?.message ?? e));
    return json({ error: "Internal error" }, 500);
  }
});
