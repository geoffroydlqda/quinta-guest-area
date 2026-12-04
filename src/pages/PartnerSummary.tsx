/**
 * Page publique partenaire (1er déc 2026) — /partner/:token
 * Pont lecture seule vers MatriRoch (dashboard perso de Tommy Roch) : les
 * chiffres sont servis par l'edge function partner-summary (auth par token
 * app_settings.partner_share, agrégats par lieu/année, AUCUNE donnée guest).
 * Cette page existe parce que le HTML servi directement par *.supabase.co est
 * neutralisé par la passerelle (content-type text/plain + CSP sandbox) : la
 * version lisible vit donc ici, sur guest.quintamor.com ; l'automation de
 * Tommy consomme la même fonction en JSON (?format=json).
 * Redesign 1er déc (demande Geoffroy) : UN lieu à la fois, switchers
 * segmentés Lieu + Année bien visibles, couleurs des catégories reprises du
 * Dashboard admin (rental #8FC46A / catering #6EA6FF / extras #EF9455 /
 * bar #B08CF8), barre de composition, icônes de cartes assorties.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { CalendarDays, Euro, Info, Loader2, MapPin, TrendingUp, Users } from "lucide-react";

type Split = { total: number; rental: number; catering: number; extras: number; bar: number; service_credits: number; cancellation_refunds: number };
type TargetVals = { net_revenue: number | null; rental: number | null; catering: number | null; extras: number | null } | null;
type PropSummary = {
  revenue_excl_vat: Split;
  targets_excl_vat?: TargetVals;
  costs_excl_vat?: { total: number; by_category: { category: string; amount: number }[] };
  result_excl_vat?: number;
  payments_incl_vat: {
    contracted: number; collected: number; outstanding: number;
    overdue: { amount: number; count: number };
    overdue_all_years: { amount: number; count: number };
  };
  events: { total: number; by_type: Record<string, number>; guests_expected: number; cancelled: number };
  occupancy: { season_start: string; season_end: string; season_nights_total: number; nights_occupied: number; pct: number; pct_incl_turnaround: number };
  returning_clients?: { vs_year: string; events_total: number; events_recurring: number; events_pct: number; nights_total: number; nights_recurring: number; nights_pct: number } | null;
  revenue_by_month_incl_vat: { month: string; rental: number; catering: number; extras: number; bar: number; total: number; collected: number }[];
};
type Payload = { generated_at: string; year: string; years: string[]; properties: Record<string, PropSummary> };

const fmt0 = (v: number) => `${v < 0 ? "−" : ""}€${Math.abs(v).toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Couleurs des catégories de revenus — mêmes que DashboardCharts / carte
// Revenue de l'admin, pour que Tommy voie la même langue visuelle.
const CAT_COLORS = { rental: "#8FC46A", catering: "#6EA6FF", extras: "#EF9455", bar: "#B08CF8" } as const;
const LOCATIONS: { key: string; label: string; dot: string | null }[] = [
  { key: "quinta", label: "Quinta do Amor", dot: "#8FC46A" },
  { key: "terra", label: "Terra da Paz", dot: "#F08CB4" },
  { key: "all", label: "Both", dot: null },
];
const EVENT_ROWS: { key: string; label: string; css: string }[] = [
  { key: "retreat", label: "Retreats", css: "var(--evt-retreat)" },
  { key: "day_retreat", label: "Day retreats", css: "var(--evt-day)" },
  { key: "in_house", label: "In-house", css: "var(--evt-inhouse)" },
  { key: "other", label: "Other", css: "var(--evt-other)" },
  { key: "wedding", label: "Weddings", css: "var(--evt-wedding)" },
];

function Segmented<T extends string>({ options, value, onChange }: {
  options: { key: T; label: string; dot?: string | null }[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-full bg-muted p-1 gap-0.5">
      {options.map((o) => (
        <button key={o.key} type="button" onClick={() => onChange(o.key)}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#679E3F]/50 ${
            o.key === value ? "bg-card font-semibold shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
          }`}>
          {o.dot && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: o.dot }} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <div className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground font-medium">{children}</div>;
}

function Row({ dot, label, value, strong, hint, target }: { dot?: string; label: string; value: ReactNode; strong?: boolean; hint?: string; target?: number | null }) {
  return (
    <div className="flex items-center gap-2 text-sm py-[3px]">
      {dot ? <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: dot }} />
        : <span className="w-2.5 shrink-0" />}
      <span className="text-muted-foreground flex-1 inline-flex items-center gap-1">
        {label}
        {hint && (
          <span className="group relative inline-flex cursor-help" tabIndex={0} aria-label={hint}>
            <Info className="w-3.5 h-3.5 text-muted-foreground/60" />
            <span className="pointer-events-none absolute left-1/2 bottom-full mb-1.5 -translate-x-1/2 w-56 rounded-lg bg-foreground text-background text-xs leading-snug px-2.5 py-1.5 opacity-0 scale-95 transition-all group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100 shadow-lg z-10 text-left normal-case tracking-normal">
              {hint}
            </span>
          </span>
        )}
      </span>
      <span className={`tabular-nums ${strong ? "font-semibold" : ""}`}>
        {value}
        {target != null && <span className="text-xs text-muted-foreground"> / {fmt0(target)}</span>}
      </span>
    </div>
  );
}

export default function PartnerSummary() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Payload | null>(null);
  const [year, setYear] = useState<string | null>(null);
  const [loc, setLoc] = useState<string>("all");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    supabase.functions
      .invoke("partner-summary", { body: { key: token, ...(year ? { year } : {}) } })
      .then(({ data: d, error: e }) => {
        if (e || (d as { error?: string })?.error) setError("This link is not valid (or the key was rotated). Ask Geoffroy for a fresh one.");
        else setData(d as Payload);
      });
  }, [token, year]);

  if (error) return <div className="admin-ui min-h-screen flex items-center justify-center text-sm text-muted-foreground p-6">{error}</div>;
  if (!data) return <div className="admin-ui min-h-screen flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const d = data.properties[loc] ?? data.properties.all;
  const rev = d.revenue_excl_vat;
  const pay = d.payments_incl_vat;
  const segs = [
    { key: "rental", label: "Rental", v: rev.rental },
    { key: "catering", label: "Catering", v: rev.catering },
    { key: "extras", label: "Extras", v: rev.extras },
    { key: "bar", label: "Bar", v: rev.bar },
  ] as const;
  const posTotal = segs.reduce((s, x) => s + Math.max(0, x.v), 0);
  const targets = d.targets_excl_vat ?? null;
  const targetByKey: Record<string, number | null> = {
    rental: targets?.rental ?? null, catering: targets?.catering ?? null,
    extras: targets?.extras ?? null, bar: null,
  };
  const costs = d.costs_excl_vat ?? { total: 0, by_category: [] };
  const result = d.result_excl_vat ?? (rev.total - costs.total);
  const maxCost = Math.max(1, ...costs.by_category.map((c) => c.amount));
  const collectedPct = pay.contracted > 0 ? Math.min(100, (pay.collected / pay.contracted) * 100) : 0;
  const maxMonth = Math.max(1, ...d.revenue_by_month_incl_vat.map((m) => m.total));

  return (
    <div className="admin-ui min-h-screen bg-background text-foreground">
      <div className="max-w-5xl mx-auto px-5 py-8 space-y-6">

        <header className="space-y-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Grupo OHM — Partner summary</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Read-only · no guest data · generated {data.generated_at.slice(0, 16).replace("T", " ")} UTC
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-muted-foreground" />
              <Segmented options={LOCATIONS.map((l) => ({ key: l.key, label: l.label, dot: l.dot }))} value={loc} onChange={setLoc} />
            </div>
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-muted-foreground" />
              <Segmented options={data.years.map((y) => ({ key: y, label: y }))} value={data.year} onChange={(y) => setYear(y)} />
            </div>
          </div>
        </header>

        <div className="grid gap-4 md:grid-cols-3">
          {/* ---- Revenue ---- */}
          <section className="rounded-2xl bg-card border border-border/60 shadow-sm p-5">
            <div className="flex items-start justify-between gap-2">
              <Label>Revenue {data.year} · excl. VAT</Label>
              <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-[#EAF6DF] text-[#679E3F]"><Euro className="w-4 h-4" /></span>
            </div>
            <div className="text-[28px] leading-9 font-bold tabular-nums mt-1">{fmt0(rev.total)}</div>
            {targets?.net_revenue != null && targets.net_revenue > 0 && (
              <div className="text-xs text-muted-foreground mt-0.5">
                {Math.round((rev.total / targets.net_revenue) * 100)}% of {fmt0(targets.net_revenue)} target
              </div>
            )}
            {posTotal > 0 && (
              <div className="mt-3 mb-2 h-2 flex gap-[2px] rounded-full overflow-hidden">
                {segs.filter((s) => s.v > 0).map((s) => (
                  <div key={s.key} style={{ width: `${(s.v / posTotal) * 100}%`, background: CAT_COLORS[s.key] }} />
                ))}
              </div>
            )}
            <div className="mt-1">
              {segs.map((s) => <Row key={s.key} dot={CAT_COLORS[s.key]} label={s.label} value={fmt0(s.v)} target={targetByKey[s.key]} />)}
              {Math.abs(rev.service_credits) > 0.005 && (
                <Row label="Service credits" hint="Goodwill reductions granted after the stay for service issues — they reduce net revenue."
                  value={<span className="text-destructive">{fmt0(rev.service_credits)}</span>} />
              )}
              {Math.abs(rev.cancellation_refunds ?? 0) > 0.005 && (
                <Row label="Cancellation refunds" hint="Partial refunds on cancelled bookings (the retained fee stays in Rental) — not related to service quality."
                  value={<span className="text-destructive">{fmt0(rev.cancellation_refunds)}</span>} />
              )}
            </div>
          </section>

          {/* ---- Collected ---- */}
          <section className="rounded-2xl bg-card border border-border/60 shadow-sm p-5">
            <div className="flex items-start justify-between gap-2">
              <Label>Collected · incl. VAT</Label>
              <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-[#EDF5FF] text-[#4a86e0]"><TrendingUp className="w-4 h-4" /></span>
            </div>
            <div className="text-[28px] leading-9 font-bold tabular-nums mt-1">{fmt0(pay.collected)}</div>
            <div className="mt-3 mb-2 h-2 rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-[#4a86e0]" style={{ width: `${collectedPct}%` }} />
            </div>
            <div className="text-xs text-muted-foreground mb-1">{Math.round(collectedPct)}% of {fmt0(pay.contracted)} contracted</div>
            <div className="mt-1">
              <Row label="Outstanding" value={fmt0(pay.outstanding)} />
              <Row label={`Overdue (${pay.overdue.count})`} value={<span className={pay.overdue.amount > 0 ? "text-destructive font-medium" : ""}>{fmt0(pay.overdue.amount)}</span>} />
              <Row label={`Overdue all years (${pay.overdue_all_years.count})`} value={<span className={pay.overdue_all_years.amount > 0 ? "text-destructive font-medium" : ""}>{fmt0(pay.overdue_all_years.amount)}</span>} />
            </div>
          </section>

          {/* ---- Events & occupancy ---- */}
          <section className="rounded-2xl bg-card border border-border/60 shadow-sm p-5">
            <div className="flex items-start justify-between gap-2">
              <Label>Events {data.year}</Label>
              <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-[#FFEFF6] text-[#d16a9f]"><Users className="w-4 h-4" /></span>
            </div>
            <div className="text-[28px] leading-9 font-bold tabular-nums mt-1">
              {d.events.total}
              <span className="text-sm font-normal text-muted-foreground ml-2">{d.events.guests_expected} guests{d.events.cancelled > 0 ? ` · ${d.events.cancelled} cancelled` : ""}</span>
            </div>
            <div className="mt-3">
              {EVENT_ROWS.filter((r) => (d.events.by_type[r.key] ?? 0) > 0).map((r) => (
                <Row key={r.key} dot={r.css} label={r.label} value={d.events.by_type[r.key]} />
              ))}
            </div>
            <div className="mt-3 pt-3 border-t border-border/60">
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-muted-foreground">Season occupancy</span>
                <span className="tabular-nums font-semibold">{Math.round(d.occupancy.pct)}%</span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-[#8FC46A]" style={{ width: `${Math.min(100, d.occupancy.pct)}%` }} />
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {d.occupancy.nights_occupied}/{d.occupancy.season_nights_total} nights · {Math.round(d.occupancy.pct_incl_turnaround)}% incl. turnaround
              </div>
            </div>
            {/* Clients récurrents (4 déc 2026, demande Geoffroy) : % de nuits
                venant d'organisateurs déjà venus l'année précédente. */}
            {d.returning_clients && (
              <div className="mt-3 pt-3 border-t border-border/60">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-muted-foreground">Returning clients</span>
                  <span className="tabular-nums font-semibold">{Math.round(d.returning_clients.nights_pct)}%</span>
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  of booked nights from organisers who already hosted in {d.returning_clients.vs_year} · {Math.round(d.returning_clients.events_pct)}% of events ({d.returning_clients.events_recurring}/{d.returning_clients.events_total})
                </div>
              </div>
            )}
          </section>
        </div>

        {/* ---- Operating costs (P&L côté dépenses, demande Tommy 2 déc) ---- */}
        {costs.by_category.length > 0 && (
          <section className="rounded-2xl bg-card border border-border/60 shadow-sm overflow-hidden">
            <div className="flex items-baseline justify-between gap-2 px-5 pt-4 pb-2 flex-wrap">
              <Label>Operating costs {data.year} · excl. VAT</Label>
              <div className="flex items-baseline gap-4 text-sm">
                <span><span className="text-muted-foreground">Total </span><b className="tabular-nums">{fmt0(costs.total)}</b></span>
                <span>
                  <span className="text-muted-foreground">Result </span>
                  <b className={`tabular-nums ${result >= 0 ? "text-[#35532A]" : "text-destructive"}`}>{fmt0(result)}</b>
                </span>
              </div>
            </div>
            <div className="px-5 pb-4">
              {costs.by_category.map((c) => (
                <div key={c.category} className="flex items-center gap-3 py-[3px] text-sm border-t border-border/40 first:border-0">
                  <span className="text-muted-foreground w-64 shrink-0 truncate" title={c.category}>{c.category}</span>
                  <span className="flex-1 h-2.5 rounded-sm overflow-hidden">
                    <span className="block h-full rounded-sm bg-[#D98E73]" style={{ width: `${(c.amount / maxCost) * 100}%`, minWidth: c.amount > 0 ? 3 : 0 }} />
                  </span>
                  <span className="tabular-nums whitespace-nowrap">{fmt0(c.amount)}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground px-5 pb-4 -mt-1">
              Spend by category, accrual basis — same rules as the admin P&L (capex spread as depreciation). Result = revenue − operating costs, indicative.
              {loc === "all" ? " Both = Quinta do Amor + Terra da Paz; Grupo Equilíbrio is reported separately in the JSON feed." : ""}
            </p>
          </section>
        )}

        {/* ---- Revenue by month ---- */}
        <section className="rounded-2xl bg-card border border-border/60 shadow-sm overflow-hidden">
          <div className="flex items-baseline justify-between gap-2 px-5 pt-4 pb-2 flex-wrap">
            <Label>Revenue by month · incl. VAT, by event check-in</Label>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              {segs.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ background: CAT_COLORS[s.key] }} />{s.label}
                </span>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <tbody>
                {d.revenue_by_month_incl_vat.map((m, i) => (
                  <tr key={m.month} className="border-t border-border/40">
                    <td className="py-1.5 pl-5 pr-2 w-12 text-muted-foreground">{MONTHS[i]}</td>
                    <td className="py-1.5 pr-3 w-full">
                      <div className="h-3.5 flex gap-[1.5px] rounded-sm overflow-hidden" style={{ width: `${(m.total / maxMonth) * 100}%`, minWidth: m.total > 0 ? 3 : 0 }}>
                        {(["rental", "catering", "extras", "bar"] as const).filter((k) => m[k] > 0).map((k) => (
                          <div key={k} style={{ width: `${(m[k] / m.total) * 100}%`, background: CAT_COLORS[k] }} />
                        ))}
                      </div>
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap font-semibold">{m.total ? fmt0(m.total) : <span className="text-muted-foreground/40 font-normal">·</span>}</td>
                    <td className="py-1.5 pr-5 text-right tabular-nums whitespace-nowrap text-xs text-muted-foreground w-36">
                      {m.total ? `${fmt0(m.collected)} collected` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="text-xs text-muted-foreground pb-4">
          For automations (MatriRoch): fetch the partner-summary endpoint with your key and <code className="bg-muted px-1.5 py-0.5 rounded">format=json</code>.
          Bookings, invoices and payments live in the Quinta do Amor admin.
        </footer>
      </div>
    </div>
  );
}
