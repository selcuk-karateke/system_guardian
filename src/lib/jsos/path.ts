export function jsosPathFromSegments(segments: string[] | undefined): string {
  return (segments ?? []).filter(Boolean).join("/");
}
