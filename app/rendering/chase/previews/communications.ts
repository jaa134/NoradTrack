import { foil, metal, white, shadow, type PreviewBuilders } from "./parts";

export const communications = {
  Starlink({ block, panel, moduleZ }) {
    block(0, 0, 0, 1.65, 0.29, 2.62, shadow);

    for (const side of [-1, 1]) {
      block(side * 0.95, 0, 0, 0.34, 0.15, 0.2, metal);

      for (let i = 0; i < 5; i++) {
        block(side * 0.42, 0.17, (i - 2) * 0.51, 0.67, 0.08, 0.47, metal);
        panel(side * (1.603 + i * 0.991), 0, 0, 0.958, 2.51, 3, 9);
      }

      for (const z of [-1.35, 1.35]) moduleZ(side * 0.6, 0, z, 0.12, 0.22, metal);
    }
  },

  OneWeb({ block, moduleZ, wings }) {
    block(0, 0, 0, 2.8, 2.1, 2.83, foil);
    wings(2.13, 5.94, 3.32, 2);

    for (const side of [-1, 1]) {
      block(0, 1.16, side * 0.67, 2.34, 0.13, 1.15, white);
      moduleZ(side * 0.82, 0.04, 1.67, 0.39, 0.56, metal);
    }
  },

  "Amazon Leo"({ block, moduleZ, wings }) {
    block(0, 0, 0, 2.91, 1.27, 3.22, metal);
    wings(2.05, 6.07, 3.36, 3);

    for (const side of [-1, 1]) {
      block(side * 0.66, 0.74, 0, 1.19, 0.22, 2.66, white);
      moduleZ(side * 0.75, 0.13, 1.77, 0.44, 0.47, white);
    }
  },

  "Iridium NEXT"({ block, tube, wings }) {
    block(0, 0, 0, 2.52, 1.79, 3.64, white);
    block(0, 1.03, 0.44, 2.28, 0.28, 2.65, shadow);
    wings(1.87, 5.97, 2.35, 3);

    for (const side of [-1, 1]) {
      tube(1.18, 0.14, 0.46, 0.52, metal, -1.36, side * 0.84);
      block(side * 0.88, 0.37, 1.87, 0.57, 0.69, 0.42, foil);
    }
  },

  BlueBird({ block, panel }) {
    for (let row = -4; row <= 4; row++) {
      const columns = Math.min(11, 15 - 2 * Math.abs(row));
      panel(0, 0, row * 0.96, columns * 0.96, 0.94, columns, 1);
    }

    block(0, 0.09, 0, 0.97, 0.86, 0.97, foil);
    block(0, 0, 0, 1.14, 0.41, 2.88, metal);
  },

  Qianfan({ block, strip }) {
    block(-4.03, 0, 0, 3.2, 0.51, 4.31, white);
    block(-2.09, 0.24, 0, 0.78, 0.14, 3.18, metal);
    strip(2.14, 0.33, 0, 7.85, 4.8, 5);
  },

  Guowang({ block, wings, tube }) {
    block(0, 0, 0, 1.39, 1.13, 3.68, foil);
    block(0, 0.62, 0, 1.27, 0.17, 3.52, white);
    wings(1.41, 6, 2.62, 3);

    for (const side of [-1, 1]) tube(-0.77, 0.59, 0.39, 0.42, white, side * 0.85);
  },

  Geesat({ block, wings, moduleZ }) {
    block(0, 0, 0, 2.63, 2.42, 2.38, white);
    block(0, 1.27, 0, 2.41, 0.14, 2.12, shadow);
    moduleZ(0, 0, 1.25, 0.35, 0.22, metal);
    wings(2.15, 5.94, 2.99, 2);
  },

  Rassvet({ block, strip }) {
    block(-3.81, 0, 0, 3.68, 0.8, 3.95, shadow);
    block(-1.58, 0.24, 0, 0.85, 0.11, 0.18, metal);
    strip(2.42, 0.25, 0, 7.2, 4.15, 4);

    for (let i = 0; i < 4; i++) block(-3.81, 0.44, 0.96 * (i - 1.5), 3.48, 0.09, 0.89, metal);
  },

  Globalstar({ block, wings }) {
    block(0, 0, 0, 2.41, 1.1, 3.57, foil);
    wings(1.88, 6.02, 2.41, 3);

    for (const side of [-1, 1]) block(0, 0.71, side * 0.78, 2.21, 0.33, 1.44, metal);
  },

  O3b({ block, wings, tube }) {
    block(0, 0, 0, 2.52, 0.9, 5.43, foil);
    wings(1.69, 5.96, 2.88, 3);

    for (let row = 0; row < 6; row++) {
      const z = (row - 2.5) * 0.87;
      for (const side of [-1, 1]) tube(0.65, 0.18, 0.41, 0.42, shadow, z, side * 0.6);
    }
  },

  "O3b mPOWER"({ block, wings, tube }) {
    block(0, 0, 0, 1.71, 1.5, 2.17, metal);
    wings(1.28, 6.01, 1.49, 5, -0.27);

    for (const side of [-1, 1]) tube(0.94, 0.15, 0.32, 0.39, white, 0.95, side * 0.59);
  },

  Kinéis({ block, wings, rod, tube }) {
    block(0, 0, 0, 2.58, 2.26, 2.36, foil);
    wings(1.57, 6.01, 2.89, 2, 0.41);
    tube(1.61, 0.45, 0.33, 1, white);
    rod([0, -1.13, 0], [0, -3.44, 0], 0.15);

    for (const side of [-1, 1]) rod([-2.77, -3.5, side * 2.77], [2.77, -3.5, -side * 2.77], 0.04);
  },

  "SITRO-AIS"({ block, panel, rod }) {
    block(0, 0, 0, 2.24, 2.24, 6.73, shadow);
    panel(0, 1.15, -1.07, 1.88, 4.26, 3, 7);

    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) rod([0.86 * x, 0.59 * y, 3.26], [4.49 * x, 2.51 * y, 5.16], 0.04);
    }
  },
} satisfies PreviewBuilders;
