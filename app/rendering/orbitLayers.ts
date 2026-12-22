import * as T from "three";
import { frameOffsetSeconds } from "./orbitSamples";
import { createOrbitTrail } from "./orbitTrail";
import type { useTracker } from "../stores/tracker";
import { solarAngularRadius, type Sample } from "../lib/orbit";

type Tracker = ReturnType<typeof useTracker>;
const up = new T.Vector3(0, 1, 0);

export function orbitalAxes(point: Sample) {
  const r = new T.Vector3(...point.p);
  const v = new T.Vector3(...point.forward);
  const normal = r.clone().cross(v).normalize();
  const node = up.clone().cross(normal).normalize();
  return { normal, node, velocity: v.normalize(), inclination: (normal.angleTo(up) * 180) / Math.PI };
}

export function makeLayers(scene: T.Scene, s: Tracker) {
  const group = new T.Group();
  const material = (color: number, opacity: number) =>
    new T.MeshBasicMaterial({ color, opacity, side: T.DoubleSide, depthWrite: false, transparent: true });

  const trail = createOrbitTrail();
  const shadowDirection = new T.Vector3();
  const plane = new T.Group();
  const eclipse = new T.Group();

  const planeCircle = (color: number) => {
    const line = new T.LineLoop(
      new T.BufferGeometry().setFromPoints(
        Array.from(
          { length: 256 },
          (_, i) => new T.Vector3(Math.cos((i * Math.PI) / 128), 0, Math.sin((i * Math.PI) / 128)),
        ),
      ),
      new T.LineBasicMaterial({ color, transparent: true, opacity: 0.87 }),
    );
    return line;
  };

  const equator = planeCircle(0x60e4ff);
  const orbit = planeCircle(0xff94c4);
  const sheet = new T.Mesh(new T.CircleGeometry(1, 128).rotateX(-Math.PI / 2), material(0xf577b6, 0.065));
  const node = new T.Mesh(new T.SphereGeometry(0.014, 16, 12), material(0xffb4d6, 1));
  plane.add(equator, orbit, sheet, node);

  const depth = 6;
  const radiusChange = depth * Math.tan(solarAngularRadius);

  for (const outer of [true, false]) {
    const r = 1 + (outer ? radiusChange : -radiusChange);
    const cone = new T.Mesh(
      new T.CylinderGeometry(r, 1, depth, 96, 1, true),
      material(outer ? 0x8c9dfe : 0x21184b, outer ? 0.105 : 0.28),
    );
    cone.position.y = depth / 2;
    eclipse.add(cone);

    const rim = planeCircle(outer ? 0x9bcbff : 0x9674e7);
    rim.scale.setScalar(r);
    rim.position.y = depth;
    eclipse.add(rim);
  }

  const vector = new T.ArrowHelper(up, new T.Vector3(), 0.23, 0x83ffad, 0.058, 0.025);
  // ArrowHelper shares static geometry. Own our copies for per-view disposal.
  vector.line.geometry = vector.line.geometry.clone();
  vector.cone.geometry = vector.cone.geometry.clone();

  const links = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ color: 0x8ebdff, transparent: true, opacity: 0.64 }),
  );
  links.frustumCulled = false;

  const partners = new T.Points(
    new T.BufferGeometry(),
    new T.PointsMaterial({ color: 0x87cfff, size: 6, sizeAttenuation: false }),
  );
  partners.frustumCulled = false;

  group.add(plane, eclipse, vector, links, partners);
  scene.add(group, trail.line);

  function formation() {
    if (!s.layers.formation && !s.companions) return;
    partners.geometry.dispose();
    partners.geometry = new T.BufferGeometry();
    links.geometry.dispose();
    links.geometry = new T.BufferGeometry();
    s.companions = 0;
    const pt = s.detail,
      info = s.selectedInfo;
    if (!s.layers.formation || !s.data || s.data.slots || !pt || !info || s.mode !== "Globe") return;
    const launch = info.code.match(/^\d{4}-\d{3}/)?.[0];
    const family = info.name.split(/[- (]/)[0];
    const center = new T.Vector3(...pt.p);
    const members: T.Vector3[] = [];

    for (const index of s.mask) {
      const o = s.catalogue[index];
      if (!o || o.id === info.id) continue;
      if (
        !(launch && o.code.startsWith(launch)) &&
        !(
          family &&
          ["STARLINK", "ONEWEB", "NAVSTAR", "GPS", "IRIDIUM", "GALILEO"].includes(family) &&
          o.name.startsWith(family)
        )
      )
        continue;
      const p = new T.Vector3().fromArray(s.data.points, index * 3);
      if (p.lengthSq() > 0.98) members.push(p);
    }

    const points: T.Vector3[] = [];

    for (const p of members.sort((a, b) => a.distanceToSquared(center) - b.distanceToSquared(center)).slice(0, 12)) {
      const angle = center.angleTo(p);
      const axis = center.clone().cross(p).normalize();
      const at = (t: number) =>
        center
          .clone()
          .applyAxisAngle(axis, angle * t)
          .setLength(T.MathUtils.lerp(center.length(), p.length(), t));
      for (let j = 0; j < 32; j++) points.push(at(j / 32), at((j + 1) / 32));
    }

    if (points.length) {
      links.geometry.setFromPoints(points);
      partners.geometry.setFromPoints(members.slice(0, 12));
    }

    s.companions = points.length / 64;
  }

  function update(show: boolean, sun: T.Vector3) {
    group.visible = show;
    trail.line.visible = show && s.showPath && s.path.length > 1;
    if (!show) return;

    if (trail.line.visible) trail.update(s.path, s.layers.color, s.time);

    eclipse.visible = s.layers.shadow;
    if (eclipse.visible) eclipse.quaternion.setFromUnitVectors(up, shadowDirection.copy(sun).normalize().negate());

    plane.visible = s.layers.plane && !!s.detail;
    vector.visible = s.layers.velocity && !!s.detail;
    partners.visible = links.visible = s.layers.formation && !!s.companions;

    if (s.detail && (plane.visible || vector.visible)) {
      const { normal, node: ascending, velocity } = orbitalAxes(s.detail);
      const p = new T.Vector3(...s.detail.p);
      vector.position.copy(p);
      vector.setDirection(velocity);
      vector.setLength(0.041 * s.detail.speed, 0.052, 0.024);
      plane.scale.setScalar(p.length());
      orbit.quaternion.setFromUnitVectors(up, normal);
      sheet.quaternion.copy(orbit.quaternion);
      node.position.copy(ascending);
    }
  }

  return {
    update,
    formation,
    node: () => (plane.visible && group.visible ? node.position.clone().multiplyScalar(plane.scale.x) : null),
  };
}

export function drift(s: Tracker) {
  return s.data && !s.power ? frameOffsetSeconds(s.data.time, s.time, s.rate) : 0;
}
