import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextVersion, parseTerms } from "@/lib/termsFormat";

describe("parseTerms", () => {
  it("découpe titres, clauses, sous-clauses, puces, tableaux et notes", () => {
    const b = parseTerms("# A\n\n1.1. One\ntwo\n\n1.1.1. Sub\n\n- x\n- y\n\n| h | k |\n|---|---|\n| 1 | 2 |\n\n*note");
    expect(b.map((x) => x.type)).toEqual(["h1", "clause", "clause", "list", "table", "p"]);
    expect(b[1]).toMatchObject({ number: "1.1", text: "One two", depth: 2 });
    expect(b[2]).toMatchObject({ depth: 3 });
    expect(b[4]).toMatchObject({ head: ["h", "k"], rows: [["1", "2"]] });
    expect(b[5]).toMatchObject({ note: true });
  });
  it.each(["docs/legal/terms-v1.3.md", "docs/legal/terms-v1.4-draft.md"])("ne perd aucun mot de %s", (f) => {
    const src = readFileSync(f, "utf8");
    const words = (s: string) => s.replace(/[|#]/g, " ").replace(/^- /gm, " ").replace(/(\d)\.(\s)/g, "$1$2").split(/\s+/).filter(Boolean);
    const out = parseTerms(src).map((b) =>
      b.type === "clause" ? `${b.number} ${b.text}` : b.type === "list" ? b.items.join(" ")
        : b.type === "table" ? [b.head, ...b.rows].flat().join(" ") : b.text).join(" ");
    expect(words(out)).toEqual(words(src));
  });
  it("incrémente la version", () => { expect(nextVersion("1.3")).toBe("1.4"); expect(nextVersion("1.9")).toBe("1.10"); });
});
