// Build once more under a GitHub Pages project sub-path and run the same checks,
// so manifest scope, service worker precache and 404 recovery are verified for
// both "/" (the default build) and "/<repository>/".
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = await mkdtemp(path.join(tmpdir(), "trip-mate-subpath-"));
try {
  const { build } = await import("vite");
  process.env.VITE_BASE_PATH = "/trip-mate/";
  await build({
    root: path.join(root, "frontend"),
    logLevel: "silent",
    build: { outDir: output, emptyOutDir: true },
  });
  execFileSync(
    process.execPath,
    [path.join(root, "scripts/check_pages_build.mjs"), output],
    { stdio: "inherit" },
  );
} finally {
  await rm(output, { recursive: true, force: true });
}
