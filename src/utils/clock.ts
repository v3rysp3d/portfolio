/** Injectable time source, so expiry and throttling logic is testable. */
export type Clock = () => number;

export const systemClock: Clock = () => Date.now();

export function hoursFrom(nowMs: number, hours: number): string {
  return new Date(nowMs + hours * 3_600_000).toISOString();
}

/** True when an ISO-8601 timestamp lies before `nowMs`. Unparseable = not past. */
export function isPast(iso: string, nowMs: number): boolean {
  const t = Date.parse(iso);
  return Number.isFinite(t) && t < nowMs;
}
