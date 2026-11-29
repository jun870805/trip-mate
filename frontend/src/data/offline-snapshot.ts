import schema from "./schema.json" with { type: "json" };
import { tripSheets } from "./portal.ts";
import { PortalReadError } from "./portal-api.ts";
import type { Row, Trip, TripData, TripSheetName } from "./portal.ts";

/**
 * Public read-only offline snapshot (overview + daily itinerary only).
 * Free-text notes (the legacy 說明 remark column and Markdown 內文) are not
 * stored: their content boundary cannot be verified, so they need the network.
 * Everything stored goes through the explicit allowlists below; anything not
 * listed (accounting, members, tasks, phone/price/notes, spreadsheet id,
 * credentials) is dropped before it reaches storage and again when loading.
 */
export const SNAPSHOT_VERSION = 1;
const KEY_PREFIX = "trip-mate:offline:v1:";

export const SNAPSHOT_TRIP_FIELDS = [
  "id",
  "name",
  "destination",
  "start",
  "end",
  "status",
] as const;
export const SNAPSHOT_TABLE_FIELDS = {
  每日行程: [
    "行程ID",
    "日期",
    "開始時間",
    "結束時間",
    "時區",
    "標題",
    "類型",
    "地點",
    "地圖網址",
    "航班ID",
    "住宿ID",
    "排序",
    "類別",
  ],
  航班: [
    "航班ID",
    "航空公司",
    "航班編號",
    "出發機場",
    "抵達機場",
    "出發時間",
    "抵達時間",
    "出發航廈",
    "抵達航廈",
    "行李說明",
  ],
  飯店: [
    "住宿ID",
    "飯店名稱",
    "副標題",
    "入住日期",
    "入住時間",
    "退房日期",
    "退房時間",
    "地址",
    "地圖網址",
  ],
} as const satisfies Partial<Record<TripSheetName, readonly string[]>>;
type SnapshotTable = keyof typeof SNAPSHOT_TABLE_FIELDS;
const snapshotTables = Object.keys(SNAPSHOT_TABLE_FIELDS) as SnapshotTable[];

export interface TripSnapshot {
  version: typeof SNAPSHOT_VERSION;
  scope: string;
  /** One-way hash of the trip's spreadsheet, to notice a re-mapped catalog row. */
  source: string;
  savedAt: string;
  trip: Pick<Trip, (typeof SNAPSHOT_TRIP_FIELDS)[number]>;
  rate: number;
  timezone: string;
  currency: string;
  tables: Record<SnapshotTable, Row[]>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : "");

const MAP_PARAMS = [
  "api",
  "query",
  "query_place_id",
  "q",
  "ll",
  "center",
  "zoom",
  "destination",
  "origin",
  "place_id",
  "cid",
  "hl",
];
const CREDENTIAL_TEXT =
  /token|secret|passw|api[_-]?key|access|auth|session|credential/i;
/**
 * Rebuild a public map link instead of trusting the stored one: https Google
 * Maps hosts only, no userinfo or fragment, and only whitelisted query names.
 * Anything else is dropped (the map link then needs the network).
 */
export function safeMapUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    const google = ["www.google.com", "google.com", "maps.google.com"];
    const ok =
      url.hostname === "maps.app.goo.gl" ||
      (google.includes(url.hostname) &&
        (url.hostname === "maps.google.com" ||
          url.pathname.startsWith("/maps"))) ||
      (url.hostname === "goo.gl" && url.pathname.startsWith("/maps"));
    if (!ok || CREDENTIAL_TEXT.test(decodeURIComponent(url.pathname)))
      return "";
    const rebuilt = new URL(url.origin + url.pathname);
    for (const name of MAP_PARAMS) {
      const found = url.searchParams.get(name);
      if (found !== null && found.length <= 200)
        rebuilt.searchParams.set(name, found);
    }
    return rebuilt.href;
  } catch {
    return "";
  }
}

function pickRow(source: unknown, fields: readonly string[]): Row | null {
  if (!isRecord(source)) return null;
  const row = Object.fromEntries(
    fields.map((field) => [field, text(source[field])]),
  );
  if ("地圖網址" in row) row["地圖網址"] = safeMapUrl(row["地圖網址"]);
  return row;
}

/** One-way (non-cryptographic) namespace so the raw catalog Spreadsheet ID is
 * never written to storage; also separates deployments sharing an origin. */
export function snapshotScope(catalogId: string, base: string): string {
  return oneWayHash(`${base}\u0000${catalogId}`);
}
const sourceOf = (scope: string, spreadsheetId: string) =>
  oneWayHash(`${scope}\u0000source\u0000${spreadsheetId}`);
