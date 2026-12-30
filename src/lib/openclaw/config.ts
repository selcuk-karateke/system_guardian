export function getOpenClawGatewayUrl(): string | null {
  const raw = process.env.OPENCLAW_GATEWAY_URL?.trim().replace(/\/$/, "");
  return raw || null;
}

export function getOpenClawGatewayOrigin(): string | null {
  const explicit = process.env.OPENCLAW_GATEWAY_ORIGIN?.trim().replace(/\/$/, "");
  if (explicit) return explicit;
  const app = process.env.APP_URL?.trim().replace(/\/$/, "");
  return app || null;
}

export function gatewayHttpToWs(url: string): string {
  if (url.startsWith("https://")) return `wss://${url.slice("https://".length)}`;
  if (url.startsWith("http://")) return `ws://${url.slice("http://".length)}`;
  return url;
}
