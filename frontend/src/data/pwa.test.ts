import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import {
  createDefaultManifest,
  createManifestBootstrap,
  createServiceWorker,
  createTripManifest,
  manifestDataUrl,
} from "./pwa.ts";
import { parseRoute } from "./routing.ts";
import { createCoverIcon, squareCrop } from "./cover-icon.ts";
describe("trip cover icon", () => {
  const png = "data:image/png;base64,AAAA";
  const fakeCanvas = (result: string | Error) =>
    (() => {
      const calls: number[][] = [];
      return {
        calls,
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: (_i: unknown, ...a: number[]) => calls.push(a),
        }),
        toDataURL: () => {
          if (result instanceof Error) throw result;
          return result;
        },
      } as unknown as HTMLCanvasElement & { calls: number[][] };
    });
  const loader = (width: number, height: number) => async () => ({
    image: {} as CanvasImageSource,
    width,
    height,
  });

  it("center-crops landscape and portrait covers to a square", () => {
    assert.deepEqual(squareCrop(400, 200), { sx: 100, sy: 0, side: 200 });
    assert.deepEqual(squareCrop(200, 301), { sx: 0, sy: 50, side: 200 });
  });

  it("returns a PNG data URL drawn from the cropped square", async () => {
    const canvas = fakeCanvas(png)();
    const icon = await createCoverIcon(
      "https://img.example/a.jpg",
      loader(400, 200),
      () => canvas,
    );
    assert.equal(icon, png);
    assert.deepEqual(canvas.calls[0], [100, 0, 200, 200, 0, 0, 512, 512]);
  });

  it("falls back to null for missing, non-HTTP(S), failed or tainted covers", async () => {
    const ok = () => fakeCanvas(png)();
    assert.equal(await createCoverIcon(undefined, loader(10, 10), ok), null);
    assert.equal(await createCoverIcon("", loader(10, 10), ok), null);
    assert.equal(
      await createCoverIcon("javascript:alert(1)", loader(10, 10), ok),
      null,
    );
    assert.equal(
      await createCoverIcon(
        "https://img.example/a.jpg",
        async () => {
          throw new Error("load");
        },
        ok,
      ),
      null,
    );
    assert.equal(
      await createCoverIcon("https://img.example/a.jpg", loader(0, 0), ok),
      null,
    );
    assert.equal(
      await createCoverIcon(
        "https://img.example/a.jpg",
        loader(10, 10),
        fakeCanvas(new Error("SecurityError")),
      ),
      null,
    );
    assert.equal(
      await createCoverIcon(
        "https://img.example/a.jpg",
        loader(10, 10),
        fakeCanvas("data:,"),
      ),
      null,
    );
  });

  it("uses the cover only in the trip manifest, keeping start and scope", () => {
    const withIcon = createTripManifest(
      origin,
      "/trip-mate/",
      { id: "T001", name: "大阪" },
      "data:image/png;base64,AAAA",
    );
    assert.equal(withIcon.icons[0].src, "data:image/png;base64,AAAA");
    assert.equal(withIcon.icons[1].src, `${origin}/trip-mate/icon.png`);
    assert.equal(withIcon.start_url, `${origin}/trip-mate/trip/T001/overview`);
    const plain = createTripManifest(origin, "/trip-mate/", {
      id: "T001",
      name: "大阪",
    });
    assert.equal(plain.icons[0].src, `${origin}/trip-mate/icon.png`);
    const bad = createTripManifest(
      origin,
      "/",
      { id: "T001", name: "大阪" },
      "javascript:1",
    );
    assert.equal(bad.icons[0].src, `${origin}/icon.png`);
  });
});

const origin = "https://example.github.io";
const tabs = ["overview", "itinerary", "fund", "expenses", "tasks"];

