// After the build: writes the service worker (listing every built file to keep for offline use)
// and 404.html, which GitHub Pages serves for deep links like /lib/catalogue.
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const dist = "dist";
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(dist, p).split("\\").join("/"));
  }
})(dist);
// pdf.js ships hundreds of character maps and font files. Precaching them would download a few
// megabytes before the app even opens, and almost none are ever needed, so they are fetched on
// demand instead and kept by the service worker's runtime cache once used.
const keep = files.filter(f => !/^(sw\.js|404\.html)$/.test(f) && !f.endsWith(".map") && !/\.(woff|ttf|eot)$/.test(f)
  && !f.startsWith("pdfjs/")
  && !(f.includes("cyrillic") || f.includes("greek") || f.includes("vietnamese")));
const version = Date.now().toString(36);
const sw = readFileSync("scripts/sw.template.js", "utf8")
  .replace("__VERSION__", version)
  .replace("__FILES__", JSON.stringify(["", "index.html", ...keep.filter(f => f !== "index.html")]));
writeFileSync(join(dist, "sw.js"), sw);

const base = process.env.BASE_PATH ?? "/lib/";
writeFileSync(join(dist, "404.html"), `<!doctype html><meta charset="utf-8"><title>lib</title><script>
try { sessionStorage.setItem("lib:redirect", location.pathname + location.search + location.hash); } catch (e) {}
location.replace(${JSON.stringify(base)});
</script>`);
console.log(`postbuild: sw.js (${keep.length} files, ${version}) and 404.html`);
