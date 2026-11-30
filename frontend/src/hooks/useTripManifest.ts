import { useEffect } from "react";
import { applyTripBranding } from "../data/trip-branding";

/**
 * Point the page's manifest, title and Apple home-screen metadata at the trip
 * being viewed so the browser's own "add to home screen" opens that trip's
 * overview with the trip name and cover as a square icon. No UI is added and
 * nothing is stored; leaving or switching trips restores the defaults.
 */
export function useTripManifest(
  trip: { id: string; name: string; cover?: string } | null,
) {
  const id = trip?.id;
  const name = trip?.name;
  const cover = trip?.cover;
  useEffect(() => {
    if (!id || name === undefined) return;
    return applyTripBranding(
      document,
      window.location.origin,
      import.meta.env.BASE_URL,
      { id, name, cover },
    );
  }, [id, name, cover]);
}
