import { TripAIEntry } from "./features/trip-ai/TripAIEntry";
import { CloseButton } from "./components/CloseButton";
import { TripHeaderActions } from "./components/TripHeaderActions";
import { displayDate } from "./data/display-date";
import { TripMetadata } from "./components/TripMetadata";
import { TripEditing } from "./components/TripEditor";
import { useRoute, appHref } from "./hooks/useRoute";
import { readTripSections } from "./data/trip-sections";
import { useEffect, useState } from "react";
import demoBook from "./data/demo.json";
import { createPortalRepository, PortalReadError } from "./data/portal-api";
import { TripReadFailure } from "./components/TripReadFailure";
import { parseCatalog, parseCatalogView, parseTrip } from "./data/portal";
import type { Trip, TripData, Workbook } from "./data/portal";
import { Icon, Empty, Badge, ErrorBox, GuideTools } from "./components/ui";
import { Overview, Itinerary, Fund, Expenses, Tasks } from "./pages/TripViews";
import { useGuideAuth, guideConfig } from "./hooks/useGuideAuth";
import { isSuperUser } from "./data/guide-auth";
import { CatalogEditor } from "./components/CatalogEditor";
import type { EditorTarget } from "./components/CatalogEditor";
import type { SheetRows } from "./data/sheets";
import type { GuideSession } from "./data/guide-auth";
import { OfflineTrip } from "./components/OfflineTrip";
import { useTripManifest } from "./hooks/useTripManifest";
import {
  classifyReadFailure,
  createSnapshotStore,
  isNetworkFailure,
  snapshotScope,
} from "./data/offline-snapshot";
import type { TripSnapshot } from "./data/offline-snapshot";

const apiKey = import.meta.env.VITE_GOOGLE_SHEETS_API_KEY?.trim();
const catalogId = (
  import.meta.env.VITE_GOOGLE_SHEETS_CATALOG_ID ||
  import.meta.env.VITE_GOOGLE_SHEETS_SPREADSHEET_ID
)?.trim();
const configured = Boolean(apiKey && catalogId);
const repository = createPortalRepository(apiKey || "");
function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
// Public overview/itinerary snapshots only (see data/offline-snapshot.ts).
const snapshots = createSnapshotStore(
  browserStorage(),
  snapshotScope(catalogId || "", import.meta.env.BASE_URL),
);
const sampleTrips = parseCatalog(demoBook["旅程清單"]);
const tabs = [
  ["overview", "總覽"],
  ["itinerary", "行程"],
  ["fund", "公積金"],
  ["expenses", "支出"],
  ["tasks", "進度"],
] as const;

