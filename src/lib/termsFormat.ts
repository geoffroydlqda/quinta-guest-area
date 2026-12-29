/**
 * Format texte des CGV (terms_versions.body) — volontairement minimal, éditable
 * par Geoffroy dans /admin/terms :
 *   # Titre            ## Sous-titre
 *   1.1. Clause        1.1.1. Sous-clause (indentée)
 *   - Puce             | a | b | ligne de tableau (1re ligne = en-têtes)
 *   ligne vide = nouveau paragraphe
 * Le rendu passe par des éléments React (TermsDocument) : jamais de HTML brut.
 */
export type TermsBlock =
  | { type: "h1" | "h2"; text: string; id: string }
  | { type: "clause"; number: string; text: string; depth: number }
  | { type: "list"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] }
  | { type: "p"; text: string; note: boolean };

const slug = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function parseTerms(body: string): TermsBlock[] {
  const out: TermsBlock[] = [];
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (!para.length) return;
    const text = para.join(" ").trim();
    para = [];
    const m = text.match(/^(\d+(?:\.\d+)+)\.?\s+(.*)$/);
    if (m) out.push({ type: "clause", number: m[1], text: m[2], depth: m[1].split(".").length });
    else out.push({ type: "p", text, note: text.startsWith("*") });
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const heading = line.match(/^(#{1,2})\s+(.*)$/);
    if (!line) flush();
    else if (heading) {
      flush();
      out.push({ type: heading[1].length === 1 ? "h1" : "h2", text: heading[2], id: slug(heading[2]) });
    } else if (/^[-•]\s+/.test(line)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^\s*[-•]\s+/.test(lines[i])) items.push(lines[i++].trim().replace(/^[-•]\s+/, ""));
      i--;
      out.push({ type: "list", items });
    } else if (line.startsWith("|")) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const row = cells(lines[i++]);
        if (!row.every((c) => /^:?-+:?$/.test(c))) rows.push(row); // séparateur markdown toléré
      }
      i--;
      if (rows.length) out.push({ type: "table", head: rows[0], rows: rows.slice(1) });
    } else para.push(line);
  }
  flush();
  return out;
}

/** 1.3 -> 1.4 ; 2 -> 3 */
export function nextVersion(v: string): string {
  const parts = v.split(".").map(Number);
  parts[parts.length - 1] += 1;
  return parts.join(".");
}
