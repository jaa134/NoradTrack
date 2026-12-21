// Sample only consecutive frames requested by motion. The quiet time between
// scheduled orbit updates says nothing about the device's rendering speed.
export function frameBudget() {
  let previous = 0,
    slow = 0,
    fast = 0,
    scale = 1;

  return (time: number, moving: boolean) => {
    const elapsed = time - previous;

    if (!moving) {
      previous = slow = fast = 0;
      scale = 1;
      return scale;
    }

    if (previous && elapsed > 0 && elapsed < 400) {
      if (elapsed > 33) {
        slow++;
        fast = 0;
      } else if (elapsed < 21) {
        fast++;
        slow = 0;
      }

      if (slow >= 5) {
        scale = Math.max(0.6, scale - 0.2);
        slow = 0;
      }

      if (fast >= 36) {
        scale = Math.min(1, scale + 0.2);
        fast = 0;
      }
    }

    previous = time;
    return scale;
  };
}
