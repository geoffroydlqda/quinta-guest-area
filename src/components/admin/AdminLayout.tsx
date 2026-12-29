import { ReactNode, useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useAllowedTabs } from "@/hooks/useAllowedTabs";
import { FILTER_LABEL, FILTER_SHORT, PROPERTIES, setPropertyFilter, usePropertyFilter, type PropertyFilter } from "@/lib/property";
import { useAllowedProperties } from "@/hooks/useAllowedProperties";
import {
  LayoutDashboard, CalendarRange, Users, Wallet, Car,
  BedDouble, LogOut, ExternalLink, ChefHat, MoreHorizontal, X, Landmark, UserCog, Package, Boxes,
  Moon, Sun, TrendingUp, Paperclip, Mail, PanelLeftClose, PanelLeftOpen, ListTodo, Wrench, ScrollText,
} from "lucide-react";
import { NotificationBell } from "@/components/admin/NotificationBell";

/**
 * Layout commun de l'espace admin — refonte "light & vibrant" (juillet 2026) :
 * - desktop : sidebar blanche, item actif en pilule verte (#79B84B)
 * - mobile : tab bar fixe en bas (Dashboard, Bookings, Transport, Rooms)
 *   + bouton "More" qui ouvre une feuille avec le reste (Payments, Guests,
 *   Catering, Guest area, Sign out).
 */
/* Sidebar groupée (12 août 2026) : Operations (Catering, Transportation,
   Housekeeping) et Finance (Payments, Accounting — ex-onglet Finance).
   Les clés `tab` ne changent pas : allowed_tabs et routes restent identiques. */
const NAV_GROUPS = [
  { label: null, items: [
    { to: "/admin", end: true, label: "Dashboard", icon: LayoutDashboard, tab: "dashboard" },
    { to: "/admin/bookings", label: "Bookings", icon: CalendarRange, tab: "bookings" },
    { to: "/admin/guests", label: "Guests", icon: Users, tab: "guests" },
    { to: "/admin/emails", label: "Emails", icon: Mail, tab: "emails" },
  ]},
  { label: "Operations", items: [
    { to: "/admin/tasks", label: "Tasks", icon: ListTodo, tab: "tasks" },
    { to: "/admin/catering", label: "Catering", icon: ChefHat, tab: "catering" },
    { to: "/admin/transportation", label: "Transportation", icon: Car, tab: "transportation" },
    { to: "/admin/rooms", label: "Housekeeping", icon: BedDouble, tab: "rooms" },
    { to: "/admin/inventory", label: "Inventory", icon: Boxes, tab: "inventory" },
  ]},
  { label: "Finance", items: [
    { to: "/admin/payments", label: "Payments", icon: Wallet, tab: "payments" },
    { to: "/admin/finance", label: "Accounting", icon: Landmark, tab: "finance" },
    { to: "/admin/analytics", label: "Analytics", icon: TrendingUp, tab: "analytics" },
    { to: "/admin/receipts", label: "Receipts", icon: Paperclip, tab: "receipts" },
    { to: "/admin/products", label: "Products", icon: Package, tab: "products" },
  ]},
  // Bloc du bas (25 nov 2026, demande Geoffroy) : Toolbox au-dessus de Staff,
  // séparé de Finance par une petite ligne (label null = divider au rendu).
  { label: null, items: [
    { to: "/admin/toolbox", label: "Toolbox", icon: Wrench, tab: "toolbox" },
    { to: "/admin/terms", label: "Terms", icon: ScrollText, tab: "terms" },
    { to: "/admin/staff", label: "Staff", icon: UserCog, tab: "staff" },
  ]},
] as const;

/* Onglets principaux de la tab bar mobile (choix Geoffroy, 31 juil. 2026) */
const MOBILE_MAIN = [
  { to: "/admin", end: true, label: "Dashboard", icon: LayoutDashboard, tab: "dashboard" },
  { to: "/admin/bookings", label: "Bookings", icon: CalendarRange, tab: "bookings" },
  { to: "/admin/transportation", label: "Transport", icon: Car, tab: "transportation" },
  { to: "/admin/rooms", label: "Housekeep.", icon: BedDouble, tab: "rooms" },
] as const;