export default function App() {
  const route = useRoute();
  const guide = useGuideAuth();
  const [catalogRows, setCatalogRows] = useState<SheetRows | null>(null);
  const [editorTarget, setEditorTarget] = useState<EditorTarget | null>(null);
  const [writing, setWriting] = useState(false);
  const [notice, setNotice] = useState("");
  const [trips, setTrips] = useState<Trip[]>([]);
  const [catalogErrors, setCatalogErrors] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [tripFilter, setTripFilter] = useState("all");
  const [loading, setLoading] = useState(configured);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [revision, setRevision] = useState(0);
  // Connection lost while a page is open: leave editable/in-memory views for the
  // read-only snapshot. On reconnect the catalog is re-verified first, then the
  // trip is re-read as a visitor; only after that is live content shown again.
  const [lost, setLost] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false,
  );
  const [verifying, setVerifying] = useState(false);
  const reverify = () => {
    setLost(false);
    setVerifying(true);
    setRevision((n) => n + 1);
  };
  useEffect(() => {
    const down = () => setLost(true);
    window.addEventListener("offline", down);
    window.addEventListener("online", reverify);
    return () => {
      window.removeEventListener("offline", down);
      window.removeEventListener("online", reverify);
    };
  }, []);
  useEffect(() => {
    if (!configured) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    repository
      .read(catalogId!, ["旅程清單"], controller.signal)
      .then((book) => {
        if (!controller.signal.aborted) {
          const rows = book["旅程清單"];
          const parsed = parseCatalogView(rows);
          setTrips(parsed.trips);
          setCatalogErrors(parsed.errors);
          setCatalogRows(rows);
          setOffline(false);
          // Verified read: snapshots of trips that are no longer listed are removed.
          snapshots.reconcile(parsed.trips);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setTrips([]);
          setCatalogRows(null);
          setOffline(isNetworkFailure(cause));
          if (
            cause instanceof PortalReadError &&
            (cause.accessDenied || cause.notFound)
          )
            snapshots.prune([]);
          setError(cause instanceof Error ? cause.message : "請稍後重試。");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setVerifying(false);
        }
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    document.title = "蕃薯旅遊團";
  }, []);
  const isDemo = route.source === "demo";
  const selected = (isDemo ? sampleTrips : trips).find(
    (t) => t.id === route.id,
  );
  const href = (trip: Trip) =>
    appHref(
      `/${isDemo ? "demo" : "trip"}/${encodeURIComponent(trip.id)}/overview`,
    );
  const inTrip = route.notFound || route.source === "trip" || isDemo;
  // Only when the catalog could not be reached at all; never after a verified answer.
  const showOffline =
    !isDemo &&
    route.source === "trip" &&
    (lost || (offline && !selected && !loading));
  const offlineSnapshot: TripSnapshot | null = showOffline
    ? snapshots.load(route.id)
    : null;
  useTripManifest(
    isDemo
      ? null
      : selected
        ? { id: selected.id, name: selected.name, cover: selected.cover }
        : offlineSnapshot
          ? { id: offlineSnapshot.trip.id, name: offlineSnapshot.trip.name }
          : null,
  );
  return (
    <>
      <header className="site-header no-print">
        <a className="brand" href={appHref()}>
          <img
            src={`${import.meta.env.BASE_URL}icon.png`}
            alt=""
            width="40"
            height="40"
          />
          <span>蕃薯旅遊團</span>
        </a>
        <div className="header-actions">
          <a className="header-link" href={appHref()}>
            所有旅程
          </a>
          {guide.session && (
            <span className="guide-email">{guide.session.email}</span>
          )}
          <button
            className="button secondary login-button"
            disabled={guide.busy || writing}
            onClick={guide.session ? guide.logout : guide.login}
          >
            {guide.busy ? "登入中…" : guide.session ? "登出" : "導遊登入"}
          </button>
        </div>
      </header>
      <main className="main-wrap">
        {guide.error && !editorTarget && (
          <div className="auth-message no-print" role="alert">
            <p>{guide.error}</p>
            <CloseButton onClick={guide.clearError} />
          </div>
        )}
        {notice && (
          <p className="save-notice no-print" role="status">
            {notice}
          </p>
        )}
        {isDemo && guide.session && (
          <div className="demo-banner no-print">
            <span>範例模式：所有行程與帳務皆為示範資料。</span>
            <a href={appHref()}>回到我的旅程</a>
          </div>
        )}
        {isDemo && !guide.session ? (
          <Empty>請先以導遊帳號登入後查看範例。</Empty>
        ) : showOffline ? (
          <OfflineTrip
            snapshot={offlineSnapshot}
            tabs={tabs}
            tab={route.tab || "overview"}
            routeRoot={appHref(`/trip/${encodeURIComponent(route.id)}`)}
            onRetry={reverify}
          />
        ) : !isDemo && route.source === "trip" && verifying ? (
          <Empty>正在確認連線與旅程公開狀態…</Empty>
        ) : inTrip && selected ? (
          <TripLoader
            key={`${route.source}:${selected.id}`}
            trip={selected}
            isDemo={isDemo}
            guideSession={guide.session}
            loginBusy={guide.busy}
            onLogin={guide.login}
            onExpired={guide.invalidate}
            onBusy={setWriting}
            onReconnect={reverify}
            tab={route.tab || "overview"}
          />
        ) : inTrip ? (
          loading && !isDemo ? (
            <Empty>正在讀取旅程…</Empty>
          ) : (
            <>
              <ErrorBox
                message={
                  error
                    ? guide.session
                      ? error
                      : "目前無法載入旅程，請稍後再試。"
                    : "找不到這趟旅程，請返回入口重新選擇。"
                }
                retry={() => setRevision((n) => n + 1)}
              />
              <a className="text-link" href={appHref()}>
                返回所有旅程
              </a>
            </>
          )
        ) : (
          <>
            <section aria-labelledby="trips-title">
              <div
                className={`section-heading catalog-toolbar${guide.session && catalogRows ? " catalog-toolbar--with-add" : ""}`}
              >
                <div className="catalog-title">
                  <h1 id="trips-title" className="page-title">
                    選擇旅程
                  </h1>
                </div>
                <div className="catalog-actions">
                  {guide.session && catalogRows && (
                    <button
                      className="button"
                      onClick={() => {
                        setNotice("");
                        setEditorTarget({ trip: null });
                      }}
                    >
                      新增旅程
                    </button>
                  )}
                  <button
                    className="icon-button catalog-refresh"
                    aria-label="重新讀取旅程"
                    disabled={loading || !configured || writing}
                    onClick={() => setRevision((n) => n + 1)}
                  >
                    <Icon name="refresh" />
                  </button>
                </div>
              </div>
              <div className="catalog-filters no-print">
                <label>
                  <span className="sr-only">搜尋旅程</span>
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="名稱或目的地"
                  />
                </label>
                <label>
                  <span className="sr-only">旅程狀態</span>
                  <select
                    value={tripFilter}
                    onChange={(event) => setTripFilter(event.target.value)}
                  >
                    <option value="all">全部旅程</option>
                    <option value="active">進行中的旅程</option>
                    <option value="ended">已結束</option>
                  </select>
                </label>
              </div>
              {guide.session && catalogErrors.length > 0 && (
                <div className="warning-box" role="status">
                  {catalogErrors.map((message, index) => (
                    <p key={index}>{message}</p>
                  ))}
                  <a
                    className="text-link"
                    href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(catalogId || "")}/edit`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    修正旅程目錄
                  </a>
                </div>
              )}
              {loading ? (
                <Empty>正在讀取旅程清單…</Empty>
              ) : error ? (
                <ErrorBox
                  message={
                    offline
                      ? "目前離線，旅程列表需要連網才能載入。已讀過的旅程可從主畫面或書籤直接開啟。"
                      : guide.session
                      ? `${error} 入口需要「旅程清單」分頁，可從下方下載範本。`
                      : "目前無法載入旅程，請稍後再試。"
                  }
                  retry={() => setRevision((n) => n + 1)}
                />
              ) : trips.length ? (
                <div className="trip-grid">
                  {!trips.some(
                    (trip) =>
                      (!query ||
                        `${trip.name} ${trip.destination}`
                          .toLowerCase()
                          .includes(query.toLowerCase())) &&
                      (tripFilter === "all" ||
                        (tripFilter === "ended"
                          ? trip.status === "已結束"
                          : trip.status !== "已結束")),
                  ) && <Empty>沒有符合條件的旅程。</Empty>}
                  {trips
                    .filter(
                      (trip) =>
                        (!query ||
                          `${trip.name} ${trip.destination}`
                            .toLowerCase()
                            .includes(query.toLowerCase())) &&
                        (tripFilter === "all" ||
                          (tripFilter === "ended"
                            ? trip.status === "已結束"
                            : trip.status !== "已結束")),
                    )
                    .map((trip) => (
                      <article className="trip-card" key={trip.id}>
                        <a className="trip-card-link" href={href(trip)}>
                          {trip.cover && (
                            <img
                              className="trip-cover"
                              src={trip.cover}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          )}
                          <div className="trip-card-body">
                            <div className="spread">
                              <span className="destination">
                                <Icon name="pin" size={16} />
                                {trip.destination}
                              </span>
                              <Badge>{trip.status}</Badge>
                            </div>
                            <h3>{trip.name}</h3>
                            <p className="muted">
                              {displayDate(trip.start)} -{" "}
                              {displayDate(trip.end)}
                            </p>
                            <span className="card-action">
                              查看旅程
                              <Icon name="arrow" size={18} />
                            </span>
                          </div>
                        </a>
                        {guide.session && catalogRows && (
                          <div className="card-edit-actions">
                            <button
                              className="quiet-button"
                              onClick={() => {
                                setNotice("");
                                setEditorTarget({ trip });
                              }}
                            >
                              編輯
                            </button>
                            <button
                              className="quiet-button delete-button"
                              onClick={() => {
                                setNotice("");
                                setEditorTarget({ trip, remove: true });
                              }}
                            >
                              刪除
                            </button>
                          </div>
                        )}
                      </article>
                    ))}
                </div>
              ) : (
                <div className="welcome-empty">
                  <Icon name="itinerary" size={32} />
                  <h3>{configured ? "還沒有旅程" : "尚未設定旅程目錄"}</h3>
                  <p>
                    {guide.session
                      ? configured
                        ? "在旅程目錄新增一列資料，或按「新增旅程」建立入口。"
                        : "完成 Google Sheets 設定後即可讀取旅程。"
                      : "目前沒有可查看的旅程。"}
                  </p>
                </div>
              )}
            </section>
            <GuideTools
              session={guide.session}
              sampleHref={appHref(`/demo/${sampleTrips[0].id}/overview`)}
            />
          </>
        )}
      </main>
      {editorTarget && catalogRows && (
        <CatalogEditor
          target={editorTarget}
          catalogId={catalogId || ""}
          before={catalogRows}
          session={guide.session}
          loginBusy={guide.busy}
          authError={guide.error}
          onLogin={guide.login}
          onExpired={guide.invalidate}
          onClose={() => setEditorTarget(null)}
          onBusy={setWriting}
          onSaved={(rows) => {
            const parsed = parseCatalogView(rows);
            // A catalog edit (remove / re-map) invalidates local snapshots at once.
            snapshots.reconcile(parsed.trips);
            setTrips(parsed.trips);
            setCatalogErrors(parsed.errors);
            setCatalogRows(rows);
            setNotice(
              editorTarget.remove ? "旅程已從清單移除。" : "旅程已儲存。",
            );
            setEditorTarget(null);
          }}
        />
      )}
    </>
  );
}

function TripLoader({
  trip,
  isDemo,
  tab,
  guideSession,
  loginBusy,
  onLogin,
  onExpired,
  onBusy,
  onReconnect,
}: {
  trip: Trip;
  isDemo: boolean;
  tab: string;
  guideSession: GuideSession | null;
  loginBusy: boolean;
  onLogin: () => void;
  onExpired: () => void;
  onBusy: (busy: boolean) => void;
  onReconnect: () => void;
}) {
  const [aiExpanded, setAiExpanded] = useState(false);
  const [data, setData] = useState<TripData | null>(null);
  const [error, setError] = useState<{
    message: string;
    accessDenied: boolean;
    network: boolean;
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setRefreshing(true);
    setError(null);
    const read = isDemo
      ? Promise.resolve(demoBook as Workbook)
      : readTripSections(trip, repository, controller.signal);
    read
      .then((book) => {
        if (!controller.signal.aborted) {
          const parsed = isDemo
            ? parseTrip(trip, book as Workbook)
            : (book as TripData);
          setData(parsed);
          setHasLoaded(true);
          if (!isDemo) snapshots.save(parsed);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          // Confirmed no longer public clears the snapshot; only a network
          // failure may fall back to it.
          const failure = isDemo
            ? { network: false, accessDenied: false }
            : classifyReadFailure(cause, snapshots, trip.id);
          setError({
            message: cause instanceof Error ? cause.message : "資料讀取失敗。",
            accessDenied:
              cause instanceof PortalReadError && cause.accessDenied,
            network: failure.network,
          });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [trip, isDemo, revision]);
  const aiControls = (
    <TripAIEntry
      trip={trip} source={isDemo ? "demo" : "trip"} data={data}
      available={tab === "itinerary" && hasLoaded && !error && !data?.sectionErrors?.itinerary}
      loading={refreshing || !data} config={guideConfig} session={guideSession}
      onSaved={() => setRevision(value => value + 1)} onExpired={onExpired} onBusy={onBusy} onExpanded={setAiExpanded}
    />
  );
  const editControls = !isDemo ? (
    <TripEditing
      key="guide-trip-editing"
      trip={trip}
      tab={tab}
      session={guideSession}
      loginBusy={loginBusy}
      onLogin={onLogin}
      onExpired={onExpired}
      onBusy={onBusy}
      onSaved={() => setRevision((value) => value + 1)}
    />
  ) : null;
  const cached = error?.network ? snapshots.load(trip.id) : null;
  if (error && cached)
    return (
      <OfflineTrip
        snapshot={cached}
        tabs={tabs}
        tab={tab}
        routeRoot={appHref(`/trip/${encodeURIComponent(trip.id)}`)}
        // Re-verify the catalog first; a trip removed there must not come back.
        onRetry={onReconnect}
      />
    );
  if (error)
    return (
      <>
        {editControls}
        {aiControls}
        <TripReadFailure
          trip={trip}
          message={error.message}
          accessDenied={error.accessDenied}
          session={guideSession}
          retry={() => setRevision((n) => n + 1)}
        />
      </>
    );
  if (!data)
    return (
      <>
        {editControls}
        {aiControls}
        <Empty>
          {refreshing && hasLoaded
            ? "正在更新旅程資料…"
            : "正在讀取這趟旅程的行程與帳務…"}
        </Empty>
      </>
    );
  const routeRoot = appHref(
    `/${isDemo ? "demo" : "trip"}/${encodeURIComponent(trip.id)}`,
  );
  const section =
    tab === "fund" || tab === "expenses"
      ? "accounting"
      : tab === "itinerary"
        ? "itinerary"
        : tab === "tasks"
          ? "tasks"
          : null;
  const sectionError = section && data.sectionErrors?.[section];
  const errorLocation = sectionError && /^(.+?) 第 (\d+) 列/.exec(sectionError);
  const repairRange = errorLocation
    ? `#range=${encodeURIComponent(`'${errorLocation[1].replaceAll("'", "''")}'!A${errorLocation[2]}:Z${errorLocation[2]}`)}`
    : "";
  return (
    <>
      {editControls}
      {aiControls}
      <section className="trip-heading no-print">
        <TripHeaderActions
          busy={refreshing}
          onRefresh={() => setRevision((n) => n + 1)}
        />
        <div className="spread">
          <h1>{trip.name}</h1>
          <Badge>{trip.status}</Badge>
        </div>
        <TripMetadata data={data} />
      </section>
      <nav className="trip-nav no-print" aria-label="旅程功能">
        {tabs.map(([key, label]) => (
          <a
            href={`${routeRoot}/${key}`}
            key={key}
            aria-current={tab === key ? "page" : undefined}
          >
            <Icon name={key} />
            <span>{label}</span>
          </a>
        ))}
      </nav>
      <div className="trip-content">
        {data.warnings.length > 0 && (
          <div className="warning-box no-print" role="status">
            {data.warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </div>
        )}
        {sectionError && (
          <div className="error-box" role="alert">
            <strong>此功能暫時無法顯示</strong>
            <p>{guideSession ? sectionError : "請稍後再試，或聯絡導遊。"}</p>
            {guideSession && (
              <a
                className="text-link"
                target="_blank"
                rel="noreferrer"
                href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(trip.spreadsheetId)}/edit${repairRange}`}
              >
                開啟資料檢查
              </a>
            )}
          </div>
        )}
        {tab === "overview" && <Overview data={data} routeRoot={routeRoot} />}
        <div
          className={
            data.sectionErrors?.itinerary
              ? "screen-hidden no-print"
              : tab === "itinerary"
                ? ""
                : "print-only"
          }
        >
          {!data.sectionErrors?.itinerary && <Itinerary data={data} inlineDetails={aiExpanded} />}
        </div>
        {tab === "fund" && !sectionError && <Fund data={data} />}
        {tab === "expenses" && !sectionError && (
          <Expenses
            data={data}
            showIds={isSuperUser(guideSession, guideConfig)}
          />
        )}
        {tab === "tasks" && !sectionError && <Tasks data={data} />}
      </div>
    </>
  );
}
