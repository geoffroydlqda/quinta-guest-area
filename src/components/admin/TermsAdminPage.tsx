import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { TermsDocument } from "@/components/TermsDocument";
import { nextVersion } from "@/lib/termsFormat";
import { todayLisbon } from "@/lib/dates";
import { Check, Copy, ExternalLink, Loader2, Plus } from "lucide-react";

/**
 * CGV centralisées (29 déc 2026, demande Geoffroy). Un brouillon à la fois,
 * publication explicite ; une version publiée est immuable (trigger SQL) car
 * elle prouve ce que les guests ont accepté au paiement.
 */
type Row = {
  id: string; version: string; body: string; change_note: string | null; pdf_url: string | null;
  effective_from: string | null; published_at: string | null; updated_at: string;
};

const TERMS_URL = "https://guest.quintamor.com/terms";
const fmt = (d: string) =>
  new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function TermsAdminPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [linkedAt, setLinkedAt] = useState<string | null>(null);
  const [form, setForm] = useState({ version: "", body: "", change_note: "", effective_from: todayLisbon() });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const [v, a, s] = await Promise.all([
      supabase.from("terms_versions").select("*").order("created_at", { ascending: false }),
      supabase.from("terms_acceptances").select("terms_version"),
      supabase.from("app_settings").select("value").eq("key", "terms").maybeSingle(),
    ]);
    if (v.error) { setLoadError(true); return; }
    setLoadError(false);
    const list = (v.data ?? []) as Row[];
    setRows(list);
    const c: Record<string, number> = {};
    for (const r of a.data ?? []) if (r.terms_version) c[r.terms_version] = (c[r.terms_version] ?? 0) + 1;
    setCounts(c);
    setLinkedAt((s.data?.value as { stripe_linked_at?: string } | null)?.stripe_linked_at ?? null);
    const d = list.find((r) => !r.published_at);
    if (d) setForm({ version: d.version, body: d.body, change_note: d.change_note ?? "", effective_from: d.effective_from ?? todayLisbon() });
    setDirty(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (loadError) return <p className="text-sm">The terms couldn't be loaded. <button className="underline" onClick={load}>Try again</button></p>;
  if (!rows) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;

  const draft = rows.find((r) => !r.published_at) ?? null;
  const published = rows.filter((r) => r.published_at).sort((a, b) => b.published_at!.localeCompare(a.published_at!));
  const today = todayLisbon();
  const current = published.find((r) => (r.effective_from ?? "") <= today) ?? null;

  const edit = (patch: Partial<typeof form>) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const fail = (title: string, message?: string) => toast({ title, description: message, variant: "destructive" });

  const save = async (publish: boolean) => {
    if (!draft) return;
    setBusy(true);
    const { error } = await supabase.from("terms_versions").update({
      version: form.version.trim(), body: form.body, change_note: form.change_note.trim() || null,
      effective_from: form.effective_from || null,
      ...(publish ? { published_at: new Date().toISOString(), published_by: user?.email ?? null } : {}),
    }).eq("id", draft.id).select("id").single();
    setBusy(false);
    if (error) {
      fail(publish ? "Not published" : "Not saved",
        error.code === "23505" ? `Version ${form.version} already exists. Pick another number.`
          : error.code === "23514" ? "Check the version number (for example 1.4) and the effective date." : error.message);
      return;
    }
    toast({ title: publish ? `Version ${form.version} published` : "Draft saved" });
    await load();
  };

  const createDraft = async () => {
    setBusy(true);
    const { error } = await supabase.from("terms_versions").insert({
      version: nextVersion(published[0]?.version ?? "1.0"), body: current?.body ?? "",
    });
    setBusy(false);
    if (error) fail("Draft not created", error.message); else await load();
  };

  const discard = async () => {
    if (!draft) return;
    setBusy(true);
    const { error } = await supabase.from("terms_versions").delete().eq("id", draft.id);
    setBusy(false);
    if (error) fail("Draft not deleted", error.message); else await load();
  };

  const confirmStripe = async () => {
    setBusy(true);
    const { error } = await supabase.from("app_settings").upsert({ key: "terms", value: { stripe_linked_at: new Date().toISOString() } });
    setBusy(false);
    if (error) fail("Not saved", error.message); else await load();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(TERMS_URL);
      setCopied(true); setTimeout(() => setCopied(false), 1500);
    } catch { fail("Copy failed", TERMS_URL); }
  };

  const card = "rounded-2xl border border-border bg-card p-4 md:p-5";
  const canPublish = !!form.version.trim() && !!form.body.trim() && !!form.effective_from;

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={card}>
          <h2 className="text-sm font-semibold">Live version</h2>
          {current ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Version {current.version}, effective as of {fmt(current.effective_from!)}, published {fmt(current.published_at!)}
            </p>
          ) : <p className="mt-1 text-sm text-muted-foreground">Nothing published yet.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" asChild>
              <a href="/terms" target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" />Open page</a>
            </Button>
            <Button size="sm" variant="outline" onClick={copy}>
              {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}{copied ? "Copied" : "Copy link"}
            </Button>
          </div>
        </section>

        <section className={card}>
          <h2 className="text-sm font-semibold">Stripe checkout</h2>
          {linkedAt ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Linked since {fmt(linkedAt)}. Each payment now records the version the guest accepted.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted-foreground">
                In Stripe, go to Settings → Business → Public details and paste {TERMS_URL} under Terms of service.
                Then confirm here, so each payment records the version the guest accepted.
              </p>
              <Button className="mt-4" size="sm" variant="outline" disabled={busy} onClick={confirmStripe}>I've updated the link in Stripe</Button>
            </>
          )}
        </section>
      </div>

      {draft ? (
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Draft</h2>
              <p className="text-sm text-muted-foreground">
                {dirty ? "Unsaved changes" : `Saved ${fmt(draft.updated_at)}`} · not visible to guests until you publish
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <AlertDialog>
                <AlertDialogTrigger asChild><Button size="sm" variant="ghost" disabled={busy}>Delete draft</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
                    <AlertDialogDescription>Its text will be lost. The live version stays as it is.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep draft</AlertDialogCancel>
                    <AlertDialogAction onClick={discard}>Delete draft</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
              <Button size="sm" variant="outline" disabled={busy || !dirty} onClick={() => save(false)}>Save draft</Button>
              <AlertDialog>
                <AlertDialogTrigger asChild><Button size="sm" disabled={busy || !canPublish}>Publish…</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Publish version {form.version}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      It goes live on guest.quintamor.com/terms{form.effective_from > today ? ` on ${fmt(form.effective_from)}` : " right away"}.
                      A published version can't be edited or deleted. To change something later, publish a new version.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => save(true)}>Publish version {form.version}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-[7rem_11rem_1fr]">
            <label className="text-xs text-muted-foreground">Version
              <Input className="mt-1" value={form.version} onChange={(e) => edit({ version: e.target.value })} />
            </label>
            <label className="text-xs text-muted-foreground">Effective from
              <Input className="mt-1" type="date" value={form.effective_from} onChange={(e) => edit({ effective_from: e.target.value })} />
            </label>
            <label className="text-xs text-muted-foreground">What changed (internal note)
              <Input className="mt-1" value={form.change_note} onChange={(e) => edit({ change_note: e.target.value })} />
            </label>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <div className="min-w-0">
              <textarea
                aria-label="Terms text"
                className="h-[70vh] w-full resize-y rounded-xl border border-border bg-background p-3 font-mono text-[13px] leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={form.body}
                onChange={(e) => edit({ body: e.target.value })}
              />
              <p className="mt-1.5 text-xs text-muted-foreground">
                # Title · ## Subtitle · 1.1. Clause · - Bullet · | Column | Column | for tables · empty line between paragraphs
              </p>
            </div>
            <div className="h-[70vh] min-w-0 overflow-y-auto rounded-xl border border-border bg-background p-4 md:p-6">
              <TermsDocument body={form.body} />
            </div>
          </div>
        </section>
      ) : (
        <Button size="sm" disabled={busy} onClick={createDraft}><Plus className="mr-1.5 h-4 w-4" />New draft from the live version</Button>
      )}

      <section className={card}>
        <h2 className="text-sm font-semibold">Published versions</h2>
        <ul className="mt-3 divide-y divide-border text-sm">
          {published.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
              <a className="font-medium underline-offset-2 hover:underline" href={`/terms/${r.version}`} target="_blank" rel="noreferrer">Version {r.version}</a>
              <span className="text-muted-foreground">published {fmt(r.published_at!)}</span>
              {r.id === current?.id && <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">Live</span>}
              {r.pdf_url && <a className="text-muted-foreground underline" href={r.pdf_url} target="_blank" rel="noreferrer">PDF</a>}
              {counts[r.version] ? <span className="text-muted-foreground">accepted at {counts[r.version]} {counts[r.version] === 1 ? "payment" : "payments"}</span> : null}
              {r.change_note && <span className="basis-full text-muted-foreground">{r.change_note}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