function oneWayHash(input: string): string {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (const char of input) {
    const code = char.codePointAt(0)!;
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (
    (h2 >>> 0).toString(16).padStart(8, "0") +
    (h1 >>> 0).toString(16).padStart(8, "0")
  );
}

function normalize(
  source: Record<string, unknown>,
): Omit<TripSnapshot, "version" | "scope" | "source" | "savedAt"> | null {
  const trip = source.trip;
  if (!isRecord(trip) || !text(trip.id)) return null;
  const rate = Number(source.rate);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const tables = isRecord(source.tables) ? source.tables : {};
  const projected = {} as Record<SnapshotTable, Row[]>;
  for (const name of snapshotTables) {
    const rows = Array.isArray(tables[name]) ? tables[name] : [];
    projected[name] = rows
      .map((row) => pickRow(row, SNAPSHOT_TABLE_FIELDS[name]))
      .filter((row): row is Row => row !== null);
  }
  return {
    trip: Object.fromEntries(
      SNAPSHOT_TRIP_FIELDS.map((field) => [field, text(trip[field])]),
    ) as TripSnapshot["trip"],
    rate,
    timezone: text(source.timezone),
    currency: text(source.currency),
    tables: projected,
  };
}

/** Build a snapshot from a successfully read public TripData, or null if the
 * itinerary could not be read completely (never cache a partial read). */
export function createSnapshot(
  data: TripData,
  scope: string,
  now: Date,
): TripSnapshot | null {
  if (data.sectionErrors?.itinerary) return null;
  const body = normalize({
    trip: data.trip,
    rate: data.rate,
    timezone: data.timezone,
    currency: data.currency,
    tables: data.tables,
  });
  return body
    ? {
        version: SNAPSHOT_VERSION,
        scope,
        source: sourceOf(scope, data.trip.spreadsheetId),
        savedAt: now.toISOString(),
        ...body,
      }
    : null;
}

/** Re-project untrusted stored JSON; returns null for anything unexpected. */
export function parseSnapshot(
  raw: unknown,
  scope: string,
  tripId: string,
): TripSnapshot | null {
  if (!isRecord(raw) || raw.version !== SNAPSHOT_VERSION) return null;
  if (raw.scope !== scope) return null;
  const savedAt = text(raw.savedAt);
  if (!savedAt || Number.isNaN(Date.parse(savedAt))) return null;
  const source = text(raw.source);
  const body = normalize(raw);
  if (!source || !body || body.trip.id !== tripId) return null;
  return { version: SNAPSHOT_VERSION, scope, source, savedAt, ...body };
}

/** Display-only TripData: sections that are not cached are empty, not guessed. */
export function snapshotToTripData(snapshot: TripSnapshot): TripData {
  const tables = Object.fromEntries(
    tripSheets.map((name) => [
      name,
      name in snapshot.tables
        ? snapshot.tables[name as SnapshotTable].map((row) => ({
            // Columns that are not cached render as empty, never undefined.
            ...Object.fromEntries(schema[name].map((field) => [field, ""])),
            ...row,
          }))
        : [],
    ]),
  ) as Record<TripSheetName, Row[]>;
  return {
    trip: {
      ...snapshot.trip,
      spreadsheetId: "",
      cover: "",
      order: 0,
    },
    currency: snapshot.currency,
    rate: snapshot.rate,
    timezone: snapshot.timezone,
    note: "",
    members: [],
    transactions: [],
    expenses: [],
    dues: [],
    tables,
    warnings: [],
  };
}

export interface SnapshotStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export function createSnapshotStore(
  storage: SnapshotStorage | null,
  scope: string,
) {
  const prefix = `${KEY_PREFIX}${scope}:`;
  const keyOf = (tripId: string) => prefix + tripId;
  const allKeys = () => {
    const keys: string[] = [];
    try {
      for (let i = 0; storage && i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) keys.push(key);
      }
    } catch {
      /* Storage may be unavailable (private mode). */
    }
    return keys;
  };
  return {
    save(data: TripData, now = new Date()): boolean {
      const snapshot = createSnapshot(data, scope, now);
      if (!storage || !snapshot) return false;
      try {
        storage.setItem(keyOf(snapshot.trip.id), JSON.stringify(snapshot));
        return true;
      } catch {
        return false;
      }
    },
    load(tripId: string): TripSnapshot | null {
      if (!storage) return null;
      try {
        const raw = storage.getItem(keyOf(tripId));
        return raw ? parseSnapshot(JSON.parse(raw), scope, tripId) : null;
      } catch {
        return null;
      }
    },
    clear(tripId: string) {
      try {
        storage?.removeItem(keyOf(tripId));
      } catch {
        /* Nothing more can be done. */
      }
    },
    /**
     * After a verified catalog read or save: drop snapshots of trips that are
     * no longer listed or whose catalog row now points to another spreadsheet.
     */
    reconcile(listed: { id: string; spreadsheetId: string }[]) {
      const byKey = new Map(listed.map((trip) => [keyOf(trip.id), trip]));
      for (const key of allKeys()) {
        const trip = byKey.get(key);
        let stale = !trip;
        if (trip && storage)
          try {
            const raw: unknown = JSON.parse(storage.getItem(key) || "null");
            stale =
              !isRecord(raw) ||
              raw.source !== sourceOf(scope, trip.spreadsheetId);
          } catch {
            stale = true;
          }
        if (stale)
          try {
            storage?.removeItem(key);
          } catch {
            /* Ignore. */
          }
      }
    },
    /** Drop snapshots of trips no longer listed (ids only). */
    prune(listedTripIds: string[]) {
      const listed = new Set(listedTripIds.map(keyOf));
      for (const key of allKeys())
        if (!listed.has(key))
          try {
            storage?.removeItem(key);
          } catch {
            /* Ignore. */
          }
    },
  };
}

/**
 * Classify a failed public read. Only a network failure may fall back to the
 * stored snapshot; a confirmed "no longer public" answer removes it, and any
 * other server answer is neither (no stale content is shown for it).
 */
export function classifyReadFailure(
  error: unknown,
  store: Pick<ReturnType<typeof createSnapshotStore>, "clear">,
  tripId: string,
): { network: boolean; accessDenied: boolean } {
  const accessDenied = error instanceof PortalReadError && error.accessDenied;
  const gone = accessDenied || (error instanceof PortalReadError && error.notFound);
  if (gone) store.clear(tripId);
  return { network: !gone && isNetworkFailure(error), accessDenied };
}

/** fetch() rejects with TypeError when the network is unavailable. */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof TypeError;
}

/** Local device time of the last successful public read. */
export function formatSavedAt(savedAt: string): string {
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
