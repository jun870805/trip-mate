import { useEffect, useMemo } from "react";
import { Badge, Empty, Icon } from "./ui";
import { TripMetadata } from "./TripMetadata";
import { Itinerary } from "../pages/TripViews";
import { formatSavedAt, snapshotToTripData } from "../data/offline-snapshot";
import type { TripSnapshot } from "../data/offline-snapshot";

const PLACEHOLDER_NOTE =
  "請填入旅程 ID、當地幣別與匯率（1 台幣 = 多少當地幣）。";

/**
 * Read-only view of the last successfully read public overview and itinerary.
 * It cannot tell whether sharing was revoked while the network was down, so it
 * says so instead of presenting the content as current.
 */
export function OfflineTrip({
  snapshot,
  tabs,
  tab,
  routeRoot,
  onRetry,
}: {
  snapshot: TripSnapshot | null;
  tabs: readonly (readonly [string, string])[];
  tab: string;
  routeRoot: string;
  onRetry: () => void;
}) {
  useEffect(() => {
    window.addEventListener("online", onRetry);
    return () => window.removeEventListener("online", onRetry);
  }, [onRetry]);
  const data = useMemo(
    () => (snapshot ? snapshotToTripData(snapshot) : null),
    [snapshot],
  );
  if (!snapshot || !data)
    return (
      <div className="warning-box" role="status">
        <p>目前離線，這趟旅程尚未成功載入過，請先連網後再開啟。</p>
        <button className="button secondary" onClick={onRetry}>
          重新連線
        </button>
      </div>
    );
  const note = data.note.trim() === PLACEHOLDER_NOTE ? "" : data.note.trim();
  return (
    <>
      <div className="warning-box no-print" role="status">
        <p>
          <strong>離線中</strong>
          ，顯示的是上次成功更新的內容（{formatSavedAt(snapshot.savedAt)}）。
        </p>
        <p>
          離線期間無法確認這趟旅程是否已停止公開，內容可能不是最新。僅提供總覽與行程唯讀，不能編輯。
        </p>
        <button className="button secondary" onClick={onRetry}>
          重新連線
        </button>
      </div>
      <section className="trip-heading no-print">
        <div className="spread">
          <h1>{snapshot.trip.name}</h1>
          <Badge>{snapshot.trip.status}</Badge>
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
        {tab === "overview" && (
          <section className="no-print">
            <div className="section-heading">
              <h2>旅程總覽</h2>
            </div>
            {note && <p className="trip-note">{note}</p>}
            <a className="feature-link panel" href={`${routeRoot}/itinerary`}>
              <span className="feature-icon">
                <Icon name="itinerary" size={24} />
              </span>
              <div>
                <h3>行程</h3>
              </div>
              <Icon name="arrow" size={18} />
            </a>
          </section>
        )}
        {tab === "itinerary" && <Itinerary data={data} />}
        {tab !== "overview" && tab !== "itinerary" && (
          <Empty>此功能需要連網才能查看，離線時僅提供總覽與行程。</Empty>
        )}
      </div>
    </>
  );
}
