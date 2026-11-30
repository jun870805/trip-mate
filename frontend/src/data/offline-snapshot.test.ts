import { describe, it } from "node:test";
import assert from "node:assert/strict";
import demo from "./demo.json" with { type: "json" };
import { parseCatalog, parseTrip } from "./portal.ts";
import type { Workbook } from "./portal.ts";
import {
  classifyReadFailure,
  createSnapshot,
  createSnapshotStore,
  safeMapUrl,
  snapshotScope,
  formatSavedAt,
  isNetworkFailure,
  parseSnapshot,
  snapshotToTripData,
} from "./offline-snapshot.ts";
import type { SnapshotStorage } from "./offline-snapshot.ts";
import { PortalReadError } from "./portal-api.ts";

const book = demo as unknown as Workbook;
const [trip] = parseCatalog(book["旅程清單"]);
const data = () => parseTrip(trip, book);
const memoryStorage = (): SnapshotStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
};
const now = new Date("2027-04-01T03:04:00Z");

describe("offline snapshot allowlist", () => {
  it("keeps overview and itinerary fields only, never private data", () => {
    const source = data();
    assert.ok(source.members.length > 0 && source.transactions.length > 0);
    source.tables["飯店"][0]["電話"] = "+81-6-0000-0000";
    source.tables["飯店"][0]["價格"] = "JPY 99999";
    source.tables["航班"][0]["備註"] = "訂位代號 ABC123";
    source.tables["每日行程"][0]["說明"] = "聯絡 0912-345-678";
    source.tables["每日行程"][0]["內文"] = "[票券](https://x.test/t?token=abc123)";
    source.tables["每日行程"][0]["地圖網址"] =
      "https://www.google.com/maps/search/?api=1&query=a&access_token=zzz9#access_token=frag7";
    source.tables["飯店"][0]["地圖網址"] = "https://evil.test/maps?q=1";
    source.note = "團長電話 0987-654-321";
    const snapshot = createSnapshot(source, "catalog", now)!;
    const json = JSON.stringify(snapshot);
    for (const secret of [
      "0912-345-678",
      "0987-654-321",
      "frag7",
      "evil.test",
      "abc123",
      "zzz9",
      "demo_sheet",
      "+81-6-0000-0000",
      "JPY 99999",
      "ABC123",
    ])
      assert.ok(!json.includes(secret), secret);
    assert.deepEqual(Object.keys(snapshot.tables).sort(), [
      "每日行程",
      "航班",
      "飯店",
    ]);
    assert.ok(snapshot.tables["每日行程"].length > 0);
    assert.ok(!("members" in snapshot) && !("transactions" in snapshot));
    assert.ok(!("spreadsheetId" in snapshot.trip));
    assert.equal(snapshot.trip.id, "T001");
  });

  it("does not snapshot a partial read", () => {
    const source = data();
    source.sectionErrors = { itinerary: "壞列" };
    assert.equal(createSnapshot(source, "catalog", now), null);
  });

  it("rebuilds display data with empty uncached sections", () => {
    const display = snapshotToTripData(createSnapshot(data(), "c", now)!);
    assert.equal(display.members.length, 0);
    assert.equal(display.trip.spreadsheetId, "");
    assert.equal(display.tables["開團待辦"].length, 0);
    assert.equal(display.tables["收款明細"].length, 0);
    assert.ok(display.tables["每日行程"].length > 0);
    assert.equal(display.rate, 4.5);
  });
});

