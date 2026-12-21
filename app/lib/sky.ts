import { GeoMoon, MoonPhase, Rotation_EQJ_EQD, KM_PER_AU } from "astronomy-engine";
import { gstime } from "satellite.js";
import { Matrix4, Vector3 } from "three";
import catalog from "../assets/data/stars.json";
import { normal, rad, R, sunAt, type Place } from "./orbit";
import { wrap } from "./horizon";

export function equatorial(ra: number, dec: number) {
  const r = Math.cos(dec * rad);
  return new Vector3(r * Math.cos(ra * rad), Math.sin(dec * rad), -r * Math.sin(ra * rad));
}

export const stars = (catalog.stars as [number, number, number, number, string][]).map(([ra, dec, mag, bv, name]) => ({
  p: equatorial(ra, dec),
  mag,
  name,
  color: bv > 1 ? "#ffdbb4" : bv < 0.1 ? "#b8d9ff" : "#edf3ff",
}));

const constellations = (catalog.lines as [string, [number, number][][]][]).map(([name, lines]) => ({
  name,
  lines: lines.map((line) => line.map(([ra, dec]) => equatorial(ra, dec))),
}));

// Three coordinates are (X, Z, -Y). Rotate J2000 axes to date and then to Earth-fixed axes.
export function skyRotation(time: number) {
  const date = new Date(time);
  const [a, b, c] = Rotation_EQJ_EQD(date).rot as [number[], number[], number[]];
  const precess = new Matrix4().makeBasis(
    ...([a, c, b].map((v, i) => new Vector3(v[0]!, v[2]!, -v[1]!).multiplyScalar(i === 2 ? -1 : 1)) as [
      Vector3,
      Vector3,
      Vector3,
    ]),
  );
  return new Matrix4().makeRotationY(-gstime(date)).multiply(precess);
}

export function moonJ2000(t: number) {
  const p = GeoMoon(new Date(t));
  return new Vector3(p.x, p.z, -p.y).multiplyScalar(KM_PER_AU / R);
}

let lastMoon: { minute: number; pos: Vector3; lit: number; name: string } | undefined;

export function moonAt(t: number) {
  const minute = Math.floor(t / 60000);
  if (lastMoon?.minute === minute) return lastMoon;
  const phase = MoonPhase(new Date(t));
  const name = [
    "New Moon",
    "Waxing crescent",
    "First quarter",
    "Waxing gibbous",
    "Full Moon",
    "Waning gibbous",
    "Last quarter",
    "Waning crescent",
  ][Math.round(phase / 45) % 8]!;
  return (lastMoon = { minute, pos: moonJ2000(t), lit: (1 - Math.cos(phase * rad)) / 2, name });
}

export function localAxes(place: Place) {
  const up = new Vector3(...normal(place));
  const east = new Vector3(-Math.sin(place.lon * rad), 0, -Math.cos(place.lon * rad));
  const north = up.clone().cross(east);
  return new Matrix4().makeBasis(east, north, up).transpose();
}

export function direction(az: number, el: number) {
  const h = Math.cos(el * rad);
  return new Vector3(h * Math.sin(az * rad), h * Math.cos(az * rad), Math.sin(el * rad));
}

export function angles(p: Vector3) {
  return { az: wrap(Math.atan2(p.x, p.y) / rad), el: Math.atan2(p.z, Math.hypot(p.x, p.y)) / rad };
}

type Landmark = ReturnType<typeof angles> & { v: Vector3 };

function landmark(v: Vector3): Landmark {
  return { ...angles(v), v };
}

export function skyFor(place: Place, t: number) {
  const axes = localAxes(place);
  const rotation = axes.clone().multiply(skyRotation(t));
  const project = (p: Vector3) => landmark(p.clone().applyMatrix4(rotation));

  const lunar = moonAt(t);
  const moon = landmark(
    lunar.pos
      .clone()
      .applyMatrix4(rotation)
      .sub(new Vector3(0, 0, 1))
      .normalize(),
  );
  const sun = landmark(new Vector3(...sunAt(t)).applyMatrix4(axes));

  return {
    stars: stars.map((star) => ({ ...project(star.p), star })),
    lines: constellations.map((c) => ({ name: c.name, lines: c.lines.map((line) => line.map(project)) })),
    moon,
    sun,
    lunar,
  };
}

