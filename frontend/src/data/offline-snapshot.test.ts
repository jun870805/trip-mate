import { describe, it } from "node:test";
import assert from "node:assert/strict";
import demo from "./demo.json" with { type: "json" };
import { parseCatalog, parseTrip } from "./portal.ts";
import type { Workbook } from "./portal.ts";
import {
  classifyReadFailure,
  createSnapshot,
  createSnapshotStore,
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
    const snapshot = createSnapshot(source, "catalog", now)!;
    const json = JSON.stringify(snapshot);
    for (const secret of [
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
