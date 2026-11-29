import { tripSheets } from "./portal.ts";
import { PortalReadError } from "./portal-api.ts";
import type { Row, Trip, TripData, TripSheetName } from "./portal.ts";

/**
 * Public read-only offline snapshot (overview + daily itinerary only).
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
export const SNAPSHOT_SETTING_FIELDS = [
  "timezone",
  "currency",
  "note",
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
    "說明",
    "航班ID",
    "住宿ID",
    "排序",
    "內文",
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
  catalogId: string;
  savedAt: string;
  trip: Pick<Trip, (typeof SNAPSHOT_TRIP_FIELDS)[number]>;
  rate: number;
  timezone: string;
  currency: string;
  note: string;
  tables: Record<SnapshotTable, Row[]>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : "");

function pickRow(source: unknown, fields: readonly string[]): Row | null {
  if (!isRecord(source)) return null;
  return Object.fromEntries(fields.map((field) => [field, text(source[field])]));
}

function normalize(
  source: Record<string, unknown>,
): Omit<TripSnapshot, "version" | "catalogId" | "savedAt"> | null {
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
    note: text(source.note),
    tables: projected,
  };
}

/** Build a snapshot from a successfully read public TripData, or null if the
 * itinerary could not be read completely (never cache a partial read). */
export function createSnapshot(
  data: TripData,
  catalogId: string,
  now: Date,
): TripSnapshot | null {
  if (data.sectionErrors?.itinerary) return null;
  const body = normalize({
    trip: data.trip,
    rate: data.rate,
    timezone: data.timezone,
    currency: data.currency,
    note: data.note,
    tables: data.tables,
  });
  return body
    ? {
        version: SNAPSHOT_VERSION,
        catalogId,
        savedAt: now.toISOString(),
        ...body,
      }
    : null;
}

/** Re-project untrusted stored JSON; returns null for anything unexpected. */
export function parseSnapshot(
  raw: unknown,
  catalogId: string,
  tripId: string,
): TripSnapshot | null {
  if (!isRecord(raw) || raw.version !== SNAPSHOT_VERSION) return null;
  if (raw.catalogId !== catalogId) return null;
  const savedAt = text(raw.savedAt);
  if (!savedAt || Number.isNaN(Date.parse(savedAt))) return null;
  const body = normalize(raw);
  if (!body || body.trip.id !== tripId) return null;
  return { version: SNAPSHOT_VERSION, catalogId, savedAt, ...body };
}

/** Display-only TripData: sections that are not cached are empty, not guessed. */
export function snapshotToTripData(snapshot: TripSnapshot): TripData {
  const tables = Object.fromEntries(
    tripSheets.map((name) => [
      name,
      name in snapshot.tables
        ? snapshot.tables[name as SnapshotTable].map((row) => ({ ...row }))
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
    note: snapshot.note,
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
  catalogId: string,
) {
  const keyOf = (tripId: string) => KEY_PREFIX + tripId;
  const allKeys = () => {
    const keys: string[] = [];
    try {
      for (let i = 0; storage && i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(KEY_PREFIX)) keys.push(key);
      }
    } catch {
      /* Storage may be unavailable (private mode). */
    }
    return keys;
  };
  return {
    save(data: TripData, now = new Date()): boolean {
      const snapshot = createSnapshot(data, catalogId, now);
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
        return raw ? parseSnapshot(JSON.parse(raw), catalogId, tripId) : null;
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
    /** After a verified catalog read: drop snapshots of trips no longer listed. */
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
  if (accessDenied) store.clear(tripId);
  return { network: !accessDenied && isNetworkFailure(error), accessDenied };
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
