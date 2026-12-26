import type { Frame, ObjectInfo, Pass, Place, RecordEntry, Sample } from "../lib/orbit";
import type { Sighting } from "../lib/planner";

// Narrow both ends of the native Worker API. Keep the Worker constructor directly visible to Vite.
type WorkerPort<Request, Reply> = Pick<Worker, "terminate" | "onerror" | "onmessageerror"> & {
  postMessage(message: Request): void;
  onmessage: ((event: MessageEvent<Reply>) => void) | null;
};

export type FrameRequest = {
  type: "frame";
  compact: boolean;
  interpolate: boolean;
  radar: boolean;
  minimum: number;
  indices?: number[];
  smooth: boolean;
  path: boolean;
  // true follows the clock. Finder can instead request one fixed viewing window.
  sky: boolean | { start: number; end: number };
  time: number;
  id: number;
  place: Place | null;
  generation: number;
};

export type PropagationRequest =
  FrameRequest | { type: "load"; csv: string } | { type: "targets"; token: number; ids: number[]; trains: boolean };

type WorkerFailure = { type: "error"; message: string };
export type FrameReply = { type: "frame"; result: Frame; generation: number; arc?: Sample[]; sky?: Sample[] };

export type PropagationReply =
  | FrameReply
  | WorkerFailure
  | { type: "ready"; objects: ObjectInfo[] }
  | { type: "targets"; token: number; rows: RecordEntry[] };

export type PropagationWorker = WorkerPort<PropagationRequest, PropagationReply>;

export type PredictionRequest =
  | { type: "cancel"; request: number; forget?: boolean }
  | {
      type: "predict";
      request: number;
      rows: RecordEntry[];
      ids: number[];
      place: Place;
      time: number;
      days: number;
      minimum: number;
      trains: boolean;
      finder?: boolean;
    };

export type PredictionReply = { request: number } & (
  | WorkerFailure
  | {
      type: "passes";
      passes: Pass[];
      checking?: boolean;
      pending?: boolean;
      clusters?: Sighting[];
    }
);

export type PredictionWorker = WorkerPort<PredictionRequest, PredictionReply>;
