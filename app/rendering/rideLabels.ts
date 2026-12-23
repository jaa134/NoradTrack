import type { PerspectiveCamera } from "three";
import { rideLabelLayout, labelLimit, type Bounds } from "./rideLabelLayout";

// Track the real controls, including the collapsed sidebar and the phone
// timeline. Only read their bounds after a layout change, never per frame.
function observeControls(host: HTMLElement, request: () => void) {
  const root = host.closest("main")!;
  const selector =
    "header, .actions, .drawer, .summary, .ride-controls, .ride-meta, .indicators, .time-extra, footer, nav, .immersive, .cinema-button";
  const bounds: Bounds[] = [];
  const resize = new ResizeObserver(() => {
    bounds.length = 0;

    for (const element of root.querySelectorAll(selector)) {
      const rect = element.getBoundingClientRect();
      if (rect.width && rect.height) bounds.push(rect);
    }

    request();
  });

  function observe() {
    resize.disconnect();
    resize.observe(host);
    for (const element of root.querySelectorAll(selector)) resize.observe(element);
  }

  const children = new MutationObserver(observe);
  children.observe(root, { childList: true });
  observe();

  return {
    bounds,
    dispose() {
      resize.disconnect();
      children.disconnect();
    },
  };
}

export function createRideLabels(host: HTMLElement, request: () => void) {
  const controls = observeControls(host, request);
  const { layout, pick } = rideLabelLayout();
  const elements = Array.from({ length: labelLimit }, () => {
    const marker = document.createElement("span");
    const title = document.createTextNode("");
    const detail = document.createElement("small");
    marker.append(title, detail);
    host.append(marker);
    return { marker, title, detail };
  });

  function draw(camera: PerspectiveCamera, width: number, height: number, chaseZoom: number) {
    const labels = layout(camera, width, height, controls.bounds, chaseZoom);

    // Move the same handful of elements without measuring DOM layout or
    // sending the entire atlas through Vue's reactive state each frame.
    elements.forEach(({ marker, title, detail }, i) => {
      const label = labels[i];

      if (!label) {
        if (!marker.hidden) marker.hidden = true;
        return;
      }

      if (marker.hidden) marker.hidden = false;

      const subtitle = label.kind === "pin" ? label.anchor.detail : "";
      if (title.data !== label.anchor.name) title.data = label.anchor.name;
      if (detail.textContent !== subtitle) detail.textContent = subtitle;
      if (marker.className !== label.kind) marker.className = label.kind;

      const below = label.top === label.y;

      if (label.kind === "pin") {
        marker.toggleAttribute("data-below", below);
        marker.style.setProperty("--pin-offset", `${label.pinOffset}px`);
      }

      const align = below ? "0" : "-100%";
      marker.style.transform = `translate3d(${label.x}px,${label.y}px,0) translate(-50%, ${align})`;
    });
  }

  return { draw, pick, dispose: controls.dispose };
}
