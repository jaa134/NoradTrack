import { foil, copper, metal, white, shadow, type Parts, type PreviewBuilders } from "./parts";

function earlyYam({ block, panel, rod, tube, moduleZ }: Parts) {
  block(0, -0.65, -0.39, 4.53, 3.34, 3.56, metal);
  block(0.14, 0.54, 2.04, 4.01, 2.63, 1.85, foil);
  moduleZ(-0.74, 0.23, 3.1, 0.51, 0.53, shadow);
  tube(-2.68, 0.28, 0.28, 3.8, metal, 2.06, 0.11);

  for (const side of [-1, 1]) {
    panel(side * 1.7, 2.01, 0, 3.37, 5.96, 5, 9);
    rod([side * 2.32, -1.21, 1.08], [side * 2.5, 2.01, 2.21], 0.09);
    rod([side * 2.21, 0.89, -1.99], [side * 2.5, 2.01, 2.21], 0.09);
  }
}

function longbowBus({ block, strip }: Parts) {
  block(0, 0, -0.34, 3.19, 3.31, 2.73, white);
  block(0, 0, 1.28, 2.96, 3.06, 1.04, foil);
  block(0, 0, -0.31, 7.23, 0.14, 0.14, metal);
  block(0, 1.77, -0.18, 1.48, 0.12, 1.29, shadow);
  for (const side of [-1, 1]) strip(side * 4.85, 0, -0.31, 2.47, 4.42, 2);
}

export const platforms = {
  "YAM · LeoStella": earlyYam,

  "YAM · VanZyl"(parts) {
    earlyYam(parts);
    parts.block(0.29, 0.09, 3.26, 2.4, 2.75, 0.77, foil);
    parts.block(0.29, 0.09, 3.73, 1.83, 2.29, 0.18, shadow);
  },

  "YAM · Longbow"(parts) {
    longbowBus(parts);
    parts.moduleZ(-0.37, 0.37, 2.06, 0.71, 0.66, shadow);
    parts.moduleZ(0.81, 0.77, 1.97, 0.24, 0.46, metal);
    parts.block(-0.53, -0.97, 1.86, 1.4, 0.58, 0.21, metal);
  },

  "YAM · EarthDaily"(parts) {
    longbowBus(parts);

    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        parts.moduleZ((col - 1.5) * 0.62, (row - 1.5) * 0.62, 2.06, 0.29, 0.54, shadow);
      }
    }
  },

  Gravitas({ block, moduleZ, wings }) {
    block(0, 0, 0, 1.54, 0.28, 1.47, metal);
    block(0, 0.19, 0, 1.27, 0.11, 1.25, shadow);
    wings(0.91, 6.25, 1.5, 7);

    for (const side of [-1, 1]) {
      moduleZ(side * 0.164, 0, 0.76, 0.145, 0.17, shadow);
      block(side * 0.5, 0, 0.74, 0.38, 0.24, 0.05, foil);
    }
  },

  Generic({ block, panel, tube }) {
    block(0, 0, 0, 1.65, 1.32, 2.14, foil);
    block(0, 0.69, 0.03, 1.69, 0.1, 2.2, white);
    block(0, -0.68, 0, 1.7, 0.13, 2.2, metal);
    block(0, 0, 1.09, 1.38, 1.1, 0.1, metal);
    block(0, 0, 1.16, 1.21, 0.86, 0.045, shadow);
    for (let i = -3; i <= 3; i++) block(0, i * 0.108, 1.2, 1.15, 0.035, 0.055, metal);

    for (const side of [-1, 1]) {
      for (const z of [-0.96, 0.96]) block(0.8 * side, 0, z, 0.12, 1.41, 0.1, white);
      block(side * 1.13, 0, 0, 0.62, 0.14, 0.19, shadow);
      block(side * 1.34, 0, 0, 0.17, 0.35, 0.34, copper);
      for (const z of [-0.82, 0.82]) block(side * 3.53, -0.08, z, 4.4, 0.07, 0.07, metal);

      for (let n = 0; n < 3; n++) {
        const x = side * (2.16 + n * 1.42);
        panel(x, 0, 0, 1.38, 2.46, 4, 8);
        for (const z of [-1.205, 1.205]) block(x, 0.052, z, 1.37, 0.05, 0.033, copper);
      }

      tube(0.97, 0.02, 0.013, 0.81, white, 0.83, side * 0.68);
      block(side * 0.57, 0.87, -0.65, 0.31, 0.28, 0.6, metal);
    }

    tube(0.87, 0.39, 0.24, 0.28, shadow);
    tube(1.12, 0.18, 0.65, 0.26, white);
    tube(1.27, 0.65, 0.65, 0.045, metal);
    tube(1.38, 0.044, 0.035, 0.24, shadow);
    tube(1.51, 0.09, 0.09, 0.1, copper);
  },
} satisfies PreviewBuilders;
