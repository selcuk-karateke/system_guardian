/** Deterministic pseudo-random in [0, 1) so animations look organic but stay stable across renders. */
export function pseudo(n: number): number {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
