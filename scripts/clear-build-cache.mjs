/**
 * Drop Coolify-mounted build caches before `next build`.
 * Only `.next/cache` and `node_modules/.cache` — nothing else.
 * Stale resolved paths (magic-string, @tailwindcss/node) live in these mounts.
 *
 * Coolify mounts these paths with BuildKit cache mounts, so the directories
 * themselves must stay. Removing a mount point fails with EBUSY.
 */
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const caches = [
  resolve(root, ".next", "cache"),
  resolve(root, "node_modules", ".cache"),
];

for (const dir of caches) {
  if (!existsSync(dir)) {
    console.log(`clear-build-cache: skip missing ${dir}`);
    continue;
  }
  if (!statSync(dir).isDirectory()) {
    console.log(`clear-build-cache: skip non-directory ${dir}`);
    continue;
  }
  for (const name of readdirSync(dir)) {
    rmSync(resolve(dir, name), { recursive: true, force: true });
  }
  console.log(`clear-build-cache: emptied ${dir}`);
}
