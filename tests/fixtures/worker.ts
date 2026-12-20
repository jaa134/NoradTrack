import { vi } from "vitest";

// Let the caller choose exactly when each background response arrives.
export class WorkerStub {
  static instances: WorkerStub[] = [];
  static install() {
    WorkerStub.instances = [];
    vi.stubGlobal("Worker", WorkerStub);
  }
  constructor() {
    WorkerStub.instances.push(this);
  }
  terminate = vi.fn();
  postMessage = vi.fn();
  onmessage?: (message: { data: unknown }) => void;
  onerror?: () => void;
  onmessageerror?: () => void;
  reply(data: unknown) {
    this.onmessage!({ data });
  }
  get last() {
    return this.postMessage.mock.lastCall![0];
  }
}