describe("storage namespace and links", () => {
  it("never writes the raw catalog or trip spreadsheet id", () => {
    const storage = memoryStorage();
    const scope = snapshotScope("CATALOG_SHEET_ID_123", "/trip-mate/");
    createSnapshotStore(storage, scope).save(data(), now);
    const dump = JSON.stringify([...storage.map.entries()]);
    assert.ok(!dump.includes("CATALOG_SHEET_ID_123") && !dump.includes("demo_sheet"));
    assert.match(scope, /^[0-9a-f]{16}$/);
    assert.notEqual(scope, snapshotScope("CATALOG_SHEET_ID_123", "/"));
    assert.notEqual(scope, snapshotScope("OTHER", "/trip-mate/"));
  });
  it("keeps deployments on one origin separate when pruning", () => {
    const storage = memoryStorage();
    const a = createSnapshotStore(storage, snapshotScope("c", "/"));
    const b = createSnapshotStore(storage, snapshotScope("c", "/trip-mate/"));
    a.save(data(), now);
    b.save(data(), now);
    a.prune([]);
    assert.equal(a.load("T001"), null);
    assert.ok(b.load("T001"));
  });
  it("rebuilds Google Maps links from allowed parts only", () => {
    assert.equal(
      safeMapUrl("https://www.google.com/maps/search/?api=1&query=Osaka"),
      "https://www.google.com/maps/search/?api=1&query=Osaka",
    );
    assert.equal(
      safeMapUrl("https://www.google.com/maps/search/?query=Osaka&access_token=a&key=b#access_token=c"),
      "https://www.google.com/maps/search/?query=Osaka",
    );
    assert.equal(safeMapUrl("https://maps.app.goo.gl/AbCd12"), "https://maps.app.goo.gl/AbCd12");
    for (const bad of [
      "javascript:alert(1)",
      "http://www.google.com/maps",
      "https://u:p@www.google.com/maps",
      "https://www.google.com/search?q=x",
      "https://www.google.com/maps/access_token/abc",
      "https://maps.test/?q=Osaka",
      "not a url",
    ])
      assert.equal(safeMapUrl(bad), "", bad);
  });
});

describe("offline snapshot store", () => {
  it("round-trips per trip and isolates trips from each other", () => {
    const storage = memoryStorage();
    const store = createSnapshotStore(storage, "catalog");
    const other = data();
    other.trip = { ...other.trip, id: "T002", name: "另一趟" };
    assert.ok(store.save(data(), now));
    assert.ok(store.save(other, now));
    assert.equal(store.load("T001")?.trip.name, trip.name);
    assert.equal(store.load("T002")?.trip.name, "另一趟");
    assert.equal(store.load("T003"), null);
    store.clear("T001");
    assert.equal(store.load("T001"), null);
    assert.ok(store.load("T002"));
  });

  it("ignores snapshots from another catalog, trip id or version", () => {
    const storage = memoryStorage();
    createSnapshotStore(storage, "catalog").save(data(), now);
    assert.equal(createSnapshotStore(storage, "other").load("T001"), null);
    const key = [...storage.map.keys()][0];
    const saved = JSON.parse(storage.map.get(key)!);
    storage.map.set(key, JSON.stringify({ ...saved, version: 2 }));
    assert.equal(createSnapshotStore(storage, "catalog").load("T001"), null);
    storage.map.set(key, JSON.stringify({ ...saved, trip: { ...saved.trip, id: "T009" } }));
    assert.equal(createSnapshotStore(storage, "catalog").load("T001"), null);
    storage.map.set(key, "{not json");
    assert.equal(createSnapshotStore(storage, "catalog").load("T001"), null);
  });

  it("drops extra fields smuggled into stored JSON when loading", () => {
    const stored = JSON.parse(
      JSON.stringify(createSnapshot(data(), "c", now)),
    );
    stored.members = [{ id: "M1" }];
    stored.trip.spreadsheetId = "secret";
    stored.tables["飯店"][0]["電話"] = "0900";
    stored.tables["開團待辦"] = [{ 事項: "x" }];
    const loaded = parseSnapshot(stored, "c", "T001")!;
    const json = JSON.stringify(loaded);
    assert.ok(!/secret|0900|M1|開團待辦/.test(json));
  });

  it("prunes trips no longer listed and tolerates unavailable storage", () => {
    const storage = memoryStorage();
    const store = createSnapshotStore(storage, "catalog");
    const other = data();
    other.trip = { ...other.trip, id: "T002" };
    store.save(data(), now);
    store.save(other, now);
    storage.setItem("unrelated", "keep");
    store.prune(["T002"]);
    assert.equal(store.load("T001"), null);
    assert.ok(store.load("T002"));
    assert.equal(storage.getItem("unrelated"), "keep");
    store.prune([]);
    assert.equal(store.load("T002"), null);

    const none = createSnapshotStore(null, "catalog");
    assert.equal(none.save(data(), now), false);
    assert.equal(none.load("T001"), null);
    none.clear("T001");
    none.prune([]);
    const full = {
      ...memoryStorage(),
      setItem() {
        throw new DOMException("quota", "QuotaExceededError");
      },
    };
    assert.equal(createSnapshotStore(full, "c").save(data(), now), false);
  });
});

