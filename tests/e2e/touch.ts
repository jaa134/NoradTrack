import type { Page } from "@playwright/test";

type Point = { x: number; y: number };
type TouchPoint = Point & { id?: number };

async function touchGesture(page: Page, start: TouchPoint[], end: TouchPoint[], beforeRelease?: () => Promise<void>) {
  const session = await page.context().newCDPSession(page);

  try {
    // Chromium can swallow the next tap after a fling. CDP timestamps are in
    // seconds, so model 150 ms of movement followed by 100 ms at rest.
    const releaseTime = Date.now() / 1000;

    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: start,
      timestamp: releaseTime - 0.25,
    });

    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: end,
      timestamp: releaseTime - 0.1,
    });

    await beforeRelease?.();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: releaseTime });
  } finally {
    await session.detach();
  }
}

export function touchDrag(page: Page, from: Point, to: Point, beforeRelease?: () => Promise<void>) {
  return touchGesture(page, [from], [to], beforeRelease);
}

export function pinchOut(page: Page, center: Point, radius: number) {
  const fingers = (offset: number) => [
    { x: center.x - offset, y: center.y, id: 1 },
    { x: center.x + offset, y: center.y, id: 2 },
  ];

  return touchGesture(page, fingers(radius), fingers(radius * 2));
}
