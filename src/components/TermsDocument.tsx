import { useMemo } from "react";
import { parseTerms } from "@/lib/termsFormat";

/** Rendu des CGV — partagé par la page publique /terms et l'aperçu de l'admin. */
export function TermsDocument({ body }: { body: string }) {
  const blocks = useMemo(() => parseTerms(body), [body]);
  return (
    <div className="text-[15px] leading-relaxed text-foreground">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "h1":
            return <h2 key={i} id={b.id} className="mt-12 first:mt-0 mb-4 pb-2 border-b border-border text-xl font-semibold scroll-mt-6">{b.text}</h2>;
          case "h2":
            return <h3 key={i} id={b.id} className="mt-8 mb-3 text-base font-semibold scroll-mt-6">{b.text}</h3>;
          case "clause":
            return (
              <div key={i} className={`mb-3 flex gap-3 ${b.depth > 2 ? "pl-6 sm:pl-12" : ""}`}>
                <span className="shrink-0 min-w-[2.5rem] tabular-nums text-muted-foreground">{b.number}</span>
                <p className="min-w-0 break-words">{b.text}</p>
              </div>
            );
          case "list":
            return (
              <ul key={i} className="mb-4 list-disc space-y-2 pl-5 marker:text-muted-foreground">
                {b.items.map((it, j) => <li key={j}>{it}</li>)}
              </ul>
            );
          case "table":
            return (
              <div key={i} className="mb-4 overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/60 text-left">
                      {b.head.map((c, j) => <th key={j} scope="col" className="px-3 py-2 font-medium text-muted-foreground">{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="border-t border-border align-top">
                        {r.map((c, k) => <td key={k} className="px-3 py-2">{c}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return <p key={i} className={`mb-4 ${b.note ? "text-sm text-muted-foreground" : ""}`}>{b.text}</p>;
        }
      })}
    </div>
  );
}
