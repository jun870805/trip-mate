export const COVER_ICON_SIZE = 512;

/** Center-crop rectangle that makes a square from a width x height image. */
export function squareCrop(width: number, height: number) {
  const side = Math.min(width, height);
  return {
    sx: Math.floor((width - side) / 2),
    sy: Math.floor((height - side) / 2),
    side,
  };
}

type Loader = (url: string) => Promise<{
  image: CanvasImageSource;
  width: number;
  height: number;
}>;

function loadImage(url: string): ReturnType<Loader> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    // Without CORS approval the canvas would be tainted and unreadable; that
    // case fails below and the shared icon stays in place.
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.onload = () =>
      resolve({
        image,
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    image.onerror = () => reject(new Error("cover image failed to load"));
    image.src = url;
  });
}

/**
 * Crop a trip cover to a square PNG data URL for use as a home-screen icon.
 * Resolves to null for anything that is not an HTTP(S) URL or whenever loading,
 * decoding or exporting fails (unsupported format, no CORS access, ...), so the
 * caller keeps the shared icon. Nothing is stored.
 */
export async function createCoverIcon(
  url: string | undefined,
  load: Loader = loadImage,
  canvasFactory: () => HTMLCanvasElement = () =>
    document.createElement("canvas"),
): Promise<string | null> {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const { image, width, height } = await load(parsed.href);
    if (!(width > 0) || !(height > 0)) return null;
    const { sx, sy, side } = squareCrop(width, height);
    const canvas = canvasFactory();
    canvas.width = COVER_ICON_SIZE;
    canvas.height = COVER_ICON_SIZE;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, sx, sy, side, side, 0, 0, COVER_ICON_SIZE, COVER_ICON_SIZE);
    const data = canvas.toDataURL("image/png");
    return data.startsWith("data:image/png;base64,") ? data : null;
  } catch {
    return null;
  }
}
