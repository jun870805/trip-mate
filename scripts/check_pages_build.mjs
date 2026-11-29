import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";
const directory = path.resolve(process.argv[2] || "frontend/dist");
const index = await readFile(path.join(directory, "index.html"), "utf8");
const base = index.match(/href="([^"]*)icon\.png"/)?.[1];
assert.ok(
  base?.startsWith("/"),
  "Build assets must use an absolute deployment base",
);
const html = await readFile(path.join(directory, "404.html"), "utf8");
await access(path.join(directory, ".nojekyll"));
await access(path.join(directory, "icon.png"));
await access(path.join(directory, "templates", "旅程目錄範本.xlsx"));
for (const [, asset] of index.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)) {
  assert.ok(
    asset.startsWith(base),
    "JS and CSS must share the deployment base",
  );
  await access(path.join(directory, asset.slice(base.length)));
}
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, "404 build must contain the recovery script");
let redirected = "";
const location = {
  origin: "https://example.test",
  pathname: base + "trip/T001/tasks",
  search: "?x=1&text=京都",
  hash: "#detail",
  replace(value) {
    redirected = value;
  },
};
runInNewContext(script, { location, URL });
const destination = new URL(redirected);
assert.equal(destination.origin, location.origin);
assert.equal(destination.pathname, base);
assert.equal(
  destination.searchParams.get("__trip_route"),
  location.pathname + location.search + location.hash,
);
redirected = "";
location.pathname = base + "missing-page";
runInNewContext(script, { location, URL });
assert.equal(
  redirected,
  "",
  "Unknown paths must remain on the custom 404 page",
);
// Installable shell: manifest scope, start URL and the offline service worker.
assert.match(index, /viewport-fit=cover/, "viewport must cover the safe area");
assert.ok(
  index.includes(`l.href=base+"manifest.webmanifest"`) &&
    index.includes(`var base=${JSON.stringify(base)}`),
  "head bootstrap must choose the manifest before the first selection",
);
assert.ok(!/<link rel="manifest"/.test(index), "no static manifest link competes with the bootstrap");
const manifest = JSON.parse(
  await readFile(path.join(directory, "manifest.webmanifest"), "utf8"),
);
assert.equal(manifest.scope, base, "manifest scope must be the deployment base");
assert.equal(manifest.start_url, base);
assert.equal(manifest.display, "standalone");
assert.ok(!/[?#]/.test(manifest.start_url), "start URL must carry no query");
for (const icon of manifest.icons) {
  assert.ok(icon.src.startsWith(base));
  await access(path.join(directory, icon.src.slice(base.length)));
}
const worker = await readFile(path.join(directory, "sw.js"), "utf8");
const precache = JSON.parse(worker.match(/^const PRECACHE = (.*);$/m)[1]);
assert.equal(JSON.parse(worker.match(/^const BASE = (.*);$/m)[1]), base);
for (const url of precache) {
  assert.ok(url.startsWith(base), "SW precache must stay under the base: " + url);
  await access(path.join(directory, url.slice(base.length)));
}
for (const required of ["index.html", "icon.png", "manifest.webmanifest"])
  assert.ok(precache.includes(base + required), required + " must be precached");
for (const [, asset] of index.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g))
  assert.ok(precache.includes(asset), "app asset must be precached: " + asset);
assert.ok(!worker.includes("googleapis"), "SW must not name Google endpoints");
console.log(
  `GitHub Pages build checked: base ${base}, assets, 404 recovery and no redirect loop.`,
);