describe("catalog changes invalidate snapshots", () => {
  const listed = (spreadsheetId: string, id = "T001") => [{ id, spreadsheetId }];
  it("removes a trip that was deleted or re-mapped to another spreadsheet", () => {
    const storage = memoryStorage();
    const scope = snapshotScope("c", "/");
    const store = createSnapshotStore(storage, scope);
    store.save(data(), now); // spreadsheet demo_sheet
    store.reconcile(listed("demo_sheet"));
    assert.ok(store.load("T001"), "unchanged row keeps its snapshot");
    store.reconcile(listed("another_sheet"));
    assert.equal(store.load("T001"), null, "same ID, different spreadsheet");
    store.save(data(), now);
    store.reconcile([]);
    assert.equal(store.load("T001"), null, "deleted from the catalog");
    const dump = JSON.stringify([...storage.map.values()]);
    assert.ok(!dump.includes("demo_sheet") && !dump.includes("another_sheet"));
  });
  it("treats unreadable stored entries as stale", () => {
    const storage = memoryStorage();
    const store = createSnapshotStore(storage, "s");
    store.save(data(), now);
    storage.map.set([...storage.map.keys()][0], "{broken");
    store.reconcile(listed("demo_sheet"));
    assert.equal(storage.map.size, 0);
  });
});

describe("reconnect and revocation", () => {
  const readFailure = (status: number, accessDenied: boolean) =>
    new PortalReadError(status, accessDenied);
  it("falls back to the snapshot only on network failure", () => {
    const store = createSnapshotStore(memoryStorage(), "catalog");
    store.save(data(), now);
    assert.deepEqual(
      classifyReadFailure(new TypeError("Failed to fetch"), store, "T001"),
      { network: true, accessDenied: false },
    );
    assert.ok(store.load("T001"), "kept for the offline fallback");
    // A server error is neither proof of revocation nor a reason to show stale data.
    assert.deepEqual(
      classifyReadFailure(readFailure(500, false), store, "T001"),
      { network: false, accessDenied: false },
    );
    assert.ok(store.load("T001"));
  });

  it("removes the snapshot when the trip is confirmed no longer public", () => {
    const store = createSnapshotStore(memoryStorage(), "catalog");
    store.save(data(), now);
    assert.deepEqual(
      classifyReadFailure(readFailure(403, true), store, "T001"),
      { network: false, accessDenied: true },
    );
    assert.equal(store.load("T001"), null);
  });

  it("removes the snapshot when Google says the spreadsheet no longer exists", () => {
    const store = createSnapshotStore(memoryStorage(), "catalog");
    store.save(data(), now);
    // catalog still lists the trip, but the file answers NOT_FOUND
    assert.deepEqual(
      classifyReadFailure(new PortalReadError(404, false, true), store, "T001"),
      { network: false, accessDenied: false },
    );
    assert.equal(store.load("T001"), null);
    store.save(data(), now);
    classifyReadFailure(new PortalReadError(404, false, false), store, "T001");
    assert.ok(store.load("T001"), "an unconfirmed 404 is not proof of removal");
  });

  it("replaces the snapshot with the newer read after reconnecting", () => {
    const store = createSnapshotStore(memoryStorage(), "catalog");
    store.save(data(), now);
    const updated = data();
    updated.tables["每日行程"][0]["標題"] = "更新後的標題";
    const later = new Date("2027-04-02T00:00:00Z");
    store.save(updated, later);
    const loaded = store.load("T001")!;
    assert.equal(loaded.tables["每日行程"][0]["標題"], "更新後的標題");
    assert.equal(loaded.savedAt, later.toISOString());
  });

  it("drops a trip removed from the catalog even if it was cached", () => {
    const store = createSnapshotStore(memoryStorage(), "catalog");
    store.save(data(), now);
    store.prune([]);
    assert.equal(store.load("T001"), null);
  });
});

describe("offline helpers", () => {
  it("treats only fetch TypeError as a network failure", () => {
    assert.equal(isNetworkFailure(new TypeError("Failed to fetch")), true);
    assert.equal(isNetworkFailure(new Error("403")), false);
  });
  it("formats the last update time and rejects invalid dates", () => {
    assert.match(formatSavedAt("2027-04-01T03:04:00Z"), /2027/);
    assert.equal(formatSavedAt("nope"), "");
  });
});
