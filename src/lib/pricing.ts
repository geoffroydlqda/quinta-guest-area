import { supabase } from '@/integrations/supabase/client';
import type { DietType } from '@/types/guest';

/**
 * Centralized pricing (Phase 0).
 *
 * Single source of truth = the `public.pricing_settings` table (keys: 'taxi', 'food').
 * The values below are only fallback defaults, kept in sync with the seed migration.
 * `loadPricing()` is called once at app startup (see App.tsx) and refreshes the
 * in-memory store; all getters are synchronous so existing call sites stay simple.
 */

export interface TaxiPrices {
  seats4: number;
  seats6: number;
  seats8: number;
}

export interface DietPricing {
  fullBoard: number;
  breakfast: number;
  lunch: number;
  dinner: number;
}

const DEFAULT_TAXI_PRICES: TaxiPrices = { seats4: 70, seats6: 90, seats8: 110 };

/**
 * Forfaits de location par durée de séjour (7 déc 2026, demande Geoffroy) :
 * pricing_settings key 'rental_nights' = { high, low, high_months }.
 * `high` / `low` = { "<nuits>": prix FORFAIT du séjour en € TVAC } — comme la
 * brochure (3 nuits → X €, …, 7 nuits → Y €), PAS un prix par nuit.
 * high_months = mois (1-12) comptés en haute saison. Sert à préremplir le
 * Total rental price à la création d'un booking — jamais à re-calculer un
 * booking existant. Pas de défaut chiffré : tant que les forfaits ne sont pas
 * saisis dans Products, aucun préremplissage.
 */
export interface RentalNightPricing {
  high: Record<string, number>;
  low: Record<string, number>;
  high_months: number[];
}

const DEFAULT_RENTAL_NIGHTS: RentalNightPricing = {
  high: {},
  low: {},
  high_months: [5, 6, 7, 8, 9, 10],
};

/**
 * TVA par défaut (7 déc 2026, demande Geoffroy) : pricing_settings key
 * 'vat_defaults' = { rental, catering }, éditable dans l'onglet Products.
 * Utilisée comme taux proposé sur les paiements rental/catering (plan 30/70,
 * suggestions catering, nouvelles lignes) — toujours modifiable au cas par cas.
 */
export interface VatDefaults {
  rental: number;
  catering: number;
}

const DEFAULT_VAT_DEFAULTS: VatDefaults = { rental: 23, catering: 13 };
const VALID_VATS = [0, 6, 13, 23];

const packageTable = (value: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const nights = Number(k);
      if (Number.isInteger(nights) && nights >= 1 && nights <= 60 && typeof v === 'number' && v > 0) {
        out[String(nights)] = v;
      }
    }
  }
  return out;
};

const DEFAULT_DIET_PRICING: Record<DietType, DietPricing> = {
  vegetarian: { fullBoard: 70, breakfast: 20, lunch: 25, dinner: 27 },
  meat_dinner: { fullBoard: 78, breakfast: 20, lunch: 25, dinner: 35 },
  meat_lunch_dinner: { fullBoard: 85, breakfast: 20, lunch: 30, dinner: 35 },
};

let taxiPrices: TaxiPrices = { ...DEFAULT_TAXI_PRICES };
let dietPricing: Record<DietType, DietPricing> = structuredClone(DEFAULT_DIET_PRICING);
// Tarifs catering par millésime : pricing_settings key 'food_2027', 'food_2028'…
// Un séjour utilise le barème de la plus grande année configurée <= année du
// check-in ; sans correspondance, le barème de base 'food' (tarifs 2026).
let dietPricingByYear: Record<string, Record<DietType, DietPricing>> = {};
// Multi-lieux P3 (19 nov 2026) : barèmes Terra da Paz dans les clés
// 'taxi_terra', 'food_terra', 'food_terra_2027'… Tant que les tarifs Terra ne
// sont pas fixés (clés absentes), TOUT retombe sur les barèmes Quinta — les
// getters prennent un paramètre property optionnel (défaut quinta).
let terraTaxiPrices: TaxiPrices | null = null;
let terraDietPricing: Record<DietType, DietPricing> | null = null;
let terraDietPricingByYear: Record<string, Record<DietType, DietPricing>> = {};
let rentalNights: RentalNightPricing = { ...DEFAULT_RENTAL_NIGHTS };
let vatDefaults: VatDefaults = { ...DEFAULT_VAT_DEFAULTS };
let loadPromise: Promise<void> | null = null;

export type PricingProperty = 'quinta' | 'terra';

export function getTaxiPrices(property: PricingProperty = 'quinta'): TaxiPrices {
  if (property === 'terra' && terraTaxiPrices) return terraTaxiPrices;
  return taxiPrices;
}

export function getRentalNights(): RentalNightPricing {
  return rentalNights;
}

export function getVatDefaults(): VatDefaults {
  return vatDefaults;
}

export interface RentalQuote {
  nights: number;
  /** Saison du séjour : majorité des nuits (égalité → haute saison). */
  season: 'high' | 'low';
  /** Prix FORFAIT du séjour (€ TVAC), null si aucun forfait pour cette durée. */
  total: number | null;
  missing: boolean;
}

/**
 * Devis par défaut d'un séjour : forfait de la grille correspondant au nombre
 * de nuits (check-in inclus, check-out exclu), saison = majorité des nuits.
 * Pas de forfait configuré pour cette durée → total null (pas d'extrapolation).
 */
