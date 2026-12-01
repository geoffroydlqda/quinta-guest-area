/**
 * Page publique partenaire (1er déc 2026) — /partner/:token
 * Pont lecture seule vers MatriRoch (dashboard perso de Tommy Roch) : les
 * chiffres sont servis par l'edge function partner-summary (auth par token
 * app_settings.partner_share, agrégats par lieu/année, AUCUNE donnée guest).
 * Cette page existe parce que le HTML servi directement par *.supabase.co est
 * neutralisé par la passerelle (content-type text/plain + CSP sandbox) : la
 * version lisible vit donc ici, sur guest.quintamor.com ; l'automation de
 * Tommy consomme la même fonction en JSON (?format=json).
 */
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";

type Split = { total: number; rental: number; catering: number; extras: number; bar: number; service_credits: number };
type PropSummary = {
  revenue_excl_vat: Split;
  payments_incl_vat: {
    contracted: number; collected: number; outstanding: number;
    overdue: { amount: number; count: number };
    overdue_all_years: { amount: number; count: number };
  };
  events: { total: number; by_type: Record<string, number>; guests_expected: number; cancelled: number };
  occupancy: { season_start: string; season_end: string; season_nights_total: number; nights_occupied: number; pct: number; pct_incl_turnaround: number };
  revenue_by_month_incl_vat: { month: string; rental: number; catering: number; extras: number; bar: number; total: number; collected: number }[];
};
type Payload = { generated_at: string; year: string; years: string[]; properties: Record<string, PropSummary> };

const fmt0 = (v: number) => `${v < 0 ? "−" : ""}€${Math.abs(v).toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
const TITLES: Record<string, string> = { quinta: "Quinta do Amor", terra: "Terra da Paz", all: "Both locations" };
const EVENT_LABELS: [string, string][] = [
  ["retreat", "Retreats"], ["day_retreat", "Day retreats"], ["in_house", "In-house"], ["other", "Other"], ["wedding", "Weddings"],
];

function MiniRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline justify-between text-sm py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Section({ slug, d, year }: { slug: string; d: PropSummary; year: string }) {
  const months = d.revenue_by_month_incl_vat;
  return (
    <section className="space-y-3">
      <h2 className="font-semibold text-lg">{TITLES[slug] ?? slug}</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl bg-card border border-border p-4">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Revenue {year} · excl. VAT</div>
          <div className="text-2xl font-bold tabular-nums my-1">{fmt0(d.revenue_excl_vat.total)}</div>
          <MiniRow label="Rental" value={fmt0(d.revenue_excl_vat.rental)} />
          <MiniRow label="Catering" value={fmt0(d.revenue_excl_vat.catering)} />
          <MiniRow label="Extras" value={fmt0(d.revenue_excl_vat.extras)} />
          <MiniRow label="Bar" value={fmt0(d.revenue_excl_vat.bar)} />
          <MiniRow label="Service credits" value={fmt0(d.revenue_excl_vat.service_credits)} />
        </div>
        <div className="rounded-2xl bg-card border border-border p-4">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Collected · incl. VAT</div>
          <div className="text-2xl font-bold tabular-nums my-1">{fmt0(d.payments_incl_vat.collected)}</div>
          <MiniRow label="Contracted" value={fmt0(d.payments_incl_vat.contracted)} />
          <MiniRow label="Outstanding" value={fmt0(d.payments_incl_vat.outstanding)} />
          <MiniRow label={`Overdue (${d.payments_incl_vat.overdue.count})`} value={fmt0(d.payments_incl_vat.overdue.amount)} />
          <MiniRow label={`Overdue all years (${d.payments_incl_vat.overdue_all_years.count})`} value={fmt0(d.payments_incl_vat.overdue_all_years.amount)} />
        </div>
        <div className="rounded-2xl bg-card border border-border p-4">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Events {year}</div>
          <div className="text-2xl font-bold tabular-nums my-1">{d.events.total}</div>
          {EVENT_LABELS.map(([k, label]) => (
            <MiniRow key={k} label={label} value={d.events.by_type[k] ?? 0} />
          ))}
          <MiniRow label="Guests expected" value={d.events.guests_expected} />
          <MiniRow label="Cancelled" value={d.events.cancelled} />
          <MiniRow label="Season occupancy" value={`${Math.round(d.occupancy.pct)}% (${d.occupancy.nights_occupied}/${d.occupancy.season_nights_total} nights)`} />
        </div>
      </div>
      <div className="rounded-2xl bg-card border border-border overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-muted-foreground border-b border-border">
              <th className="text-left py-2 px-3">Month</th>
              <th className="text-right py-2 px-3">Rental</th>
              <th className="text-right py-2 px-3">Catering</th>
              <th className="text-right py-2 px-3">Extras</th>
              <th className="text-right py-2 px-3">Bar</th>
              <th className="text-right py-2 px-3">Total</th>
              <th className="text-right py-2 px-3">Collected</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className="border-b border-border/40 last:border-0">
                <td className="py-1.5 px-3">{m.month}</td>
                <td className="py-1.5 px-3 text-right tabular-nums">{m.rental ? fmt0(m.rental) : "·"}</td>
                <td className="py-1.5 px-3 text-right tabular-nums">{m.catering ? fmt0(m.catering) : "·"}</td>
                <td className="py-1.5 px-3 text-right tabular-nums">{m.extras ? fmt0(m.extras) : "·"}</td>
                <td className="py-1.5 px-3 text-right tabular-nums">{m.bar ? fmt0(m.bar) : "·"}</td>
                <td className="py-1.5 px-3 text-right tabular-nums font-semibold">{m.total ? fmt0(m.total) : "·"}</td>
                <td className="py-1.5 px-3 text-right tabular-nums">{m.collected ? fmt0(m.collected) : "·"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Monthly figures incl. VAT, by event check-in month.</p>
    </section>
  );
}

export default function PartnerSummary() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Payload | null>(null);
  const [year, setYear] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    setData(null);
    supabase.functions
      .invoke("partner-summary", { body: { key: token, ...(year ? { year } : {}) } })
      .then(({ data: d, error: e }) => {
        if (e || (d as { error?: string })?.error) setError("This link is not valid (or the key was rotated). Ask Geoffroy for a fresh one.");
        else setData(d as Payload);
      });
  }, [token, year]);

  if (error) return <div className="admin-ui min-h-screen flex items-center justify-center text-sm text-muted-foreground p-6">{error}</div>;
  if (!data) return <div className="admin-ui min-h-screen flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="admin-ui min-h-screen bg-background text-foreground">
      <div className="max-w-5xl mx-auto p-6 space-y-8">
        <header>
          <h1 className="text-xl font-bold">Grupo OHM — Partner summary</h1>
          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-2 flex-wrap">
            Read-only · no guest data · generated {data.generated_at.slice(0, 16).replace("T", " ")} UTC · year
            {data.years.map((y) => (
              <button key={y} type="button"
                className={y === data.year ? "font-bold text-foreground" : "underline underline-offset-2 hover:text-foreground"}
                onClick={() => setYear(y)}>{y}</button>
            ))}
          </p>
        </header>
        {(["quinta", "terra", "all"] as const).map((p) => data.properties[p] && (
          <Section key={p} slug={p} d={data.properties[p]} year={data.year} />
        ))}
        <footer className="text-xs text-muted-foreground pb-6">
          For automations (MatriRoch): fetch the partner-summary endpoint with your key and <code className="bg-muted px-1 rounded">format=json</code>.
          Bookings, invoices and payments live in the Quinta do Amor admin.
        </footer>
      </div>
    </div>
  );
}
