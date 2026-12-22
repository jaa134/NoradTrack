import { MathUtils, type Vector3 } from "three";
import { solarAngularRadius } from "../lib/orbit";

// The same eclipse looks different from the spacecraft and the camera.
// Measure both apparent discs from the observer that needs the light.
export function sunVisibility(sun: Vector3, toBody: Vector3, radius: number) {
  const distance = toBody.length();
  if (distance <= radius) return 0;

  const separation = Math.acos(MathUtils.clamp(sun.dot(toBody) / distance, -1, 1));
  const bodyAngle = Math.asin(radius / distance);
  if (separation >= bodyAngle + solarAngularRadius) return 1;
  if (separation <= bodyAngle - solarAngularRadius) return 0;

  // Express the overlap in solar radii. A smaller body can fit entirely
  // inside the Sun's outline during an annular eclipse.
  const r = bodyAngle / solarAngularRadius;
  const d = separation / solarAngularRadius;
  if (d <= 1 - r) return 1 - r * r;

  // The discs meet at (x, ±y) relative to the center of the Sun.
  const x = MathUtils.clamp((d * d + 1 - r * r) / (2 * d), -1, 1);
  const y = Math.sqrt(1 - x * x);
  const overlap = Math.acos(x) + r * r * Math.atan2(y, d - x) - d * y;
  return MathUtils.clamp(1 - overlap / Math.PI, 0, 1);
}
