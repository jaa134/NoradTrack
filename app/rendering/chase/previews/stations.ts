import { foil, metal, white, shadow, type PreviewBuilders } from "./parts";

export const stations = {
  ISS({ block, panel, moduleZ, tube }) {
    block(0, 0, 0, 12, 0.29, 0.36, metal);
    for (let i = -10; i <= 10; i++) block(i * 0.54, 0.03, 0, 0.05, 0.38, 0.41, white);

    for (const sign of [-1, 1]) {
      for (const col of [3.1, 4, 5.05, 5.95]) {
        const x = sign * col;
        block(x, 0, 0, 0.21, 0.36, 0.58, shadow);

        for (const dir of [-1, 1]) {
          panel(x, 0.08, dir * 1.99, 0.79, 3.37, 2, 15, true);
          block(x, 0.145, dir * 1.99, 0.035, 0.035, 3.44, foil);
        }
      }

      for (const x of [1.25, 1.78, 2.31]) {
        block(x * sign, 0, -1.05, 0.49, 0.055, 2.55, white);
        for (let k = 0; k < 7; k++) block(x * sign, 0.04, -2.3 + k * 0.35, 0.47, 0.04, 0.019, metal);
      }

      moduleZ(0.55 * sign, -0.04, 1.34, 0.21, 1.1, white);
      moduleZ(sign * 0.74, 0, -1, 0.22, 1.58, metal);
      block(0.62 * sign, 0, 0.92, 1.24, 0.22, 0.26, white);
      panel(1.17 * sign, 0.03, 2.35, 1.65, 0.5, 8, 2);
      panel(1.37 * sign, 0.04, -2.9, 1.84, 0.55, 8, 2);
    }

    moduleZ(0, 0, 0, 0.29, 5.95, white);
    for (const z of [-2.8, -2, -1.24, -0.88, -0.18, 0.5, 1.16, 1.87, 2.45, 2.9]) moduleZ(0, 0, z, 0.32, 0.1, metal);
    moduleZ(0, 0, 3.19, 0.18, 0.45, shadow);
    tube(0.43, 0.22, 0.18, 0.58, white, 1);
    tube(0.8, 0.16, 0.26, 0.21, shadow, 1);

    // Nadir docking stack projecting below the aft end of the station.
    tube(-0.77, 0.2, 0.23, 1.16, white, 2.69);
    tube(-1.4, 0.17, 0.23, 0.19, metal, 2.69);
    tube(-1.92, 0.21, 0.16, 0.98, white, 2.69);
    tube(-2.45, 0.11, 0.19, 0.1, shadow, 2.69);
  },

  Tiangong({ block, moduleZ, panel, rod }) {
    moduleZ(0, 0, 1.32, 0.4, 3.64, white);
    moduleZ(0, 0, 2.21, 0.48, 1.24, metal);
    rod([-3.97, 0, -0.08], [3.97, 0, -0.08], 0.24);
    rod([-2.17, 0, -0.08], [2.17, 0, -0.08], 0.46);

    for (const side of [-1, 1]) {
      const x = side * 3.5;
      block(x, 0, -0.08, 1.85, 0.19, 0.14, white);
      panel(side * 4.56, 0, -2.5, 0.87, 4.08, 3, 10);
      for (const end of [-1, 1]) panel(x, 0, -0.08 + end * 3.07, 1.37, 5.11, 4, 12);
    }
  },
} satisfies PreviewBuilders;
