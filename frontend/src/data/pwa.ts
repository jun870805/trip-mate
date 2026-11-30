import { APP_ROUTE_PATTERN, normalizeBase } from "./routing.ts";

export const APP_NAME = "蕃薯旅遊團";
const THEME = "#795d48";
const BACKGROUND = "#f3ebdf";

function icons(origin: string, base: string) {
  return [
    {
      src: `${origin}${base}icon.png`,
      sizes: "1254x1254",
      type: "image/png",
      purpose: "any",
    },
  ];
}

/**
 * Manifest for one trip. The start URL is that trip's overview — a plain
 * app path with no query, token or stored "last trip". Scope is the whole
 * deployment base so every sibling page of the trip (and the app itself) stays
 * inside the same standalone window. Absolute URLs are required because the
 * manifest is delivered as a data: URL.
 */
export function createTripManifest(
  origin: string,
  base: string,
  trip: { id: string; name: string },
  coverIcon?: string | null,
) {
  const root = normalizeBase(base);
  const start = `${origin}${root}trip/${encodeURIComponent(trip.id)}/overview`;
  const name = trip.name.trim() || APP_NAME;
  // The cover leads; the shared HTTP(S) icon stays as the installer's fallback
  // for browsers that ignore or reject a data: icon.
  const tripIcons = coverIcon?.startsWith("data:image/png;base64,")
    ? [
        {
          src: coverIcon,
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        },
        ...icons(origin, root),
      ]
    : icons(origin, root);
  return {
    id: start,
    name,
    short_name: Array.from(name).slice(0, 12).join(""),
    start_url: start,
    scope: `${origin}${root}`,
    display: "standalone",
    theme_color: THEME,
    background_color: BACKGROUND,
    lang: "zh-Hant",
    icons: tripIcons,
  };
}

/** Static default (no trip selected): opens the trip list inside the same scope. */
export function createDefaultManifest(base: string) {
  const root = normalizeBase(base);
  return {
    id: root,
    name: APP_NAME,
    short_name: APP_NAME,
    start_url: root,
    scope: root,
    display: "standalone",
    theme_color: THEME,
    background_color: BACKGROUND,
    lang: "zh-Hant",
    icons: [
      {
        src: `${root}icon.png`,
        sizes: "1254x1254",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}

export function manifestDataUrl(manifest: object): string {
  return (
    "data:application/manifest+json;charset=utf-8," +
    encodeURIComponent(JSON.stringify(manifest))
  );
}

/**
 * Service worker source. It only ever answers same-origin GET requests under
 * the deployment base: the precached app shell/static assets and navigations to
 * known app routes. Google/Sheets/OAuth/AI requests and every non-GET request
 * are never intercepted, so nothing but static files is cached here. Offline
 * trip data lives in the page's snapshot store, not in this worker.
 */
export function createServiceWorker(
  base: string,
  version: string,
  assets: string[],
): string {
  const root = normalizeBase(base);
  const precache = [...new Set(assets)]
    .filter((file) => file.startsWith(root) && file !== root + "sw.js")
    .sort();
  const json = (value: unknown) =>
    JSON.stringify(value).replaceAll("<", "\\u003c");
  return `"use strict";
const BASE = ${json(root)};
// Cache Storage is shared per origin: the deployment base is part of the name so
// another deployment's worker (e.g. "/" vs "/repo/") never deletes these caches.
const PREFIX = "trip-mate-shell:" + BASE + ":";
const CACHE = PREFIX + ${json(version)};
const SHELL = BASE + "index.html";
const PRECACHE = ${json(precache)};
const ROUTE = new RegExp(${json(APP_ROUTE_PATTERN)});
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(
        PRECACHE.map((url) => new Request(url, { cache: "reload" })),
      );
    }),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(PREFIX) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
function isAppNavigation(url) {
  if (!url.pathname.startsWith(BASE)) return false;
  const relative = url.pathname.slice(BASE.length);
  return relative === "" || relative === "index.html" || ROUTE.test(relative);
}
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE))
    return;
  if (request.mode === "navigate") {
    if (!isAppNavigation(url)) return;
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(SHELL))
        .then((shell) => shell || fetch(request)),
    );
    return;
  }
  if (!PRECACHE.includes(url.pathname)) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(url.pathname))
      .then((hit) => hit || fetch(request)),
  );
});
`;
}

/**
 * Inline <head> script. It runs while the document is still being parsed and
 * inserts the manifest link, so the browser's first manifest selection already
 * has the start_url/scope for the route in the address bar (no dependence on the
 * asynchronous catalog read or on swapping the manifest later). The trip name is
 * not known yet; the React hook refines the name only. After a GitHub Pages 404
 * hop the real route is in `?__trip_route=` (or a legacy `#/` hash), so those are
 * resolved with the same same-origin/base rules as initialRouteUrl.
 */
export function createManifestBootstrap(base: string): string {
  const root = normalizeBase(base);
  const json = (value: unknown) =>
    JSON.stringify(value).replaceAll("<", "\\u003c");
  return `(function(){
var base=${json(root)},o=location.origin,l=document.createElement("link");
l.rel="manifest";
var path=location.pathname;
try{
if(path===base||path===base+"index.html"){
var r=new URLSearchParams(location.search).get("__trip_route"),t=null;
if(r!==null){if(r.charAt(0)==="/"&&r.charAt(1)!=="/")t=new URL(r,o).pathname}
else if(location.hash.indexOf("#/")===0)t=new URL(base+location.hash.slice(2).split("?")[0],o).pathname;
if(t!==null&&t.indexOf(base)===0)path=t;
}
}catch(e){}
var m=path.indexOf(base)===0?new RegExp("^trip/(T(?:[0-9]{3}|[1-9][0-9]{3}))(?:/|$)").exec(path.slice(base.length)):null;
if(m){
var s=o+base+"trip/"+m[1]+"/overview";
l.href="data:application/manifest+json;charset=utf-8,"+encodeURIComponent(JSON.stringify({id:s,name:${json(APP_NAME)},short_name:${json(APP_NAME)},start_url:s,scope:o+base,display:"standalone",theme_color:${json(THEME)},background_color:${json(BACKGROUND)},lang:"zh-Hant",icons:[{src:o+base+"icon.png",sizes:"1254x1254",type:"image/png",purpose:"any"}]}));
}else l.href=base+"manifest.webmanifest";
document.head.appendChild(l);
})();`;
}
