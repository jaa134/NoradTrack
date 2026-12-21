import type { Pass, Place } from "./orbit";

const aliases = new Map([
  [25544, "ISS"],
  [48274, "Tiangong"],
  [20580, "Hubble"],
]);

export function satelliteName(id: number, catalogName?: string) {
  return aliases.get(id) ?? catalogName ?? `NORAD ${id}`;
}

export function locationLabel(place: Place) {
  const axis = (degrees: number, positive: string, negative: string) =>
    Number(Math.abs(degrees).toFixed(3)) + "° " + (degrees < 0 ? negative : positive);
  return axis(place.lat, "N", "S") + " · " + axis(place.lon, "E", "W");
}

const timeOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
const minutes = new Intl.DateTimeFormat(undefined, timeOptions);
const seconds = new Intl.DateTimeFormat(undefined, { ...timeOptions, second: "2-digit" });
const date = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

export const timestamp = (time: number) => date.format(time) + " · " + seconds.format(time);
export const clock = (time: number) => minutes.format(time);
export const preciseClock = (time: number) => seconds.format(time);

export function passMarks(pass: Pass) {
  const { start, peak, end } = pass;
  const finish = pass.endReason === "shadow" ? "Shadow" : "End";
  const marks = [
    { label: start.time === peak.time ? "Start + peak" : "Start", time: start.time },
    ...(peak.time > start.time && peak.time < end.time ? [{ label: "Peak", time: peak.time }] : []),
    { label: end.time === peak.time ? "Peak + " + finish.toLowerCase() : finish, time: end.time },
  ];
  const format = marks.some((m, i) => i && clock(m.time) === clock(marks[i - 1]!.time)) ? preciseClock : clock;
  return marks.map((m) => ({ ...m, text: format(m.time) }));
}
