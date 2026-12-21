import type { PropagationRequest, PropagationReply } from "../types/workers";
import { recentLaunches } from "../lib/planner";
import { positionStream } from "../lib/positions";
import { overhead } from "../lib/radar";
import { compactFrame, sample, frame, parseCatalog, trail, type RecordEntry } from "../lib/orbit";

let records: RecordEntry[] = [];
const byID = new Map<number, RecordEntry>();
let launches: RecordEntry[] | undefined;
let pathKey = "";
let stream = positionStream();

const send = (message: PropagationReply, options?: StructuredSerializeOptions) => self.postMessage(message, options);

self.onmessage = ({ data }: MessageEvent<PropagationRequest>) => {
  try {
    if (data.type === "load") {
      const parsed = parseCatalog(data.csv);
      records = parsed;
      launches = undefined;
      byID.clear();
      records.forEach((row) => byID.set(row.info.id, row));
      pathKey = "";
      stream = positionStream();
      send({ type: "ready", objects: records.map((row) => row.info) });
      return;
    }

    if (data.type === "targets") {
      const rows = data.ids.flatMap((id) => byID.get(id) ?? []);
      if (data.trains) rows.push(...(launches ??= recentLaunches(byID).flat()));
      send({ type: "targets", token: data.token, rows });
      return;
    }

    const object = byID.get(data.id);
    const result = data.compact
      ? compactFrame(records, data.time, data.id, data.place, data.indices ?? [])
      : data.interpolate
        ? stream(records, data.time, data.id, data.place, data.indices, data.generation, object)
        : frame(records, data.time, data.id, data.place, data.indices, data.smooth);

    if (data.radar && data.place)
      result.contacts = overhead(
        result.points,
        data.indices ?? records.map((_, i) => i),
        data.place,
        data.time,
        data.minimum,
      );

    const key = JSON.stringify([data.generation, data.id, data.place, Math.floor(data.time / 30000)]);
    const arc = data.path && key !== pathKey ? (object ? trail(object, data.time, data.place) : []) : undefined;
    const sky =
      data.sky && key !== pathKey && data.place && object
        ? Array.from({ length: 361 }, (_, i) => sample(object.sat, data.time + (i - 180) * 5000, data.place)).filter(
            (point) => point !== null,
          )
        : undefined;
    pathKey = key;

    send(
      { type: "frame", result, arc, sky, generation: data.generation },
      { transfer: result.velocity ? [result.points.buffer, result.velocity.buffer] : [result.points.buffer] },
    );
  } catch (e) {
    send({ type: "error", message: String(e) });
  }
};
