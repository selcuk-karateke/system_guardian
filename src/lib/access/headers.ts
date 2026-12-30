export const CF_ACCESS_EMAIL_HEADER = "cf-access-authenticated-user-email";
export const CF_ACCESS_JWT_HEADER = "cf-access-jwt-assertion";

export type AccessHeaderPair = {
  email: string;
  assertion: string;
};

export function readAccessHeaders(
  headers: Headers | { get(name: string): string | null },
): AccessHeaderPair | null {
  const email = headers.get(CF_ACCESS_EMAIL_HEADER)?.trim() ?? "";
  const assertion = headers.get(CF_ACCESS_JWT_HEADER)?.trim() ?? "";
  if (!email || !assertion) return null;
  return { email, assertion };
}
