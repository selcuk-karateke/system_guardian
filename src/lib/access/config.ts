/** Cloudflare Access is opt-in so local Guardian and the current login stay up. */

export function isCloudflareAccessRequired(): boolean {
  const raw = process.env.CF_ACCESS_REQUIRED?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on";
}

export function getCloudflareAccessIssuer(): string | null {
  const team = process.env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/\/$/, "");
  if (!team) return null;
  if (team.startsWith("https://")) return team;
  return `https://${team}`;
}

export function getCloudflareAccessAudience(): string | null {
  const aud = process.env.CF_ACCESS_AUD?.trim();
  return aud || null;
}

export function isCloudflareAccessConfigured(): boolean {
  return Boolean(getCloudflareAccessIssuer() && getCloudflareAccessAudience());
}
