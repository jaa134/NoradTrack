import * as T from "three";
import { foil, copper, metal, white, shadow, type PreviewBuilders } from "./parts";

export const observation = {
  "Planet Dove"({ block, moduleZ, wings, rod }) {
    block(0, 0, 0, 1.86, 1.84, 5.56, white);
    moduleZ(0, 0, 3.1, 0.81, 0.62, shadow);
    wings(1.14, 5.4, 5.52, 2, 0.84);

    for (const side of [-1, 1]) {
      block(side * 0.86, 0.96, 0, 0.12, 0.1, 5.74, metal);
      rod([side * 0.73, -0.72, -2.78], [side * 1.86, -1.02, -4.79], 0.03);
    }
  },

  "LEMUR-2"({ block, wings, rod }) {
    block(0, 0, 0, 1.86, 1.84, 5.98, shadow);
    block(0, 0, 3.04, 1.47, 1.4, 0.17, white);
    wings(1.14, 5.83, 5.94, 3, 0.15);

    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        rod([x * 0.71, y * 0.75, 3], [x * 1.97, y * 1.8, 4.33], 0.036);
        rod([x * 0.55, y * 0.76, -3], [x * 1.81, y * 2.37, -4.15], 0.032);
      }
    }
  },

  ICEYE({ block, part, strip }) {
    block(0, 0.36, -0.17, 2.71, 1.96, 2.03, metal);
    strip(0, 1.43, -0.05, 10.4, 2.63, 6);
    part(new T.BoxGeometry(11.73, 0.27, 2.36).rotateX(1.036), foil, 0, -1.23, 0.42);
  },

  Landsat({ block, moduleZ, strip }) {
    block(-3.2, -0.41, -0.19, 3.07, 2.34, 3.38, white);
    block(-3.2, 0.84, -0.18, 3.15, 0.18, 3.55, metal);
    block(-2.82, 1.3, -0.28, 1.93, 0.74, 1.62, shadow);
    moduleZ(-2.88, 1.39, 1, 0.61, 1.34, metal);
    block(-1.32, 0, -0.19, 0.72, 0.34, 0.38, shadow);
    strip(2.42, 0, -0.19, 6.87, 2.91, 5);
  },

  "GOES-R"({ block, moduleZ, rod, strip }) {
    block(-1.11, 0, 0.03, 2.64, 2.64, 2.7, metal);
    block(-1.11, 1.44, 0, 2.71, 0.22, 2.76, shadow);
    block(-0.57, 1.91, -0.09, 1.18, 0.73, 1.83, white);
    moduleZ(-0.57, 1.99, 1.05, 0.46, 0.54, shadow);
    block(-3.05, 0, 0.03, 1.26, 0.33, 1.84, white);
    block(0.6, 0, 0, 0.83, 0.39, 0.44, foil);
    rod([-2.25, -1.25, 1.32], [-5.97, -1.94, 1.93], 0.06);
    strip(3.47, 0, 0, 5.03, 2.48, 4);
  },

  "HawkEye 360"({ block, rod }) {
    block(0, 0, 0, 3.06, 4.52, 3.24, metal);
    block(0, -0.28, 1.69, 3.04, 2.99, 0.16, shadow);
    rod([0, -2.19, 0], [0, -5.4, 0], 0.06);

    for (const side of [-1, 1]) {
      block(side * 3.13, 0.05, 1.42, 3.26, 4.15, 0.18, shadow);
      rod([side * 1.37, 2.23, 1.4], [side * 1.6, 4.71, 1.8], 0.04);
    }
  },

  "Capella Acadia"({ block, part, rod }) {
    block(3.08, 0.33, 0, 4.16, 1.47, 2.85, white);
    block(2.78, 1.11, 0, 2.21, 0.08, 10.69, shadow);
    rod([1.12, 0, 0], [-2.43, -0.63, 0], 0.14);

    const reflector = new T.CylinderGeometry(3.35, 0.53, 1.07, 32, 1, true);
    part(reflector.rotateX(0.34), foil, -2.43, -0.13, 0.18);
    rod([-2.43, -0.63, 0], [-2.43, 1.22, 0.64], 0.09);
  },

  NewSat({ block, panel, tube }) {
    block(0, 1.69, 0, 4.41, 3.43, 4.41, shadow);
    panel(0, 3.44, 0, 4.21, 4.21, 8, 8);
    tube(-1.68, 2.08, 2.12, 3.36, copper);
    tube(-3.4, 2.1, 2.1, 0.18, metal);
  },

  ION({ block, rod, moduleZ }) {
    block(0, 0, 0, 5.67, 4.34, 5.32, shadow);
    moduleZ(0, 0, 2.8, 1.91, 0.38, metal);
    moduleZ(0, 0, 3.11, 1.13, 0.26, foil);

    for (const side of [-1, 1]) rod([side * 2.44, 1.49, -2.66], [side * 5.04, 2.4, -3.45], 0.05);
  },

  Hubble({ block, panel, moduleZ, tube, part }) {
    moduleZ(0, 0, 1.57, 1.06, 5.06, metal);
    moduleZ(0, 0, -2.44, 1.43, 3.84, white);
    moduleZ(0, 0, -3.07, 1.46, 2.24, 0x566785);
    moduleZ(0, 0, 4.1, 0.95, 0.07, 0x06182b);
    part(new T.CylinderGeometry(1.05, 1.05, 0.08, 32).rotateX(-0.15), white, 0, 1.23, 5.16);

    for (const z of [-4.2, -1.93, -0.59, 1.3, 3.98]) {
      moduleZ(0, 0, z, z < 0 ? 1.47 : 1.09, 0.06, foil);
    }

    for (const side of [-1, 1]) {
      block(side * 1.99, 0, -0.53, 1.77, 0.13, 0.14, metal);
      for (const z of [-1.64, 0.58]) panel(side * 2.83, 0, z, 1.48, 2.08, 4, 7);

      tube(side * 2.21, 0.04, 0.04, 2.55, metal, -0.53);
      moduleZ(0, side * 3.55, -0.53, 0.44, 0.12, metal);
    }
  },

  LAGEOS({ part }) {
    part(new T.SphereGeometry(4.04, 32, 20), metal, 0, 0, 0);
  },

  Aqua({ block, moduleZ, rod, strip }) {
    block(-2.86, 0, 0, 3.03, 2.96, 3.12, foil);
    block(-3.59, 0, 1.93, 1.61, 2.36, 0.82, metal);
    moduleZ(-3.55, 0.16, 2.74, 0.65, 0.78, shadow);
    moduleZ(-5.03, 0.35, 0, 1.05, 0.44, white);
    rod([-1.4, 0.79, 0], [-0.49, 0.79, 0], 0.15);
    rod([-1.58, 1.43, 1.3], [-1.58, 2.68, 1.3], 0.05);
    strip(2.7, 0.79, 0, 6.48, 4.68, 5);
  },

  SWOT({ block, tube }) {
    block(0, 0, 0, 1.94, 2.7, 1.72, foil);
    block(0, 1.12, 0, 2.87, 0.09, 10.66, shadow);
    block(0, -0.53, 0, 10.34, 0.35, 0.55, metal);
    tube(-1.65, 0.81, 0.34, 0.64, white);

    for (const side of [-1, 1]) block(side * 5.17, -0.64, 0, 0.82, 0.75, 3.08, foil);
  },

  "Sentinel-1"({ block, wings }) {
    block(0, 0.04, 0, 1.24, 2.75, 1.03, foil);
    block(0, -1.52, 0, 0.63, 0.36, 0.37, metal);
    block(0, -1.69, 0, 8.98, 0.18, 1.62, white);
    wings(1.29, 6.03, 1.48, 5, 0.58);
  },

  "Sentinel-2"({ block, moduleZ, strip }) {
    block(-3.43, 0, 0, 3.99, 2.77, 3.15, foil);
    block(-2.7, 0.77, 2.09, 2.36, 1.34, 1.19, foil);
    moduleZ(-2.71, -0.39, 2.08, 0.82, 1.16, shadow);
    block(-1.1, 0.35, 0, 0.69, 0.13, 0.17, metal);
    strip(2.58, 0.35, 0, 6.82, 3.99, 3);
  },

  "Sentinel-3"({ block, moduleZ, strip, tube }) {
    block(3.35, 0, 0, 4.83, 2.58, 2.54, shadow);
    block(4.24, -0.21, 1.55, 2.78, 1.81, 1.01, metal);
    moduleZ(4.93, -0.17, 2.57, 0.63, 1.03, shadow);
    tube(1.73, 0.32, 1.17, 0.92, white, 0, 4.67);
    block(0.47, 1.17, 0, 1.19, 0.16, 0.16, metal);
    strip(-3.04, 1.17, 0, 5.93, 4.06, 3);
  },

  "Sentinel-5P"({ part, block, rod }) {
    part(new T.CylinderGeometry(2.19, 2.19, 2.7, 6), foil, 0, 0, 0);
    block(0, 1.76, 0, 2.79, 0.87, 1.64, metal);
    block(0, -1.87, 0.33, 2.18, 1.1, 2.26, white);

    for (let wing = 0; wing < 3; wing++) {
      const angle = (wing * 2 * Math.PI) / 3;
      const x = Math.cos(angle);
      const z = -Math.sin(angle);
      rod([1.89 * x, 0, 1.89 * z], [2.8 * x, 0, 2.8 * z], 0.13);
      part(new T.BoxGeometry(3.23, 0.09, 3.12).rotateY(angle), shadow, 4.36 * x, 0.07, 4.36 * z);
    }
  },

  "Sentinel-6"({ block, part, tube }) {
    block(0, -0.64, 0, 4.79, 2.26, 5.92, foil);
    block(0, 0.84, 0, 2.13, 1.27, 5.89, foil);
    tube(0.59, 0.42, 1.19, 0.85, white, 3.52, 1.29);
    tube(-2.2, 1.23, 0.52, 0.95, white, 0.97);

    for (const side of [-1, 1]) {
      const panel = new T.BoxGeometry(5.76, 0.09, 6.18).rotateZ(-0.68 * side);
      part(panel, shadow, side * 2.28, 0.41, 0);
    }
  },
} satisfies PreviewBuilders;
