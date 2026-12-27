/**
 * Drop Coolify-mounted build caches before `next build`.
 * Only `.next/cache` and `node_modules/.cache` — nothing else.
 * Stale resolved paths (magic-string, @tailwindcss/node) live in these mounts.
 */
import { rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const caches = [
  resolve(root, ".next", "cache"),
  resolve(root, "node_modules", ".cache"),
];

for (const dir of caches) {
  rmSync(dir, { recursive: true, force: true });
  console.log(`clear-build-cache: removed ${dir}`);
}
