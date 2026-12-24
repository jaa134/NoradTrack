// Keep canvas layout aligned with the matching media queries in tokens.css.
export const narrowWidth = 830;
export const shortHeight = 570;

export const noInsets = { top: 0, right: 0, bottom: 0, left: 0 };
export type SceneInsets = typeof noInsets;

// Absolute canvases fill the padding box. The content box is the part
// available for framing the subject between the floating controls.
export function sceneInsets(container: HTMLElement): SceneInsets {
  const style = getComputedStyle(container);
  return {
    top: parseFloat(style.paddingTop),
    right: parseFloat(style.paddingRight),
    bottom: parseFloat(style.paddingBottom),
    left: parseFloat(style.paddingLeft),
  };
}

export function sameInsets(a: SceneInsets, b: SceneInsets) {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}
