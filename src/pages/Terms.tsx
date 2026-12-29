/**
 * Page publique des CGV (29 déc 2026) — /terms (version en vigueur) et
 * /terms/:version (archive). URL de référence : case à cocher Stripe, emails,
 * brochure, site. Contenu : table terms_versions, édité dans /admin/terms.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FileText, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { TermsDocument } from "@/components/TermsDocument";

type PublicTerms = {
  version: string; body: string; pdf_url: string | null;
  effective_from: string; published_at: string; is_current: boolean;
};

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const Terms = () => {
  const { version } = useParams();
  const [terms, setTerms] = useState<PublicTerms | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");

  useEffect(() => { document.title = "Terms & Conditions — Quinta do Amor"; }, []);
  useEffect(() => {
    let cancelled = false;
    setState("loading");
    supabase.rpc("get_public_terms", version ? { p_version: version } : {}).then(({ data, error }) => {
      if (cancelled) return;
      const row = (data as PublicTerms[] | null)?.[0] ?? null;
      setTerms(row);
      setState(error ? "error" : row ? "ready" : "missing");
    });
    return () => { cancelled = true; };
  }, [version]);

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-[720px] px-4 py-10 sm:py-16">
        <p className="text-sm text-muted-foreground">Quinta do Amor</p>
        <h1 className="mt-1 text-3xl font-semibold">Terms &amp; Conditions</h1>

        {state === "loading" && (
          <div className="mt-10 flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        )}
        {(state === "missing" || state === "error") && (
          <p className="mt-10">
            {state === "missing" ? "This version doesn't exist." : "The terms couldn't be loaded. Please refresh the page."}{" "}
            Write to <a className="underline" href="mailto:hello@quintamor.com">hello@quintamor.com</a> and we'll send them to you.
          </p>
        )}
        {state === "ready" && terms && (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Version {terms.version} · Effective as of {fmtDate(terms.effective_from)}
            </p>
            {!terms.is_current && (
              <p className="mt-4 rounded-xl border border-border bg-muted/60 px-4 py-3 text-sm">
                This is an earlier version. <Link className="underline" to="/terms">See the current terms</Link>
              </p>
            )}
            <div className="mt-10">
              {terms.body.trim()
                ? <TermsDocument body={terms.body} />
                : terms.pdf_url && (
                  <a className="inline-flex items-center gap-2 underline" href={terms.pdf_url} target="_blank" rel="noreferrer">
                    <FileText className="h-4 w-4" /> Open version {terms.version} (PDF)
                  </a>
                )}
            </div>
            <p className="mt-12 border-t border-border pt-6 text-sm text-muted-foreground">
              Questions about these terms? <a className="underline" href="mailto:hello@quintamor.com">hello@quintamor.com</a>
            </p>
          </>
        )}
      </main>
    </div>
  );
};

export default Terms;
