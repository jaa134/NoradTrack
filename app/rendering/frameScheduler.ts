// Collapse simultaneous store, resize and input changes into one paint.
export function frameScheduler(paint: () => void) {
  let frame: number | undefined;
  let disposed = false;

  function request() {
    if (disposed || frame !== undefined || document.hidden) return;

    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (!disposed && !document.hidden) paint();
    });
  }

  document.addEventListener("visibilitychange", request);

  function dispose() {
    disposed = true;
    document.removeEventListener("visibilitychange", request);
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }

  return { request, dispose };
}