export function quoteRentalNights(checkIn: string, checkOut: string): RentalQuote | null {
  const start = new Date(`${checkIn}T00:00:00`);
  const end = new Date(`${checkOut}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  const nights = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (nights <= 0 || nights > 120) return null;
  let highNights = 0;
  const d = new Date(start);
  for (let i = 0; i < nights; i++) {
    if (rentalNights.high_months.includes(d.getMonth() + 1)) highNights++;
    d.setDate(d.getDate() + 1);
  }
  const season: 'high' | 'low' = highNights * 2 >= nights ? 'high' : 'low';
  const total = rentalNights[season][String(nights)] ?? null;
  return { nights, season, total, missing: total == null };
}

export function getDietPricing(
  stayYear?: number | string | null,
  property: PricingProperty = 'quinta'
): Record<DietType, DietPricing> {
  const y = Number(String(stayYear ?? '').slice(0, 4));
  if (property === 'terra' && (terraDietPricing || Object.keys(terraDietPricingByYear).length > 0)) {
    if (Number.isFinite(y) && y > 2000) {
      const years = Object.keys(terraDietPricingByYear).map(Number).filter((k) => k <= y).sort((a, b) => b - a);
      if (years.length > 0) return terraDietPricingByYear[String(years[0])];
    }
    if (terraDietPricing) return terraDietPricing;
    // Millésimes Terra configurés mais aucun applicable : repli Quinta.
  }
  if (Number.isFinite(y) && y > 2000) {
    const years = Object.keys(dietPricingByYear).map(Number).filter((k) => k <= y).sort((a, b) => b - a);
    if (years.length > 0) return dietPricingByYear[String(years[0])];
  }
  return dietPricing;
}

const foodTable = (value: unknown): Record<DietType, DietPricing> => {
  const v = (value ?? {}) as Partial<Record<DietType, Partial<DietPricing>>>;
  const table = {} as Record<DietType, DietPricing>;
  (Object.keys(DEFAULT_DIET_PRICING) as DietType[]).forEach((diet) => {
    table[diet] = { ...DEFAULT_DIET_PRICING[diet], ...(v[diet] ?? {}) };
  });
  return table;
};

/**
 * Applique une ligne pricing_settings au store mémoire. Utilisé par
 * loadPricing() ET par la page Products après une édition admin, pour que les
 * getters synchrones reflètent la modification sans recharger l'app.
 */
export function applyPricingRow(key: string, value: unknown): void {
  if (!value || typeof value !== 'object') return;
  if (key === 'taxi') {
    const v = value as Partial<TaxiPrices>;
    taxiPrices = {
      seats4: v.seats4 ?? DEFAULT_TAXI_PRICES.seats4,
      seats6: v.seats6 ?? DEFAULT_TAXI_PRICES.seats6,
      seats8: v.seats8 ?? DEFAULT_TAXI_PRICES.seats8,
    };
  }
  if (key === 'taxi_terra') {
    const v = value as Partial<TaxiPrices>;
    terraTaxiPrices = {
      seats4: v.seats4 ?? DEFAULT_TAXI_PRICES.seats4,
      seats6: v.seats6 ?? DEFAULT_TAXI_PRICES.seats6,
      seats8: v.seats8 ?? DEFAULT_TAXI_PRICES.seats8,
    };
  }
  if (key === 'rental_nights') {
    const v = value as Partial<RentalNightPricing>;
    rentalNights = {
      high: packageTable(v.high),
      low: packageTable(v.low),
      high_months: Array.isArray(v.high_months) && v.high_months.length > 0
        ? v.high_months.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
        : [...DEFAULT_RENTAL_NIGHTS.high_months],
    };
  }
  if (key === 'vat_defaults') {
    const v = value as Partial<VatDefaults>;
    vatDefaults = {
      rental: typeof v.rental === 'number' && VALID_VATS.includes(v.rental) ? v.rental : DEFAULT_VAT_DEFAULTS.rental,
      catering: typeof v.catering === 'number' && VALID_VATS.includes(v.catering) ? v.catering : DEFAULT_VAT_DEFAULTS.catering,
    };
  }
  if (key === 'food') dietPricing = foodTable(value);
  if (key === 'food_terra') terraDietPricing = foodTable(value);
  const yearMatch = /^food_(\d{4})$/.exec(key);
  if (yearMatch) dietPricingByYear[yearMatch[1]] = foodTable(value);
  const terraYearMatch = /^food_terra_(\d{4})$/.exec(key);
  if (terraYearMatch) terraDietPricingByYear[terraYearMatch[1]] = foodTable(value);
}

/**
 * Fetches pricing from the DB once; safe to call multiple times.
 * ⚠️ pricing_settings est en RLS `authenticated` : un chargement fait AVANT le
 * login renvoie 0 ligne sans erreur. Dans ce cas on ne met PAS le résultat en
 * cache, pour que l'appel suivant (après connexion — AuthContext relance
 * loadPricing au SIGNED_IN) recharge les vrais tarifs (bug tarifs 2027 restés
 * aux défauts, 25 août 2026).
 */
export function loadPricing(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const { data, error } = await supabase
          .from('pricing_settings')
          .select('key, value');
        if (error || !data) return;
        if (data.length === 0) {
          // Probablement non authentifié : réessayable au prochain appel.
          loadPromise = null;
          return;
        }
        for (const row of data) {
          applyPricingRow(row.key, row.value);
        }
      } catch {
        // Network failure → keep defaults; pricing must never break the app.
      }
    })();
  }
  return loadPromise;
}
