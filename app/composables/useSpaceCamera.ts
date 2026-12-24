import { watch } from "vue";
import * as T from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { globeFov, moveCamera, type Pose } from "../rendering/camera";
import { heights } from "../rendering/space";
import { globeFraming, homeDiameterRatio, mapViewFromGlobe } from "../rendering/framing";
import { noInsets } from "../rendering/viewport";
import { R, rad, sunAt } from "../lib/orbit";
import type { useTracker } from "../stores/tracker";

type Options = {
  camera: T.PerspectiveCamera;
  controls: OrbitControls;
  geoPosition: T.Vector3;
  reduced: MediaQueryList;
  request: () => void;
  upgrade: () => void;
  interact: () => void;
};

const halfFovTangent = Math.tan((globeFov * rad) / 2);

// Chase draws the spacecraft with a separate camera. The Earth camera needs
// enough depth precision to keep clouds above the terrain, even at GPS altitude.
// Use distance bands so a moving satellite rarely changes the projection.
function earthNearPlane(radius: number) {
  if (radius > 10) return 0.5;
  if (radius > 2) return 0.05;
  return 0.0009;
}

export function useSpaceCamera(
  s: ReturnType<typeof useTracker>,
  { camera, controls, geoPosition, reduced, request, upgrade, interact }: Options,
) {
  const a = new T.Vector3();
  let width = 0;

  // Only frame the first fix. A restored view or user interaction takes precedence.
  let opening = !s.globeView && s.mode === "Globe";
  let tourStart = 0,
    slideTimer = 0;

  let isRide = false,
    initial = true;
  let transition: { start: number; duration: number; from: Pose } | null = null;
  let lookId = 0,
    previousLens = s.lens;

  function startMove(duration: number) {
    if (reduced.matches || duration === 0) transition = null;
    else
      transition = {
        start: performance.now(),
        duration,
        from: { eye: camera.position.clone(), rotation: camera.quaternion.clone(), fov: camera.fov },
      };
    controls.enabled = !isRide && !transition;
    request();
  }

  function homeDistance() {
    const angularRadius = Math.atan(Math.min(1, camera.aspect) * halfFovTangent * homeDiameterRatio);
    const radius = s.group === "gps" ? 4.3 : 1;
    return radius / Math.sin(angularRadius);
  }

  function isFitted() {
    return Math.abs(geoPosition.length() - homeDistance()) < 1e-6;
  }

  function home() {
    geoPosition.setFromSphericalCoords(homeDistance(), 1.22, 1.1);
    s.mapView = null;
    if (!isRide) startMove(initial ? 0 : 720);
  }

  function rememberCenter() {
    if (!initial) s.mapView = mapViewFromGlobe(geoPosition, width);
  }

  function manual() {
    if (isRide || transition || s.cinematic || s.moonFocus || s.polarFocus) return;
    if (!initial) opening = false;
    interact();
    geoPosition.copy(camera.position);
    rememberCenter();
    request();
  }

  function resize(newWidth: number, height: number, insets = noInsets) {
    const wasFitted = isFitted();
    width = newWidth;

    const { zoom, offsetY } = globeFraming(width, height, insets);
    camera.zoom = zoom;
    controls.rotateSpeed = 0.55 / zoom;
    camera.setViewOffset(width, height, 0, offsetY, width, height);

    if (initial) {
      if (s.globeView) geoPosition.fromArray(s.globeView.direction).setLength(s.globeView.distance ?? homeDistance());
      else home();
      camera.position.copy(geoPosition);
      controls.update();
      initial = false;
    } else if (wasFitted) geoPosition.setLength(homeDistance());

    request();
  }

  function apply(pose: Pose | null, now: number, flight: boolean, showMoon: boolean) {
    if (pose) {
      if (flight !== isRide) {
        isRide = flight;
        startMove(1400);
        if (flight) upgrade();
      } else if (flight && lookId !== s.selected) startMove(1080);
      else if (flight && previousLens !== s.lens) startMove(740);
      previousLens = s.lens;
      lookId = s.selected;

      const t = transition ? (now - transition.start) / transition.duration : 1;
      const current = transition ? moveCamera(transition.from, pose, t) : pose;
      camera.position.copy(current.eye);
      camera.quaternion.copy(current.rotation);

      const near = earthNearPlane(camera.position.length());

      if (camera.fov !== current.fov || near !== camera.near) {
        camera.near = near;
        camera.fov = current.fov;
        camera.updateProjectionMatrix();
      }

      if (t >= 1) {
        const done = !!transition;
        transition = null;
        controls.enabled = !flight && !showMoon && !s.polarFocus && !s.cinematic;
        if (controls.enabled && done) controls.update();
      } else request();
    }
  }

  let focusWanted = false;

  function focus() {
    if (initial || !s.detail || isRide || s.mode !== "Globe" || s.cinematic || s.moonFocus || s.polarFocus) return;

    if (opening) {
      opening = false;
      a.fromArray(s.detail.p);
      const distance = Math.max(geoPosition.length(), a.length() + 1.45);
      // Keep the whole globe in frame. On the night side, include the sunlit limb.
      const toSun = new T.Vector3(...sunAt(s.time));
      const angle = a.angleTo(toSun);
      const turn = Math.min(0.78, Math.max(0, angle - 1.2)) / Math.max(1, a.length() ** 2);
      const arc = new T.Quaternion().setFromUnitVectors(a.normalize(), toSun.normalize());

      geoPosition
        .copy(a)
        .applyQuaternion(new T.Quaternion().slerp(arc, turn / Math.max(angle, 0.001)))
        .setLength(distance);

      startMove(0);
      return;
    }

    if (!focusWanted) return;
    focusWanted = false;
    a.fromArray(s.detail.p);
    const distance = Math.max(a.length() + 1.45, Math.min(geoPosition.length(), 3.2 / Math.min(camera.aspect, 1)));
    const angle = a.angleTo(geoPosition);
    geoPosition.copy(a).setLength(distance);
    rememberCenter();
    startMove(Math.round(360 + angle * 245));
  }

  controls.addEventListener("change", manual);

  const effects = [
    watch(
      [
        () => s.mode,
        () => s.homeToken,
        () => s.zoomToken,
        () => s.focusToken,
        () => s.showMoonOrbit,
        () => s.shells,
        () => s.cinematic,
        () => s.polarFocus,
        () => s.moonFocus,
      ],
      () => {
        opening = false;
        focusWanted = false;
      },
      { flush: "sync" },
    ),

    watch(
      () => s.polarFocus,
      (on) => {
        if (s.mode === "Globe" && !s.moonFocus && !s.cinematic) startMove(on ? 1100 : 850);
      },
      { flush: "post" },
    ),

    watch(
      [
        () => s.earthFX.aurora,
        () => s.style,
        () => s.showMoonOrbit,
        () => s.shells,
        () => s.footprint,
        () => s.homeToken,
        () => s.focusToken,
        () => s.group,
      ],
      () => {
        s.polarFocus = false;
      },
    ),

    watch(
      () => s.group,
      () => {
        if (!s.selectedInfo || s.group === "gps") home();
      },
    ),

    watch(
      () => s.homeToken,
      () => {
        s.moonFocus = false;
        s.showMoonOrbit = false;
        home();
      },
    ),

    watch(
      () => s.cinematic,
      (on) => {
        transition = null;
        clearInterval(slideTimer);
        if (on) {
          tourStart = performance.now();
          upgrade();
          if (reduced.matches) slideTimer = window.setInterval(request, 15010);
        } else startMove(900);
        request();
      },
    ),

    watch(
      () => s.moonFocus,
      () => {
        transition = null;
        request();
      },
    ),

    watch(
      () => s.showMoonOrbit,
      (visible) => {
        if (s.mode !== "Globe") return;
        s.moonFocus = false;
        if (visible) {
          const distance = 200 / Math.min(1, camera.aspect);
          geoPosition.set(0.25, 1, 0.72).setLength(distance);
          startMove(1600);
        } else home();
      },
    ),

    watch(
      () => s.shells,
      (key) => {
        if (s.mode !== "Globe") return;
        s.moonFocus = false;
        if (key !== "Off") {
          geoPosition.setLength((3.5 * (1 + heights[key] / R)) / Math.min(camera.aspect, 1));
          startMove(900);
        } else home();
      },
    ),

    watch(
      () => s.footprint,
      (on) => {
        if (on && s.detail) {
          s.moonFocus = false;
          geoPosition.fromArray(s.detail.p).setLength(3.3 / Math.min(1, camera.aspect));
          startMove(800);
        }
      },
    ),

    watch(
      () => s.zoomToken,
      (v, old) => {
        if (isRide || s.moonFocus || s.polarFocus || s.cinematic) return;
        geoPosition.setLength(T.MathUtils.clamp(geoPosition.length() * (v > old ? 0.78 : 1.28), 1.032, 780));
        rememberCenter();
        startMove(290);
      },
    ),

    watch(
      () => s.focusToken,
      () => {
        s.moonFocus = false;
        focusWanted = true;
        focus();
      },
    ),
  ];

  function dispose() {
    s.globeView = {
      direction: geoPosition.clone().normalize().toArray(),
      distance: isFitted() ? null : geoPosition.length(),
    };

    controls.removeEventListener("change", manual);
    clearInterval(slideTimer);
    effects.forEach((stop) => stop());
    controls.dispose();
  }

  return {
    resize,
    apply,
    focus,
    dispose,
    get isRide() {
      return isRide;
    },
    get transitioning() {
      return !!transition;
    },
    get tourStart() {
      return tourStart;
    },
  };
}
