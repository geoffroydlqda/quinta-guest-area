import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Plus, Package, Moon, UtensilsCrossed } from "lucide-react";
import { applyPricingRow, getVatDefaults } from "@/lib/pricing";

/**
 * Onglet Products (12 août 2026) — catalogue des services facturables
 * (massages, dégustations, ménage extra, nuits supplémentaires…).
 * Chaque produit : nom, catégorie de paiement (rental/catering/extra),
 * TVA par défaut, prix TTC par défaut (optionnel), unité, actif.
 * Les produits se sélectionnent ensuite à la création d'un paiement sur la
 * fiche guest — TVA et prix restent modifiables ligne par ligne.
 */
export type Product = {
  id: string; name: string; category: "rental" | "catering" | "extra";
  default_vat: number; default_price: number | null; unit: string | null;
  active: boolean; notes: string | null;
};

const CATEGORIES = ["extra", "catering", "rental"] as const;
const CAT_LABEL: Record<string, string> = { extra: "Extra", catering: "Catering", rental: "Rental" };
const VATS = [0, 6, 13, 23];

/**
 * Tarifs structurels (7 déc 2026, demande Geoffroy) : les nuits de location
 * (haute/basse saison) et les barèmes catering (pricing_settings) sont visibles
 * et éditables ici, au-dessus du catalogue de produits. Le prix des nuits
 * préremplit le Total rental price à la création d'un booking.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MEALS = ["breakfast", "lunch", "dinner", "fullBoard"] as const;
const MEAL_LABEL: Record<string, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", fullBoard: "Full board" };
const DIETS = ["vegetarian", "meat_dinner", "meat_lunch_dinner"] as const;
const DIET_LABEL: Record<string, string> = {
  vegetarian: "Vegetarian",
  meat_dinner: "Meat/fish for dinner",
  meat_lunch_dinner: "Meat/fish lunch + dinner",
};

type FoodGrid = Record<string, Record<string, string>>; // diet -> meal -> valeur saisie

const DEFAULT_PKG_ROWS = [3, 4, 5, 6, 7];

function PricingSettingsCards() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  // Forfaits de location : une ligne par durée (nuits), prix du SÉJOUR en € TVAC
  // par saison — pas un prix par nuit (brochure : 3 nuits → X €, … 7 nuits → Y €).
  const [pkg, setPkg] = useState<Record<string, { high: string; low: string }>>(
    Object.fromEntries(DEFAULT_PKG_ROWS.map((n) => [String(n), { high: "", low: "" }]))
  );
  const [newNights, setNewNights] = useState("");
  const [highMonths, setHighMonths] = useState<number[]>([5, 6, 7, 8, 9, 10]);
  const [savingNights, setSavingNights] = useState(false);
  // Catering : une grille par clé (food = base 2026, food_2027, …)
  const [foodGrids, setFoodGrids] = useState<Record<string, FoodGrid>>({});
  const [savingFood, setSavingFood] = useState<string | null>(null);
  // TVA par défaut rental/catering (clé vat_defaults) — sauvegarde immédiate au
  // changement du select ; le taux reste modifiable sur chaque paiement.
  const [vatDef, setVatDef] = useState<{ rental: number; catering: number }>(getVatDefaults());

  const saveVatDefaults = async (next: { rental: number; catering: number }) => {
    const prev = vatDef;
    setVatDef(next);
    const { error } = await supabase.from("pricing_settings")
      .upsert({ key: "vat_defaults", value: next, updated_at: new Date().toISOString() });
    if (error) {
      setVatDef(prev);
      toast({ title: "Save failed", description: error.message, variant: "destructive" });
      return;
    }
    applyPricingRow("vat_defaults", next);
    toast({ title: "Default VAT saved" });
  };

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from("pricing_settings").select("key, value");
      if (error) toast({ title: "Pricing load failed", description: error.message, variant: "destructive" });
      const grids: Record<string, FoodGrid> = {};
      for (const row of data ?? []) {
        const v = (row.value ?? {}) as any;
        if (row.key === "rental_nights") {
          const rows: Record<string, { high: string; low: string }> =
            Object.fromEntries(DEFAULT_PKG_ROWS.map((n) => [String(n), { high: "", low: "" }]));
          for (const season of ["high", "low"] as const) {
            for (const [n, price] of Object.entries((v?.[season] ?? {}) as Record<string, unknown>)) {
              if (!rows[n]) rows[n] = { high: "", low: "" };
              if (typeof price === "number") rows[n][season] = String(price);
            }
          }
          setPkg(rows);
          if (Array.isArray(v.high_months) && v.high_months.length > 0) setHighMonths(v.high_months);
        }
        if (row.key === "vat_defaults") {
          setVatDef({
            rental: typeof v.rental === "number" && VATS.includes(v.rental) ? v.rental : 23,
            catering: typeof v.catering === "number" && VATS.includes(v.catering) ? v.catering : 13,
          });
        }
        // Barèmes catering Quinta (les clés *_terra restent gérées à part le jour où elles existent)
        if (row.key === "food" || /^food_\d{4}$/.test(row.key)) {
          const grid: FoodGrid = {};
          for (const diet of DIETS) {
            grid[diet] = {};
            for (const meal of MEALS) grid[diet][meal] = v?.[diet]?.[meal] != null ? String(v[diet][meal]) : "";
          }
          grids[row.key] = grid;
        }
      }
      setFoodGrids(grids);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveNights = async () => {
    setSavingNights(true);
    const grids: { high: Record<string, number>; low: Record<string, number> } = { high: {}, low: {} };
    for (const [n, row] of Object.entries(pkg)) {
      for (const season of ["high", "low"] as const) {
        const raw = row[season].trim();
        if (raw !== "" && Number.isFinite(Number(raw)) && Number(raw) > 0) grids[season][n] = Number(raw);
      }
    }
    const value = {
      high: grids.high,
      low: grids.low,
      high_months: [...highMonths].sort((a, b) => a - b),
    };
    const { error } = await supabase.from("pricing_settings")
      .upsert({ key: "rental_nights", value, updated_at: new Date().toISOString() });
    setSavingNights(false);
    if (error) { toast({ title: "Save failed", description: error.message, variant: "destructive" }); return; }
    applyPricingRow("rental_nights", value);
    toast({ title: "Rental packages saved" });
  };

  const addDuration = () => {
    const n = Number(newNights);
    if (!Number.isInteger(n) || n < 1 || n > 60) { toast({ title: "Enter a number of nights (1–60)", variant: "destructive" }); return; }
    setPkg((p) => (p[String(n)] ? p : { ...p, [String(n)]: { high: "", low: "" } }));
    setNewNights("");
  };

  const saveFood = async (key: string) => {
    const grid = foodGrids[key];
    if (!grid) return;
    for (const diet of DIETS) for (const meal of MEALS) {
      if (grid[diet][meal].trim() === "" || !Number.isFinite(Number(grid[diet][meal]))) {
        toast({ title: "All prices required", description: "Every cell needs a number (per person, € incl. VAT).", variant: "destructive" });
        return;
      }
    }
    setSavingFood(key);
    const value: any = {};
    for (const diet of DIETS) {
      value[diet] = {};
      for (const meal of MEALS) value[diet][meal] = Number(grid[diet][meal]);
    }
    const { error } = await supabase.from("pricing_settings")
      .upsert({ key, value, updated_at: new Date().toISOString() });
    setSavingFood(null);
    if (error) { toast({ title: "Save failed", description: error.message, variant: "destructive" }); return; }
    applyPricingRow(key, value);
    toast({ title: `Catering pricing saved (${key === "food" ? "base" : key.slice(5)})` });
  };

  const foodKeys = Object.keys(foodGrids).sort(); // "food" avant "food_2027"

  if (loading) {
    return <div className="rounded-2xl border border-border/60 bg-card p-4 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-4">
      {/* Forfaits de location par durée, haute / basse saison */}
      <div className="rounded-2xl border border-border/60 bg-card shadow-sm p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-[#35532A] shrink-0" />
              <h3 className="text-sm font-semibold">Rental packages — per stay length</h3>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Package price for the whole stay (€ incl. VAT) — prefills the rental price when you create a booking.
            </p>
          </div>
          <Button size="sm" className="h-8 px-4 shrink-0" onClick={saveNights} disabled={savingNights}>
            {savingNights ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}
          </Button>
        </div>
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-[minmax(0,26rem)_1fr]">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="py-1 pr-2 font-semibold">Stay</th>
                <th className="py-1 pr-2 font-semibold text-right">High season (€)</th>
                <th className="py-1 font-semibold text-right">Low season (€)</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(pkg).map(Number).sort((a, b) => a - b).map((n) => (
                <tr key={n} className="border-t border-border/40">
                  <td className="py-1 pr-2 whitespace-nowrap font-medium">{n} night{n > 1 ? "s" : ""}</td>
                  {(["high", "low"] as const).map((season) => (
                    <td key={season} className={`py-1 ${season === "high" ? "pr-2" : ""}`}>
                      <Input type="number" min="0" step="1" value={pkg[String(n)][season]} placeholder="not set"
                        onChange={(e) => setPkg((p) => ({ ...p, [String(n)]: { ...p[String(n)], [season]: e.target.value } }))}
                        className="h-8 w-full text-right placeholder:italic placeholder:text-muted-foreground/50" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border/40">
                <td colSpan={3} className="pt-2">
                  <div className="flex items-center gap-1.5">
                    <Input type="number" min="1" max="60" value={newNights} placeholder="nights"
                      onChange={(e) => setNewNights(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") addDuration(); }}
                      className="h-8 w-24 placeholder:italic placeholder:text-muted-foreground/50" />
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={addDuration}>
                      <Plus className="w-3.5 h-3.5 mr-1" /> Add duration
                    </Button>
                  </div>
                </td>
              </tr>
            </tfoot>
          </table>
          <div className="space-y-4 md:border-l md:border-border/50 md:pl-6">
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">High season months</div>
              <div className="grid grid-cols-6 gap-1 max-w-[20rem]">
                {MONTHS.map((m, i) => {
                  const n = i + 1;
                  const on = highMonths.includes(n);
                  return (
                    <button key={m} type="button"
                      onClick={() => setHighMonths((arr) => on ? arr.filter((x) => x !== n) : [...arr, n])}
                      className={`rounded-md px-1 py-1.5 text-[11px] font-medium border text-center transition-colors ${
                        on ? "bg-[#35532A] text-white border-[#35532A]" : "bg-background text-muted-foreground border-input hover:border-[#35532A]/50"
                      }`}>
                      {m}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">
                A stay's season = the majority of its nights (check-in included, check-out excluded; tie → high).
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Default VAT — rental</div>
              <div className="flex items-center gap-2">
                <select
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  value={String(vatDef.rental)}
                  onChange={(e) => saveVatDefaults({ ...vatDef, rental: Number(e.target.value) })}>
                  {VATS.map((v) => <option key={v} value={v}>{v}%</option>)}
                </select>
                <span className="text-[11px] text-muted-foreground">applied to rental payments (30/70 plan…) — saved instantly, editable per payment</span>
              </div>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          An empty cell means no package for that length — nothing is prefilled when creating a booking.
        </p>
      </div>

      {/* Catering par millésime */}
      <div className="rounded-2xl border border-border/60 bg-card shadow-sm p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <UtensilsCrossed className="w-4 h-4 text-[#35532A] shrink-0" />
              <h3 className="text-sm font-semibold">Catering pricing</h3>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              € per person per day, incl. VAT — used by the guest Food tab and catering suggestions.
            </p>
          </div>
          <label className="flex items-center gap-1.5 shrink-0 text-[11px] text-muted-foreground">
            Default VAT
            <select
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
              value={String(vatDef.catering)}
              onChange={(e) => saveVatDefaults({ ...vatDef, catering: Number(e.target.value) })}>
              {VATS.map((v) => <option key={v} value={v}>{v}%</option>)}
            </select>
          </label>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {foodKeys.map((key) => (
            <div key={key} className="rounded-xl border border-border/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold">{key === "food" ? "Base (2026)" : `From ${key.slice(5)}`}</div>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => saveFood(key)} disabled={savingFood === key}>
                  {savingFood === key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Save"}
                </Button>
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="py-1 pr-2 font-semibold">Plan</th>
                    {MEALS.map((m) => <th key={m} className="py-1 pr-2 font-semibold">{MEAL_LABEL[m]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {DIETS.map((diet) => (
                    <tr key={diet} className="border-t border-border/40">
                      <td className="py-1.5 pr-2 whitespace-nowrap">{DIET_LABEL[diet]}</td>
                      {MEALS.map((meal) => (
                        <td key={meal} className="py-1.5 pr-2">
                          <Input type="number" min="0" step="1"
                            value={foodGrids[key][diet][meal]}
                            onChange={(e) => setFoodGrids((g) => ({
                              ...g,
                              [key]: { ...g[key], [diet]: { ...g[key][diet], [meal]: e.target.value } },
                            }))}
                            className="h-7 w-16 text-right" />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          A stay uses the grid of the latest year ≤ its check-in year (e.g. a 2027 retreat uses "From 2027"; without it, the base grid).
        </p>
      </div>
    </div>
  );
}

export function ProductsPage() {
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);

  // Formulaire d'ajout
  const [nName, setNName] = useState("");
  const [nCat, setNCat] = useState<"rental" | "catering" | "extra">("extra");
  const [nVat, setNVat] = useState("23");
  const [nPrice, setNPrice] = useState("");
  const [nUnit, setNUnit] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from("products").select("*").order("category").order("name");
    if (error) toast({ title: "Load failed", description: error.message, variant: "destructive" });
    setProducts((data || []) as Product[]);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!nName.trim()) { toast({ title: "Name required", variant: "destructive" }); return; }
    setSaving(true);
    const { error } = await supabase.from("products").insert({
      name: nName.trim(), category: nCat, default_vat: Number(nVat),
      default_price: nPrice.trim() === "" ? null : Number(nPrice),
      unit: nUnit.trim() || null,
    });
    setSaving(false);
    if (error) { toast({ title: "Save failed", description: error.message, variant: "destructive" }); return; }
    setNName(""); setNPrice(""); setNUnit("");
    toast({ title: "Product added" });
    load();
  };

  const patch = async (id: string, p: Partial<Product>) => {
    setProducts((arr) => arr.map((x) => (x.id === id ? { ...x, ...p } : x)));
    const { error } = await supabase.from("products").update({ ...p, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) { toast({ title: "Save failed", description: error.message, variant: "destructive" }); load(); }
  };

  const remove = async (p: Product) => {
    if (!window.confirm(`Delete "${p.name}"? Existing payments keep their lines — only the catalog entry is removed.`)) return;
    const { error } = await supabase.from("products").delete().eq("id", p.id);
    if (error) { toast({ title: "Delete failed", description: error.message, variant: "destructive" }); return; }
    load();
  };

  const visible = products.filter((p) => showInactive || p.active);

  return (
    <div className="space-y-4">
      {/* Tarifs structurels : nuits + catering */}
      <PricingSettingsCards />

      {/* Ajout */}
      <div className="rounded-2xl border border-primary/50 bg-primary/5 p-3 flex flex-wrap items-end gap-2 text-sm">
        <label className="space-y-0.5 flex-1 min-w-[180px]">
          <div className="text-[11px] text-muted-foreground">Name *</div>
          <Input value={nName} onChange={(e) => setNName(e.target.value)} placeholder="Massage (60 min)" className="h-9 placeholder:italic placeholder:text-muted-foreground/50" />
        </label>
        <label className="space-y-0.5">
          <div className="text-[11px] text-muted-foreground">Category</div>
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={nCat} onChange={(e) => setNCat(e.target.value as typeof nCat)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}
          </select>
        </label>
        <label className="space-y-0.5">
          <div className="text-[11px] text-muted-foreground">Default VAT</div>
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={nVat} onChange={(e) => setNVat(e.target.value)}>
            {VATS.map((v) => <option key={v} value={v}>{v}%</option>)}
          </select>
        </label>
        <label className="space-y-0.5">
          <div className="text-[11px] text-muted-foreground">Default price (€ incl. VAT)</div>
          <Input type="number" min="0" step="0.01" value={nPrice} onChange={(e) => setNPrice(e.target.value)} placeholder="80" className="h-9 w-28 placeholder:italic placeholder:text-muted-foreground/50" />
        </label>
        <label className="space-y-0.5">
          <div className="text-[11px] text-muted-foreground">Unit</div>
          <Input value={nUnit} onChange={(e) => setNUnit(e.target.value)} placeholder="per person" className="h-9 w-28 placeholder:italic placeholder:text-muted-foreground/50" />
        </label>
        <Button size="sm" className="h-9" onClick={add} disabled={saving}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Plus className="w-4 h-4 mr-1" /> Add product</>}
        </Button>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          Products are picked when creating a payment on a guest's file — default VAT and price stay editable on each line.
        </p>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="h-3.5 w-3.5 accent-[#35532A]" />
          Show inactive
        </label>
      </div>

      {/* Liste */}
      <div className="overflow-auto rounded-2xl bg-card shadow-sm border border-border/60">
        <table className="w-full text-sm">
          <thead className="bg-muted/80">
            <tr className="text-left">
              {["Product", "Category", "Default VAT", "Default price", "Unit", "Active", ""].map((h, i) => (
                <th key={i} className="px-3 py-2.5 text-[11px] uppercase tracking-wider font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-muted-foreground" /></td></tr>
            ) : visible.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-sm text-muted-foreground italic">
                <Package className="w-5 h-5 inline mr-1.5 -mt-0.5" /> No products yet — add your first service above (massage, wine tasting, extra cleaning…).
              </td></tr>
            ) : visible.map((p) => (
              <tr key={p.id} className={`border-t border-border/60 ${!p.active ? "opacity-50" : ""}`}>
                <td className="px-3 py-2">
                  <Input value={p.name} onChange={(e) => patch(p.id, { name: e.target.value })} className="h-8 min-w-[180px]" />
                </td>
                <td className="px-3 py-2">
                  <select className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    value={p.category} onChange={(e) => patch(p.id, { category: e.target.value as Product["category"] })}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    value={String(p.default_vat)} onChange={(e) => patch(p.id, { default_vat: Number(e.target.value) })}>
                    {VATS.map((v) => <option key={v} value={v}>{v}%</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <Input type="number" min="0" step="0.01" value={p.default_price != null ? String(p.default_price) : ""}
                    placeholder="free"
                    onChange={(e) => patch(p.id, { default_price: e.target.value === "" ? null : Number(e.target.value) })}
                    className="h-8 w-24 text-right placeholder:italic placeholder:text-muted-foreground/50" />
                </td>
                <td className="px-3 py-2">
                  <Input value={p.unit ?? ""} placeholder="—"
                    onChange={(e) => patch(p.id, { unit: e.target.value || null })}
                    className="h-8 w-28 placeholder:text-muted-foreground/50" />
                </td>
                <td className="px-3 py-2">
                  <button type="button"
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${p.active ? "bg-[#E5F5EA] text-[#178A3F]" : "bg-muted text-muted-foreground"}`}
                    title={p.active ? "Click to deactivate (hidden from payment forms, history kept)" : "Click to reactivate"}
                    onClick={() => patch(p.id, { active: !p.active })}>
                    {p.active ? "Active" : "Inactive"}
                  </button>
                </td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="text-[11px] text-muted-foreground/60 hover:text-destructive hover:underline"
                    onClick={() => remove(p)}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
