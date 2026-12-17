// Package the fictional workspace only, independently of the signed-in build.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { build } from "vite";

process.env.SF_STANDARD_UI = "1";
const result = await build({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    write: false,
    lib: {
      entry: "src/preview.tsx",
      name: "SiteFinderDemo",
      formats: ["iife"],
    },
  },
});
const files = [result].flat().flatMap(({ output }) => output);
const script = files.find((f) => f.type === "chunk" && f.isEntry);
const styles = files.find((f) => f.fileName.endsWith(".css"));
if (!script || !styles || files.length !== 2)
  throw new Error("Expected a self-contained preview with inline fonts.");
const js = script.code.replace(/<\/script/gi, "<\\/script");
const hash = createHash("sha256").update(js).digest("base64");
const license = await readFile(
  "node_modules/@fontsource-variable/manrope/LICENSE",
  "utf8",
);
const page = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SiteFinder · Offline demo</title>
<style>${styles.source}</style>
</head>
<body>
<div id="root"></div>
<script>${js}</script>
<!-- ${license.replaceAll("--", "—")} -->
</body>
</html>`;
// Outside dist: the workspace server must never serve a demo as the real app.
await mkdir(".local", { recursive: true });
await writeFile(".local/SiteFinder.html", page);
console.log(
  "Open mini-crm/.local/SiteFinder.html to explore the fictional workspaces.",
);
