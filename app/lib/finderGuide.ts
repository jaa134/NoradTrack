import type { Pass } from "./orbit";

const approachMs = 5 * 60_000;
const completedMs = 20_000;

export function finderPhase(now: number, live: boolean, pass: Pass | null, endedAt: number | null) {
  if (!live) return "Preview";
  if (pass && now >= pass.start.time && now < pass.end.time) return "Visible now";
  if (endedAt != null && now >= endedAt && now - endedAt < completedMs) return "Pass complete";
  if (!pass || now >= pass.end.time) return "Sky";
  return pass.start.time - now <= approachMs ? "Approaching" : "Upcoming";
}
