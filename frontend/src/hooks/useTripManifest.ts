import { useEffect } from "react";
import { createCoverIcon } from "../data/cover-icon";
import { createTripManifest, manifestDataUrl } from "../data/pwa";

/**
 * Point the page's manifest, title and Apple home-screen metadata at the trip
 * being viewed so the browser's own "add to home screen" opens that trip's
 * overview with the trip name and cover as a square icon. No UI is added and
 * nothing is stored; the cover is cropped in memory, any failure keeps the
 * shared icon, and leaving the trip (or switching trips) restores the defaults.
 */
export function useTripManifest(
  trip: { id: string; name: string; cover?: string } | null,
) {
  const id = trip?.id;
  const name = trip?.name;
  const cover = trip?.cover;
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const title = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-title"]',
    );
    const touch = document.querySelector<HTMLLinkElement>(
      'link[rel="apple-touch-icon"]',
    );
    if (!link) return;
    const original = link.getAttribute("href") || "";
    const originalTitle = title?.content;
    const originalDocTitle = document.title;
    const originalTouch = touch?.getAttribute("href");
    let active = true;
    const apply = (icon: string | null) => {
      link.setAttribute(
        "href",
        manifestDataUrl(
          createTripManifest(
            window.location.origin,
            import.meta.env.BASE_URL,
            { id: id!, name: name! },
            icon,
          ),
        ),
      );
    };
    if (id && name !== undefined) {
      apply(null);
      const label = name.trim();
      if (label) {
        if (title) title.content = label;
        document.title = label;
      }
      createCoverIcon(cover).then((icon) => {
        if (!active || !icon) return;
        apply(icon);
        touch?.setAttribute("href", icon);
      });
    }
    return () => {
      active = false;
      link.setAttribute("href", original);
      if (title && originalTitle !== undefined) title.content = originalTitle;
      document.title = originalDocTitle;
      if (touch && originalTouch != null) touch.setAttribute("href", originalTouch);
    };
  }, [id, name, cover]);
}