export function skyCache() {
  let key = "",
    frame: ReturnType<typeof skyFor>;

  return (place: Place, t: number) => {
    const k = [place.lat, place.lon, Math.floor(t / 5000)].join("/");

    if (k !== key) {
      key = k;
      frame = skyFor(place, t);
    }

    return frame;
  };
}

export type XY = [number, number];

export function paintSky(
  ctx: CanvasRenderingContext2D,
  sky: ReturnType<typeof skyFor>,
  project: (p: Landmark) => XY | null,
  width: number,
  height: number,
  lines: boolean,
  showStars: boolean,
  finder = false,
  reserved: XY[] = [],
) {
  ctx.save();
  const onScreen = (p: XY | null): p is XY => !!p && p[0] > 0 && p[1] > 0 && p[0] < width && p[1] < height;
  const occupied: XY[] = [...reserved];

  function label(text: string, x: number, y: number, color: string) {
    if (occupied.some(([u, v]) => Math.abs(x - u) < 90 && Math.abs(y - v) < 17)) return;
    occupied.push([x, y]);
    ctx.font = "500 11px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.shadowColor = "#020817";
    ctx.shadowBlur = 4;
    ctx.fillText(text, x, y);
    ctx.shadowBlur = 0;
  }

  if (showStars && lines) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = finder ? "#8dbdf392" : "#8dbdf347";

    for (const c of sky.lines) {
      let count = 0,
        x = 0,
        y = 0;
      ctx.beginPath();

      for (const line of c.lines) {
        let prev: XY | null = null;

        for (const v of line) {
          const p = v.el >= 0 ? project(v) : null;

          if (p && prev && Math.abs(prev[0] - p[0]) < width * 0.5) {
            ctx.moveTo(...prev);
            ctx.lineTo(...p);
          }

          if (onScreen(p)) {
            count++;
            x += p[0];
            y += p[1];
          }

          prev = p;
        }
      }

      ctx.stroke();
      if (count >= (finder ? 4 : height < 520 ? 10 : 6)) label(c.name, x / count, y / count, "#a3bbdaab");
    }
  }

  if (showStars)
    for (const p of sky.stars) {
      if (p.el < 0 || p.star.mag > (finder ? 4.4 : 5.8)) continue;
      const xy = project(p);
      if (!onScreen(xy)) continue;
      const [x, y] = xy;
      const bright = Math.max(0.09, 1 - p.star.mag / 6.8);
      ctx.globalAlpha = bright * (finder ? 0.95 : 0.87);
      ctx.fillStyle = p.star.color;
      ctx.beginPath();
      ctx.arc(x, y, 0.35 + bright * bright * 1.25, 0, 2 * Math.PI);
      ctx.fill();

      if (p.star.name) {
        ctx.globalAlpha = 0.92;
        label(p.star.name, x, y + 12, p.star.color);
      }
    }

  ctx.globalAlpha = 1;

  for (const p of [sky.sun, sky.moon]) {
    if (p.el < 0) continue;
    const xy = project(p);
    if (!onScreen(xy)) continue;
    const [x, y] = xy;
    const isSun = p === sky.sun;
    const r = isSun ? 10 : 9;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
    glow.addColorStop(0, isSun ? "#ffd794bc" : "#bddaff55");
    glow.addColorStop(1, "#00000000");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 4 * r, y - 4 * r, 8 * r, 8 * r);
    ctx.fillStyle = isSun ? "#fff3cc" : "#36445b";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();

    if (!isSun) {
      ctx.fillStyle = "#eef2f7";
      const toSun = sky.sun.v.clone().addScaledVector(p.v, -sky.sun.v.dot(p.v));
      const litSide = project(landmark(p.v.clone().addScaledVector(toSun, 0.002).normalize()));
      ctx.save();
      ctx.translate(x, y);
      if (litSide) ctx.rotate(Math.atan2(litSide[1] - y, litSide[0] - x));

      for (let i = -r; i < r; i++) {
        const edge = Math.sqrt(r * r - (i + 0.5) ** 2);
        ctx.fillRect(edge, i, -2 * edge * sky.lunar.lit, 1);
      }

      ctx.restore();
    }

    label(isSun ? "Sun" : "Moon · " + Math.round(sky.lunar.lit * 100) + "%", x, y + 20, "#fff");
  }

  ctx.restore();
}
