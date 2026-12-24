import type { Pass, Sample } from "./orbit";
import { countdown } from "./planner";

const approachMs = 5 * 60_000;
const completedMs = 20_000;

export function finderPhase(now: number, live: boolean, pass: Pass | null, endedAt: number | null) {
  if (!live) return "Preview";
  if (pass && now >= pass.start.time && now < pass.end.time) return "Visible now";
  if (endedAt != null && now >= endedAt && now - endedAt < completedMs) return "Pass complete";
  if (!pass || now >= pass.end.time) return "Sky";
  return pass.start.time - now <= approachMs ? "Approaching" : "Upcoming";
}

export function finderGuide(
  now: number,
  live: boolean,
  pass: Pass | null,
  endedAt: number | null,
  detail: Sample | null,
) {
  const phase = finderPhase(now, live, pass, endedAt);

  if (pass && (phase === "Upcoming" || phase === "Approaching")) {
    return { phase, target: pass.start, isStart: true, timer: "Starts in " + countdown(pass.start.time - now) };
  }

  const target = phase !== "Pass complete" && detail && detail.el >= 0 ? detail : null;
  const timer = phase === "Visible now" && pass ? countdown(pass.end.time - now) + " left" : "";
  return { phase, target, isStart: false, timer };
}
