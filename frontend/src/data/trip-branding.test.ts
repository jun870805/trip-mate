import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyTripBranding } from "./trip-branding.ts";

const origin = "https://example.github.io";

type Node = {
  attrs: Record<string, string>;
  rel?: string;
  content?: string;
  removed: boolean;
  getAttribute(k: string): string | null;
  setAttribute(k: string, v: string): void;
  remove(): void;
};

function el(attrs: Record<string, string>): Node {
  return {
    attrs,
    rel: attrs.rel,
    content: attrs.content,
    removed: false,
    getAttribute(k) {
      return this.attrs[k] ?? null;
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    remove() {
      this.removed = true;
    },
  };
}

function fakeDoc() {
  const manifest = el({ rel: "manifest", href: "/manifest.webmanifest" });
  const title = el({ content: "蕃薯旅遊團" });
  const added: Node[] = [];
  const doc = {
    title: "蕃薯旅遊團",
    head: { appendChild: (n: Node) => added.push(n) },
    createElement: () => el({}),
    querySelector: (s: string) =>
      s.includes("manifest") ? manifest : s.includes("title") ? title : null,
  };
  return { doc: doc as unknown as Document, manifest, title, added };
}

const read = (m: Node) => {
  const h = m.attrs.href;
  return JSON.parse(decodeURIComponent(h.slice(h.indexOf(",") + 1)));
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("trip branding lifecycle", () => {
  for (const base of ["/", "/trip-mate/"]) {
    it(`brands name and cover, then restores everything (${base})`, async () => {
      const f = fakeDoc();
      const stop = applyTripBranding(
        f.doc,
        origin,
        base,
        { id: "T001", name: "大阪", cover: "https://i/a" },
        async () => "data:image/png;base64,AAAA",
      )!;
      await tick();
      assert.equal(f.doc.title, "大阪");
      assert.equal(f.title.content, "大阪");
      const m = read(f.manifest);
      assert.equal(m.name, "大阪");
      assert.equal(m.icons[0].src, "data:image/png;base64,AAAA");
      assert.equal(m.icons[1].src, `${origin}${base}icon.png`);
      assert.equal(m.start_url, `${origin}${base}trip/T001/overview`);
      assert.equal(f.added.length, 1);
      assert.equal(f.added[0].rel, "apple-touch-icon");
      stop();
      assert.equal(f.manifest.attrs.href, "/manifest.webmanifest");
      assert.equal(f.doc.title, "蕃薯旅遊團");
      assert.equal(f.title.content, "蕃薯旅遊團");
      assert.ok(f.added[0].removed);
    });
  }

  it("keeps the shared icon with no cover or a failed image", async () => {
    const f = fakeDoc();
    applyTripBranding(
      f.doc,
      origin,
      "/",
      { id: "T001", name: "大阪" },
      async () => null,
    );
    await tick();
    assert.equal(read(f.manifest).icons.length, 1);
    assert.equal(read(f.manifest).name, "大阪");
    assert.equal(f.added.length, 0);
  });

  it("a slow cover of the previous trip never lands on the next trip", async () => {
    const f = fakeDoc();
    let release!: (v: string | null) => void;
    const slow = new Promise<string | null>((r) => (release = r));
    const stopA = applyTripBranding(
      f.doc,
      origin,
      "/",
      { id: "T001", name: "甲", cover: "https://i/a" },
      () => slow,
    )!;
    stopA();
    applyTripBranding(
      f.doc,
      origin,
      "/",
      { id: "T002", name: "乙", cover: "https://i/b" },
      async () => "data:image/png;base64,BBBB",
    );
    await tick();
    release("data:image/png;base64,AAAA");
    await tick();
    const m = read(f.manifest);
    assert.equal(m.name, "乙");
    assert.equal(m.icons[0].src, "data:image/png;base64,BBBB");
    assert.equal(f.added.length, 1);
    assert.equal(f.added[0].attrs.href, "data:image/png;base64,BBBB");
  });
});
