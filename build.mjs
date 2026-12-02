// Build per a Cloudflare Pages (2026-12-02): copia la web a dist/ sense el que no s'ha de publicar
// (funcions i migracions de Supabase, correus, documentació, eines de build) i minifica el JS propi.
// MINIFY=0 per provar-ho sense minificar. Ús: npm run build  (sortida: dist/)
import { readdirSync, statSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const OUT = "dist";
const SKIP = new Set([".git", ".github", "node_modules", OUT, "supabase", "emails", "README.md",
  "build.mjs", "package.json", "package-lock.json", ".gitignore", ".nojekyll", "LICENSE", "wrangler.jsonc"]);
const MINIFY = process.env.MINIFY !== "0";
const esbuild = MINIFY ? await import("esbuild") : null;

rmSync(OUT, { recursive: true, force: true });
let n = 0, m = 0, before = 0, after = 0;
async function walk(dir) {
  for (const f of readdirSync(dir)) {
    const src = join(dir, f), rel = src.replace(/^\.[\\/]/, "");
    if (dir === "." && SKIP.has(f)) continue;
    const dst = join(OUT, rel);
    if (statSync(src).isDirectory()) { mkdirSync(dst, { recursive: true }); await walk(src); continue; }
    mkdirSync(join(dst, ".."), { recursive: true });
    // Només el JS propi; vendor/ ja ve minificat.
    if (MINIFY && f.endsWith(".js") && !rel.startsWith("vendor")) {
      const code = readFileSync(src, "utf8");
      // Sense "format": els noms de primer nivell (funcions globals entre scripts) no es canvien.
      const r = await esbuild.transform(code, { loader: "js", minify: true, legalComments: "none", charset: "utf8", target: "es2020" });
      writeFileSync(dst, r.code); before += code.length; after += r.code.length; m++;
    } else copyFileSync(src, dst);
    n++;
  }
}
await walk(".");
console.log(`dist/: ${n} fitxers` + (MINIFY ? `, ${m} JS minificats (${Math.round(before / 1024)} KB -> ${Math.round(after / 1024)} KB)` : ", sense minificar"));
