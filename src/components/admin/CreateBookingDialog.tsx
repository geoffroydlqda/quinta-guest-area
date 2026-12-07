import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { getProperty, PROPERTIES, PROPERTY_LABEL, type Property } from "@/lib/property";
import { quoteRentalNights, getRentalNights } from "@/lib/pricing";
import { Loader2, Copy, Check, Plus, X, Search } from "lucide-react";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}

const initial = {
  retreat_name: "",
  first_name: "",
  last_name: "",
  email: "",
  // Vide par défaut (4 sept 2026) : le retreat leader renseigne lui-même le
  // nombre de guests à sa première connexion ; le dashboard projette 14.
  guest_count: "" as string | number,
  check_in_date: "",
  check_out_date: "",
  internal_notes: "",
};

type GuestOption = { id: string; email: string; first_name: string | null; last_name: string | null };

export function CreateBookingDialog({ open, onOpenChange, onCreated }: Props) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [form, setForm] = useState(initial);
  // Multi-lieux : le booking naît dans le lieu sélectionné dans la sidebar,
  // modifiable dans le popup (18 nov 2026).
  const [property, setProperty] = useState<Property>(getProperty);
  const [submitting, setSubmitting] = useState(false);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Guest d'abord : le booking se crée pour une fiche guest (client_profiles),
  // existante ou nouvelle — évite les guests en doublon.
  const [guests, setGuests] = useState<GuestOption[]>([]);
  const [guestId, setGuestId] = useState<string>("new");
  const [guestQuery, setGuestQuery] = useState("");
  const [guestListOpen, setGuestListOpen] = useState(false);
  // Prix rental par défaut (7 déc 2026) : dès que les dates sont posées, le
  // total est prérempli depuis les tarifs nuits haute/basse saison (Products →
  // Night pricing). Toujours éditable ; une saisie manuelle n'est plus écrasée.
  const [rentalPrice, setRentalPrice] = useState("");
  const [rentalTouched, setRentalTouched] = useState(false);

  const rentalQuote = form.check_in_date && form.check_out_date
    ? quoteRentalNights(form.check_in_date, form.check_out_date)
    : null;

  useEffect(() => {
    if (rentalTouched) return;
    if (rentalQuote?.total != null) setRentalPrice(String(rentalQuote.total));
    else setRentalPrice("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.check_in_date, form.check_out_date]);

  const rentalHint = (() => {
    if (!rentalQuote) return "Set the dates to prefill from the night pricing (Products tab).";
    const parts: string[] = [];
    if (rentalQuote.highNights > 0) parts.push(`${rentalQuote.highNights} × high`);
    if (rentalQuote.lowNights > 0) parts.push(`${rentalQuote.lowNights} × low`);
    const detail = `${rentalQuote.nights} night${rentalQuote.nights > 1 ? "s" : ""} (${parts.join(" + ")} season)`;
    if (rentalQuote.missing) {
      const rn = getRentalNights();
      const missing = [
        rentalQuote.highNights > 0 && rn.high == null ? "high" : null,
        rentalQuote.lowNights > 0 && rn.low == null ? "low" : null,
      ].filter(Boolean).join(" & ");
      return `${detail} — set the ${missing} season night price in Products to prefill.`;
    }
    return `Prefilled: ${detail}, from the night pricing in Products. Editable.`;
  })();

  useEffect(() => {
    if (!open) return;
    setProperty(getProperty());
    supabase.from("client_profiles").select("id,email,first_name,last_name")
      .then(({ data }) => {
        if (data) setGuests((data as GuestOption[]).sort((a, b) =>
          `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim().localeCompare(`${b.first_name ?? ""} ${b.last_name ?? ""}`.trim())
        ));
      });
  }, [open]);

  const guestLabel = (g: GuestOption) =>
    `${`${g.first_name ?? ""} ${g.last_name ?? ""}`.trim() || g.email} — ${g.email}`;

  const selectGuest = (g: GuestOption) => {
    setGuestId(g.id);
    setGuestQuery(guestLabel(g));
    setGuestListOpen(false);
    setForm((f) => ({ ...f, email: g.email, first_name: g.first_name ?? "", last_name: g.last_name ?? "" }));
  };

  const newGuestMode = () => {
    setGuestId("new");
    setGuestQuery("");
    setGuestListOpen(false);
    setForm((f) => ({ ...f, email: "", first_name: "", last_name: "" }));
    // Feedback clair : le focus saute sur le prénom du nouveau guest
    setTimeout(() => document.getElementById("first_name")?.focus(), 0);
  };

  const filteredGuests = guests.filter((g) => {
    const q = guestQuery.toLowerCase().trim();
    if (!q) return true;
    return guestLabel(g).toLowerCase().includes(q);
  }).slice(0, 8);

  const reset = () => {
    setForm(initial);
    setGuestId("new");
    setGuestQuery("");
    setGuestListOpen(false);
    setInviteUrl(null);
    setCopied(false);
    setRentalPrice("");
    setRentalTouched(false);
  };

  const handleClose = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const submit = async () => {
    if (!form.email.trim()) {
      toast({ title: "Email required", variant: "destructive" });
      return;
    }
    if (form.check_in_date && form.check_out_date && form.check_out_date < form.check_in_date) {
      toast({ title: "Check-out must be on or after check-in", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    // Règle : un seul booking actif à la fois sur des dates données, PAR LIEU
    // (la fonction create-booking refait la même vérification côté serveur).
    if (form.check_in_date && form.check_out_date) {
      const { data: conflicts } = await supabase.from("bookings")
        .select("id,retreat_name,first_name,last_name,email,check_in_date,check_out_date,is_test,cancelled_at")
        .eq("property", property)
        .not("check_in_date", "is", null)
        .not("check_out_date", "is", null)
        .lt("check_in_date", form.check_out_date)
        .gt("check_out_date", form.check_in_date);
      const active = (conflicts ?? []).filter((b: any) => !b.is_test && !b.cancelled_at);
      if (active.length > 0) {
        const c = active[0] as any;
        const label = c.retreat_name || `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || c.email;
        toast({
          title: "Dates already taken",
          description: `"${label}" occupies ${c.check_in_date} → ${c.check_out_date}. Adjust the dates or that booking first.`,
          variant: "destructive",
        });
        setSubmitting(false);
        return;
      }
    }
    const payload = {
      property,
      retreat_name: form.retreat_name.trim(),
      first_name: form.first_name.trim() || null,
      last_name: form.last_name.trim() || null,
      email: form.email.trim().toLowerCase(),
      guest_count: Number(form.guest_count) > 0 ? Number(form.guest_count) : null,
      check_in_date: form.check_in_date || null,
      check_out_date: form.check_out_date || null,
      // Simplifié (2 sept 2026) : plus de champs prix dans le pop-up — les
      // montants se gèrent dans l'onglet Payments de la fiche booking.
      payment_status: "pending",
      deposit_amount: null,
      remaining_balance: null,
      internal_notes: form.internal_notes.trim() || null,
      origin: window.location.origin,
    };
    console.log("[create-booking] payload", payload);

    try {
      const res = await supabase.functions.invoke("create-booking", { body: payload });
      console.log("[create-booking] response", res);

      if (res.error) {
        const detail =
          (res.data as any)?.error
            ? typeof (res.data as any).error === "string"
              ? (res.data as any).error
              : JSON.stringify((res.data as any).error)
            : res.error.message;
        console.error("[create-booking] invoke error", res.error, res.data);
        toast({ title: "Failed to create booking", description: detail, variant: "destructive" });
        return;
      }

      const data = res.data as { ok?: boolean; booking?: { id?: string }; invite_url?: string; error?: unknown };
      if (!data?.ok || !data.booking?.id) {
        console.error("[create-booking] missing booking in response", data);
        toast({
          title: "Failed to create booking",
          description: typeof data?.error === "string" ? data.error : "No booking returned by server",
          variant: "destructive",
        });
        return;
      }

      console.log("[create-booking] success", { booking_id: data.booking.id, invite_url: data.invite_url });
      toast({ title: "Booking created", description: "Opening the booking page — the invite link is available from the Bookings tab (link icon)." });
      // Rattache le booking à sa fiche guest (existante ou créée à la volée).
      try {
        let clientId = guestId !== "new" ? guestId : null;
        if (!clientId) {
          const { data: existing } = await supabase.from("client_profiles").select("id").eq("email", payload.email).maybeSingle();
          if (existing) clientId = existing.id;
          else {
            const { data: created } = await supabase.from("client_profiles")
              .insert({ email: payload.email, first_name: payload.first_name, last_name: payload.last_name })
              .select("id").single();
            clientId = created?.id ?? null;
          }
        }
        if (clientId) await supabase.from("bookings").update({ client_id: clientId }).eq("id", data.booking.id);
      } catch (e) {
        console.warn("[create-booking] client link failed", e);
      }
      // Prix rental par défaut (tarifs nuits de Products, éditable dans le
      // popup) — best-effort : le booking existe déjà, le prix se corrige sur
      // sa fiche si cette écriture échoue.
      try {
        const price = Number(rentalPrice);
        if (rentalPrice.trim() !== "" && Number.isFinite(price) && price > 0) {
          await supabase.from("bookings").update({ total_rental_price: price }).eq("id", data.booking.id);
        }
      } catch (e) {
        console.warn("[create-booking] rental price write failed", e);
      }
      // Crée l'événement dans le calendrier Google "Events" (no-op tant que le
      // service account n'est pas configuré côté Supabase).
      supabase.functions.invoke("sync-booking-calendar", { body: { booking_id: data.booking.id } }).catch(() => {});
      onCreated?.();
      // Ouvre directement la fiche du booking créé (2 sept 2026) — plus de
      // retour au créateur vide ; le lien d'invitation reste accessible via
      // l'icône lien / le bouton Mail du tableau Bookings.
      handleClose(false);
      navigate(`/admin/guest/${data.booking.id}?bookingId=${data.booking.id}`);
    } catch (e: any) {
      console.error("[create-booking] threw", e);
      toast({ title: "Failed to create booking", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const copyLink = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create booking</DialogTitle>
          <DialogDescription>
            Generate a new stay and an invitation link the guest can use to claim it.
          </DialogDescription>
        </DialogHeader>

        {inviteUrl ? (
          <div className="space-y-3">
            <Label>Invitation link</Label>
            <div className="flex gap-2">
              <Input readOnly value={inviteUrl} className="font-mono text-xs" />
              <Button type="button" variant="outline" onClick={copyLink}>
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Share this with the guest. They'll be asked to sign in or sign up, then the booking will be linked to their account.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => handleClose(false)}>Done</Button>
              <Button onClick={reset}>Create another</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <Label htmlFor="guest_search">Guest</Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                  <Input
                    id="guest_search"
                    value={guestQuery}
                    placeholder="Search a guest by name or email…"
                    className="pl-8 pr-8"
                    autoComplete="off"
                    onFocus={() => setGuestListOpen(true)}
                    onBlur={() => setTimeout(() => setGuestListOpen(false), 150)}
                    onChange={(e) => {
                      // Taper dans la recherche déselectionne le guest SANS
                      // voler le focus (le saut vers #first_name est réservé
                      // au bouton + explicite — corrigé le 25 août 2026).
                      if (guestId !== "new") {
                        setGuestId("new");
                        setForm((f) => ({ ...f, email: "", first_name: "", last_name: "" }));
                      }
                      setGuestQuery(e.target.value);
                      setGuestListOpen(true);
                    }}
                  />
                  {guestId !== "new" && (
                    <button
                      type="button"
                      onClick={newGuestMode}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Clear selected guest"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  {guestListOpen && filteredGuests.length > 0 && (
                    <ul className="absolute z-50 mt-1 w-full max-h-56 overflow-y-auto rounded-md border border-border bg-background shadow-md">
                      {filteredGuests.map((g) => (
                        <li key={g.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => { e.preventDefault(); selectGuest(g); }}
                            className="w-full text-left px-3 py-2 text-sm hover:bg-muted"
                          >
                            <span className="font-medium">{`${g.first_name ?? ""} ${g.last_name ?? ""}`.trim() || g.email}</span>
                            <span className="text-muted-foreground"> — {g.email}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={newGuestMode}
                  title="New guest — clears the selection and jumps to the name fields below"
                  className={guestId === "new" ? "border-primary text-[#35532A]" : ""}
                >
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {guestId !== "new"
                  ? "Booking will be attached to this guest's profile."
                  : "New guest — fill in their name and email below."}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="first_name">First name</Label>
                <Input id="first_name" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="last_name">Last name</Label>
                <Input id="last_name" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
              </div>
            </div>
            <div>
              <Label htmlFor="email">Email *</Label>
              <Input
                id="email"
                type="email"
                required
                value={form.email}
                disabled={guestId !== "new"}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
              {guestId !== "new" && (
                <p className="mt-1 text-xs text-muted-foreground">From the guest's profile — edit it in the Guests tab.</p>
              )}
            </div>
            <div>
              <Label>Property</Label>
              <div className="mt-1 flex rounded-full bg-secondary p-0.5 max-w-xs">
                {PROPERTIES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setProperty(p)}
                    className={`flex-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                      property === p ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {PROPERTY_LABEL[p]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label htmlFor="retreat_name">Retreat / event name</Label>
              <Input id="retreat_name" value={form.retreat_name} onChange={(e) => setForm({ ...form, retreat_name: e.target.value })} placeholder="e.g. Yoga Retreat — June" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label htmlFor="check_in_date">Check-in</Label>
                <Input id="check_in_date" type="date" value={form.check_in_date} onChange={(e) => setForm({ ...form, check_in_date: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="check_out_date">Check-out</Label>
                <Input id="check_out_date" type="date" value={form.check_out_date} onChange={(e) => setForm({ ...form, check_out_date: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="guest_count">Guests <span className="text-muted-foreground font-normal">(optional — the retreat leader fills it in)</span></Label>
                <Input id="guest_count" type="number" min={1} max={50} placeholder="Left to the leader" value={form.guest_count} onChange={(e) => setForm({ ...form, guest_count: e.target.value })} />
              </div>
            </div>
            <div>
              <Label htmlFor="rental_price">Rental price <span className="text-muted-foreground font-normal">(€ incl. VAT, total for the stay)</span></Label>
              <Input
                id="rental_price"
                type="number"
                min={0}
                step="0.01"
                value={rentalPrice}
                placeholder={rentalQuote?.missing ? "night pricing not set" : "—"}
                onChange={(e) => { setRentalTouched(true); setRentalPrice(e.target.value); }}
                className="placeholder:italic placeholder:text-muted-foreground/50"
              />
              <p className="mt-1 text-xs text-muted-foreground">{rentalHint}</p>
            </div>
            <div>
              <Label htmlFor="internal_notes">Internal notes</Label>
              <Textarea id="internal_notes" rows={3} value={form.internal_notes} onChange={(e) => setForm({ ...form, internal_notes: e.target.value })} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => handleClose(false)} disabled={submitting}>Cancel</Button>
              <Button onClick={submit} disabled={submitting}>
                {submitting && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
                Create booking
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
