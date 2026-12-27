export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV === "production" && !process.env.AUTH_SECRET?.trim()) {
    throw new Error("AUTH_SECRET is required in production");
  }
  try {
    const { ensureRuntimeConfig } = await import("@/lib/runtime-config");
    await ensureRuntimeConfig();
  } catch {
    /* DB may be down at boot — hydrate on first check/request */
  }
}
