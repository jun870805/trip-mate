import { useEffect } from "react";
import { createTripManifest, manifestDataUrl } from "../data/pwa";

/**
 * Point the page's manifest at the trip being viewed so the browser's own
 * "add to home screen" opens that trip's overview. No UI is added and nothing
 * is stored; leaving the trip restores the default manifest.
 */
export function useTripManifest(trip: { id: string; name: string } | null) {
  const id = trip?.id;
  const name = trip?.name;
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const title = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-title"]',
    );
    if (!link) return;
    const original = link.getAttribute("href") || "";
    const originalTitle = title?.content;
    if (id && name !== undefined) {
      link.setAttribute(
        "href",
        manifestDataUrl(
          createTripManifest(window.location.origin, import.meta.env.BASE_URL, {
            id,
            name,
          }),
        ),
      );
      if (title && name.trim()) title.content = name.trim();
    }
    return () => {
      link.setAttribute("href", original);
      if (title && originalTitle !== undefined) title.content = originalTitle;
    };
  }, [id, name]);
}