// Feuille "More" mobile : mêmes groupes que la sidebar (demande Geoffroy,
// 19 août 2026), moins les onglets déjà dans la tab bar principale.
const MOBILE_MAIN_TABS = new Set(["dashboard", "bookings", "transportation", "rooms"]);
const MOBILE_MORE_GROUPS = NAV_GROUPS
  .map((g) => ({ label: g.label, items: g.items.filter((i) => !MOBILE_MAIN_TABS.has(i.tab)) }))
  .filter((g) => g.items.length > 0);

export function AdminLayout({ children }: { children: ReactNode }) {
  const { signOut } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  // Dark mode (18 août 2026) — préférence stockée en local, scope admin
  // uniquement (la guest area garde son thème). Classe .dark sur .admin-ui.
  const [dark, setDark] = useState(() => localStorage.getItem("qda-admin-theme") === "dark");
  useEffect(() => { localStorage.setItem("qda-admin-theme", dark ? "dark" : "light"); }, [dark]);
  // Sidebar repliable (19 nov 2026, demande Geoffroy) : vue plein écran sur
  // l'onglet ouvert. Préférence mémorisée ; bouton flottant en bas à gauche
  // pour la rouvrir. Desktop uniquement (mobile = tab bar).
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("qda-admin-sidebar") === "collapsed");
  useEffect(() => { localStorage.setItem("qda-admin-sidebar", collapsed ? "collapsed" : "open"); }, [collapsed]);
  // Multi-lieux (phase 0 + P0b, 18 nov 2026) : filtre global QDA / TDP / All,
  // switcher dans la sidebar (desktop) et la feuille More (mobile). "All" =
  // vue consolidée Grupo OHM. Les choix sont restreints par
  // staff_profiles.allowed_properties (All réservé à ceux qui voient tout).
  const [property, switchProperty] = usePropertyFilter();
  const { allowed: allowedProperties } = useAllowedProperties();
  const propertyChoices: PropertyFilter[] = allowedProperties
    ? PROPERTIES.filter((p) => allowedProperties.has(p))
    : [...PROPERTIES, "all"];
  useEffect(() => {
    // Enforcement : un admin restreint à un lieu ne reste jamais sur un filtre
    // qu'il n'a pas le droit de voir (y compris All).
    if (allowedProperties && (property === "all" || !allowedProperties.has(property))) {
      const first = PROPERTIES.find((p) => allowedProperties.has(p));
      if (first) setPropertyFilter(first);
    }
  }, [allowedProperties, property]);
  const location = useLocation();
  // Onglets visibles pour cet admin (onglet Staff) — null = tous
  const { allowed } = useAllowedTabs();
  const visible = <T extends { tab: string }>(items: readonly T[]) =>
    allowed ? items.filter((i) => allowed.has(i.tab)) : [...items];
  const navGroups = NAV_GROUPS
    .map((g) => ({ label: g.label, items: visible(g.items) }))
    .filter((g) => g.items.length > 0);
  const mobileMain = visible(MOBILE_MAIN);
  const mobileMoreGroups = MOBILE_MORE_GROUPS
    .map((g) => ({ label: g.label, items: visible(g.items) }))
    .filter((g) => g.items.length > 0);

  const moreActive = mobileMoreGroups.some((g) => g.items.some((i) => location.pathname.startsWith(i.to)));

  const itemClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors ${
      isActive
        ? "bg-primary text-primary-foreground font-semibold shadow-sm"
        : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
    }`;

  // Tab bar flottante façon Revolut : pilule détachée des bords, capsule
  // sur l'onglet actif, au-dessus de la barre home iPhone (viewport-fit=cover).
  const tabClass = (isActive: boolean) =>
    `flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 min-h-[52px] rounded-[20px] text-[10px] font-medium transition-colors ${
      isActive ? "bg-secondary text-[#35532A]" : "text-muted-foreground"
    }`;

  return (
    <div className={`admin-ui ${dark ? "dark" : ""} min-h-screen bg-background text-foreground md:flex`}>
      {/* Sidebar desktop — blanche, pilule verte active, repliable */}
      <aside className={`${collapsed ? "hidden" : "hidden md:flex"} w-56 shrink-0 flex-col border-r border-border bg-card sticky top-0 h-screen`}>
        <div className="px-4 py-5 border-b border-border relative">
          <div className="absolute top-3 right-2.5 flex items-center gap-0.5">
            <NotificationBell />
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title="Collapse sidebar"
              className="p-1.5 rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
          <div className="font-bold leading-tight pr-14">{FILTER_LABEL[property]}</div>
          <div className="text-xs text-muted-foreground mt-0.5">Management</div>
          {/* Switcher de lieu (QDA / TDP / All) — segmenté compact */}
          {propertyChoices.length > 1 && (
            <div className="mt-3 flex rounded-full bg-secondary p-0.5">
              {propertyChoices.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => switchProperty(p)}
                  title={FILTER_LABEL[p]}
                  className={`flex-1 rounded-full px-2 py-1 text-[11px] font-semibold transition-colors ${
                    property === p ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {FILTER_SHORT[p]}
                </button>
              ))}
            </div>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {navGroups.map((group, gi) => (
            <div key={gi} className={gi > 0 ? (group.label ? "pt-2" : "mt-2 pt-2 border-t border-border/70") : undefined}>
              {group.label && (
                <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground/70">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <NavLink key={item.to} to={item.to} end={"end" in item && item.end} className={itemClass}>
                    <item.icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="p-2 border-t border-border space-y-0.5">
          <button
            type="button"
            onClick={() => setDark((v) => !v)}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
          >
            {dark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            {dark ? "Light mode" : "Dark mode"}
          </button>
          <a
            href="/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            Guest area
          </a>
          <button
            type="button"
            onClick={signOut}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Sidebar repliée : bouton flottant pour la rouvrir (desktop) */}
      {collapsed && (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Open sidebar"
          className="hidden md:flex fixed top-3.5 left-3 z-40 items-center justify-center w-9 h-9 rounded-full bg-card border border-border shadow-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
        >
          <PanelLeftOpen className="w-[18px] h-[18px]" />
        </button>
      )}

      {/* Contenu — padding bas sur mobile pour la tab bar */}
      <div className="flex-1 min-w-0 pb-24 md:pb-0">
        {children}
      </div>

      {/* Feuille "More" (mobile) */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-40" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-foreground/30" />
          <div
            className="absolute bottom-0 inset-x-0 bg-card rounded-t-3xl p-4 pb-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold">More</span>
              <div className="flex items-center gap-1">
                <NotificationBell align="right" />
                <button type="button" onClick={() => setMoreOpen(false)} className="p-1.5 rounded-full hover:bg-muted">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {/* Switcher de lieu (mobile) */}
            {propertyChoices.length > 1 && (
              <div className="mb-3 flex rounded-full bg-secondary p-0.5">
                {propertyChoices.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => switchProperty(p)}
                    className={`flex-1 rounded-full px-2 py-1.5 text-xs font-semibold transition-colors ${
                      property === p ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground"
                    }`}
                  >
                    {FILTER_LABEL[p]}
                  </button>
                ))}
              </div>
            )}
            <div className="space-y-1 max-h-[65vh] overflow-y-auto">
              {mobileMoreGroups.map((group, gi) => (
                <div key={gi} className={gi > 0 ? (group.label ? "pt-1.5" : "mt-1.5 pt-1.5 border-t border-border/70") : undefined}>
                  {group.label && (
                    <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground/70">
                      {group.label}
                    </div>
                  )}
                  {group.items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMoreOpen(false)}
                      className={itemClass}
                    >
                      <item.icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </NavLink>
                  ))}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setDark((v) => !v)}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-secondary"
              >
                {dark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
                {dark ? "Light mode" : "Dark mode"}
              </button>
              <a
                href="/dashboard"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-secondary"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                Guest area
              </a>
              <button
                type="button"
                onClick={signOut}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-secondary"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab bar mobile — pilule flottante (inspiration Revolut, 12 août 2026) */}
      <nav className="md:hidden fixed z-30 inset-x-3 bottom-[max(env(safe-area-inset-bottom),0.75rem)] rounded-[26px] bg-card/95 backdrop-blur-md border border-border shadow-[0_8px_30px_-6px_rgba(49,53,46,0.25)] flex items-stretch gap-0.5 p-1.5">
        {mobileMain.map((item) => (
          <NavLink key={item.to} to={item.to} end={"end" in item && item.end}
            className={({ isActive }) => tabClass(isActive)}>
            <item.icon className="w-[22px] h-[22px]" />
            {item.label}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMoreOpen(true)} className={tabClass(moreActive)}>
          <MoreHorizontal className="w-[22px] h-[22px]" />
          More
        </button>
      </nav>
    </div>
  );
}
