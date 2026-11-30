import { createCoverIcon } from "./cover-icon.ts";
import { createTripManifest, manifestDataUrl } from "./pwa.ts";

type Loader = typeof createCoverIcon;

/**
 * Brand the page for one trip: manifest, <title>, Apple title and (once the
 * cover is cropped) an extra square apple-touch-icon. The shared apple-touch-icon
 * link is never removed, so the installer can still fall back to it. Returns a
 * cleanup that restores everything and ignores a late crop result.
 */
export function applyTripBranding(
  doc: Document,
  origin: string,
  base: string,
  trip: { id: string; name: string; cover?: string },
  makeIcon: Loader = createCoverIcon,
): (() => void) | undefined {
  const link = doc.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!link) return undefined;
  const title = doc.querySelector<HTMLMetaElement>(
    'meta[name="apple-mobile-web-app-title"]',
  );
  const original = link.getAttribute("href") || "";
  const originalTitle = title?.content;
  const originalDocTitle = doc.title;
  let coverLink: HTMLLinkElement | null = null;
  let active = true;
  const setManifest = (icon: string | null) =>
    link.setAttribute(
      "href",
      manifestDataUrl(
        createTripManifest(origin, base, { id: trip.id, name: trip.name }, icon),
      ),
    );
  setManifest(null);
  const label = trip.name.trim();
  if (label) {
    if (title) title.content = label;
    doc.title = label;
  }
  void makeIcon(trip.cover).then((icon) => {
    if (!active || !icon) return;
    setManifest(icon);
    coverLink = doc.createElement("link");
    coverLink.rel = "apple-touch-icon";
    coverLink.setAttribute("sizes", "512x512");
    coverLink.setAttribute("href", icon);
    doc.head.appendChild(coverLink);
  });
  return () => {
    active = false;
    link.setAttribute("href", original);
    if (title && originalTitle !== undefined) title.content = originalTitle;
    doc.title = originalDocTitle;
    coverLink?.remove();
  };
}