describe("trip manifest", () => {
  for (const base of ["/", "/trip-mate/"]) {
    it(`opens the trip overview and scopes every sibling page (${base})`, () => {
      const manifest = createTripManifest(origin, base, {
        id: "T001",
        name: "大阪三日",
      });
      const start = new URL(manifest.start_url);
      assert.equal(start.pathname, `${base}trip/T001/overview`);
      assert.equal(start.search, "");
      assert.equal(start.hash, "");
      assert.equal(manifest.display, "standalone");
      assert.equal(manifest.id, manifest.start_url);
      const scope = new URL(manifest.scope);
      assert.equal(scope.origin, origin);
      assert.equal(scope.pathname, base);
      for (const tab of tabs) {
        const page = `${base}trip/T001/${tab}`;
        assert.ok(page.startsWith(scope.pathname), page);
        assert.equal(parseRoute(page, base).notFound, false);
      }
      assert.ok(start.pathname.startsWith(scope.pathname));
      assert.ok(new URL(manifest.icons[0].src).pathname.startsWith(base));
    });
  }

  it("gives each trip its own identity and no token or query", () => {
    const a = createTripManifest(origin, "/", { id: "T001", name: "A" });
    const b = createTripManifest(origin, "/", { id: "T002", name: "B" });
    assert.notEqual(a.id, b.id);
    for (const url of [a.id, a.start_url, a.scope, a.icons[0].src])
      assert.ok(!/[?#]|token|key/i.test(url), url);
  });

  it("falls back to the app name and shortens long names", () => {
    const empty = createTripManifest(origin, "/", { id: "T001", name: " " });
    assert.equal(empty.name, "蕃薯旅遊團");
    const long = createTripManifest(origin, "/", {
      id: "T001",
      name: "一二三四五六七八九十甲乙丙丁",
    });
    assert.equal(Array.from(long.short_name).length, 12);
  });

  it("default manifest starts at the base and stays in scope", () => {
    const manifest = createDefaultManifest("/trip-mate");
    assert.equal(manifest.start_url, "/trip-mate/");
    assert.equal(manifest.scope, "/trip-mate/");
    assert.ok(manifest.icons[0].src.startsWith("/trip-mate/"));
  });

  it("encodes the manifest as a data URL that round-trips", () => {
    const manifest = createTripManifest(origin, "/", {
      id: "T001",
      name: "京都 & 奈良 <3>",
    });
    const url = manifestDataUrl(manifest);
    assert.ok(url.startsWith("data:application/manifest+json"));
    const json = decodeURIComponent(url.slice(url.indexOf(",") + 1));
    assert.deepEqual(JSON.parse(json), manifest);
  });
});

function loadWorker(
  base: string,
  assets = [base + "assets/app-1.js"],
  stores = new Map<string, Map<string, string>>(),
  version = "v1",
) {
  const source = createServiceWorker(base, version, [
    base + "index.html",
    base + "icon.png",
    base + "manifest.webmanifest",
    ...assets,
  ]);
  const listeners: Record<string, (event: any) => void> = {};
  const fetched: string[] = [];
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        async addAll(requests: Request[]) {
          for (const request of requests)
            store.set(new URL(request.url).pathname, "cached:" + request.url);
        },
        async match(key: string) {
          return store.get(new URL(key, origin).pathname) ?? undefined;
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };
  runInNewContext(source, {
    self: {
      addEventListener: (type: string, fn: (event: any) => void) =>
        (listeners[type] = fn),
      location: { origin },
      clients: { claim: async () => undefined },
    },
    caches,
    Request: class {
      url: string;
      constructor(url: string) {
        this.url = new URL(url, origin).href;
      }
    },
    URL,
    RegExp,
    fetch: async (request: { url: string }) => {
      fetched.push(request.url);
      throw new TypeError("offline");
    },
  });
  const run = async (type: string, event: any = {}) => {
    let pending: Promise<unknown> = Promise.resolve();
    listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
  };
  const request = (url: string, extra: object = {}) => {
    let response: Promise<unknown> | undefined;
    listeners.fetch({
      request: { url, method: "GET", mode: "cors", ...extra },
      respondWith: (value: Promise<unknown>) => (response = value),
    });
    return response;
  };
  return { run, request, stores, fetched };
}

describe("service worker", () => {
  for (const base of ["/", "/trip-mate/"]) {
    it(`serves every trip deep link from the cached shell offline (${base})`, async () => {
      const worker = loadWorker(base);
      await worker.run("install");
      for (const path of [
        "",
        "index.html",
        ...tabs.map((tab) => `trip/T001/${tab}`),
        "demo/T001/overview",
      ]) {
        const result = await worker.request(`${origin}${base}${path}`, {
          mode: "navigate",
        });
        assert.equal(result, `cached:${origin}${base}index.html`, path);
      }
      assert.deepEqual(worker.fetched, []);
    });

    it(`serves precached assets and leaves everything else alone (${base})`, async () => {
      const worker = loadWorker(base);
      await worker.run("install");
      assert.equal(
        await worker.request(`${origin}${base}assets/app-1.js`),
        `cached:${origin}${base}assets/app-1.js`,
      );
      const untouched = [
        `${origin}${base}templates/旅程目錄範本.xlsx`,
        `${origin}${base}missing-page`,
        "https://sheets.googleapis.com/v4/spreadsheets/x/values:batchGet?key=k",
        "https://accounts.google.com/gsi/client",
        "https://fonts.googleapis.com/css2?family=x",
      ];
      for (const url of untouched) {
        assert.equal(await worker.request(url), undefined, url);
        assert.equal(
          await worker.request(url, { mode: "navigate" }),
          undefined,
          url,
        );
      }
    });
  }

  it("never intercepts writes or paths outside the base", async () => {
    const worker = loadWorker("/trip-mate/");
    await worker.run("install");
    const app = `${origin}/trip-mate/assets/app-1.js`;
    assert.equal(await worker.request(app, { method: "POST" }), undefined);
    assert.equal(await worker.request(app, { method: "PUT" }), undefined);
    assert.equal(
      await worker.request(`${origin}/other/trip/T001/overview`, {
        mode: "navigate",
      }),
      undefined,
    );
  });

  it("only precaches files under its own base and removes old versions", async () => {
    const source = createServiceWorker("/trip-mate/", "v2", [
      "/trip-mate/index.html",
      "/outside/leak.js",
      "/trip-mate/sw.js",
    ]);
    assert.ok(!source.includes("/outside/leak.js"));
    assert.ok(!source.includes('"/trip-mate/sw.js"'));
    const worker = loadWorker("/trip-mate/");
    await worker.run("install");
    worker.stores.set("trip-mate-shell:/trip-mate/:old", new Map());
    worker.stores.set("trip-mate-shell:/:other-deployment", new Map());
    worker.stores.set("unrelated-cache", new Map());
    await worker.run("activate");
    assert.ok(!worker.stores.has("trip-mate-shell:/trip-mate/:old"));
    assert.ok(worker.stores.has("trip-mate-shell:/:other-deployment"));
    assert.ok(worker.stores.has("unrelated-cache"));
    assert.ok(worker.stores.has("trip-mate-shell:/trip-mate/:v1"));
  });

  it("two deployments on one origin keep their own offline shell across installs and upgrades", async () => {
    const shared = new Map<string, Map<string, string>>();
    const root = loadWorker("/", undefined, shared);
    const sub = loadWorker("/trip-mate/", undefined, shared);
    await root.run("install");
    await sub.run("install");
    await root.run("activate");
    await sub.run("activate");
    const upgraded = loadWorker("/trip-mate/", undefined, shared, "v2");
    await upgraded.run("install");
    await upgraded.run("activate");
    for (const [worker, base] of [
      [root, "/"],
      [upgraded, "/trip-mate/"],
    ] as const)
      assert.equal(
        await worker.request(`${origin}${base}trip/T001/itinerary`, {
          mode: "navigate",
        }),
        `cached:${origin}${base}index.html`,
      );
    assert.ok(shared.has("trip-mate-shell:/:v1"));
    assert.ok(!shared.has("trip-mate-shell:/trip-mate/:v1"));
  });
});

describe("manifest bootstrap", () => {
  const run = (base: string, pathname: string, search = "", hash = "") => {
    let link: { rel?: string; href?: string } = {};
    runInNewContext(createManifestBootstrap(base), {
      location: { origin, pathname, search, hash },
      document: {
        createElement: () => (link = {}),
        head: { appendChild() {} },
      },
      encodeURIComponent,
      JSON,
      URL,
      URLSearchParams,
    });
    return link;
  };
  for (const base of ["/", "/trip-mate/"])
    it(`chooses the route's manifest before any catalog read (${base})`, () => {
      for (const tab of ["overview", "itinerary", "tasks", ""]) {
        const link = run(base, `${base}trip/T001/${tab}`);
        assert.equal(link.rel, "manifest");
        const manifest = JSON.parse(
          decodeURIComponent(link.href!.slice(link.href!.indexOf(",") + 1)),
        );
        assert.deepEqual(
          manifest,
          createTripManifest(origin, base, { id: "T001", name: "" }),
        );
      }
      assert.equal(run(base, base).href, base + "manifest.webmanifest");
      // First visit through the GitHub Pages 404 recovery or a legacy hash route.
      const expected = createTripManifest(origin, base, { id: "T002", name: "" });
      const restored = (link: { href?: string }) =>
        JSON.parse(decodeURIComponent(link.href!.slice(link.href!.indexOf(",") + 1)));
      for (const [search, hash] of [
        [`?__trip_route=${encodeURIComponent(`${base}trip/T002/tasks?x=1#d`)}`, ""],
        ["", "#/trip/T002/fund"],
      ]) {
        const manifest = restored(run(base, base, search, hash));
        assert.deepEqual(manifest, expected);
        assert.ok(!/[?#]/.test(manifest.start_url));
      }
      for (const search of [
        "?__trip_route=//evil.test/trip/T002/overview",
        `?__trip_route=${encodeURIComponent("https://evil.test/trip/T002/overview")}`,
        `?__trip_route=${encodeURIComponent("/other/trip/T002/overview")}`,
        `?__trip_route=${encodeURIComponent(`${base}trip/bad`)}`,
      ])
        assert.equal(run(base, base, search).href, base + "manifest.webmanifest", search);
      assert.equal(run(base, base + "demo/T001/overview").href, base + "manifest.webmanifest");
      assert.equal(run(base, "/elsewhere/trip/T001/overview").href, base + "manifest.webmanifest");
    });
});
