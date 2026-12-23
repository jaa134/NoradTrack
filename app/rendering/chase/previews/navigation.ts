import { foil, copper, metal, white, shadow, type PreviewBuilders } from "./parts";

export const navigation = {
  GPS({ block, tube, panel }) {
    block(0, 0, 0, 1.86, 2.1, 1.94, foil);
    tube(1.18, 0.87, 0.72, 0.3, metal);
    tube(1.43, 0.71, 0.68, 0.23, white);

    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      tube(1.73, 0.08, 0.06, 0.37, copper, 0.54 * Math.cos(angle), 0.54 * Math.sin(angle));
    }

    for (const side of [-1, 1]) {
      block(side * 1.32, 0, 0, 0.93, 0.23, 0.24, white);
      for (let i = 0; i < 3; i++) panel(side * (2.43 + i * 1.42), 0, 0, 1.38, 2.51, 4, 9);
      block(side * 0.83, -0.44, 1.04, 0.12, 3.15, 0.13, metal);
    }
  },

  Galileo({ block, tube, wings }) {
    block(0, 0, 0, 1.81, 1.58, 1.59, foil);
    block(0, -0.03, 0.85, 1.38, 1.28, 0.11, metal);
    tube(1.05, 0.65, 0.54, 0.52, white, 0.17);
    wings(1.48, 6.03, 1.37, 2);

    for (const side of [-1, 1]) tube(1.08, 0.17, 0.09, 0.6, metal, -0.48, side * 0.53);
  },

  "GLONASS-M"({ tube, wings }) {
    tube(0, 1, 1, 3.92, white);
    tube(2.24, 0.9, 0.78, 0.61, foil);
    tube(-2.34, 0.55, 0.38, 0.81, metal);
    wings(1.73, 6.02, 2.13, 3, -0.27);
  },

  "GLONASS-K"({ block, wings, tube }) {
    block(0, 0, 0, 1.89, 2.37, 1.91, foil);
    tube(1.53, 0.81, 0.77, 0.71, metal);
    wings(1.65, 6.07, 1.82, 3, -0.24);
  },

  "BeiDou-3"({ block, wings }) {
    block(0, 0, 0, 1.86, 1.68, 1.8, metal);
    block(0, 0, 0.96, 1.51, 1.48, 0.15, shadow);
    block(0, 0.98, 0, 1.64, 0.29, 1.43, foil);
    wings(1.39, 6.08, 1.46, 3, 0.09);
  },
} satisfies PreviewBuilders;
