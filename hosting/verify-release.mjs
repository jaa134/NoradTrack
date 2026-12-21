import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const release = resolve(process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".output/public");
const read = (file) => readFileSync(join(release, file));
const pages = ["index.html", "200.html", "404.html"];

const branding = [
  "orbit.svg",
  "favicon.svg",
  "favicon.ico",
  "icons/favicon-16x16.png",
  "icons/favicon-32x32.png",
  "apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "site.webmanifest",
  "social-card.jpg",
];

const allowed = new Set([...pages, ...branding, ".htaccess", "data/active.csv"]);
const files = new Set();

for (const entry of readdirSync(release, { recursive: true, withFileTypes: true })) {
  const path = relative(release, join(entry.parentPath, entry.name)).replaceAll("\\", "/");

  assert(
    !entry.isSymbolicLink() && (path === ".htaccess" || !entry.name.startsWith(".")),
    `Unsafe release path ${path}`,
  );

  if (entry.isDirectory()) continue;
  // The archive includes hidden files for .htaccess. Only ship the static site.
  const asset = /^(?:_nuxt\/[\w/-]+[\w.-]*\.(?:js|css|json|woff2)|textures\/[\w/-]+\.webp)$/;
  assert(entry.isFile() && (asset.test(path) || allowed.has(path)), `Unexpected release file ${path}`);
  assert(statSync(join(release, path)).size, `Empty release file ${path}`);
  files.add(path);
}

for (const path of new Set([...allowed, ...readdirSync("public", { recursive: true })])) {
  if (statSync(join("public", path), { throwIfNoEntry: false })?.isDirectory()) continue;
  assert(files.has(path.replaceAll("\\", "/")), `Missing release file ${path}`);
}

assert(read(".htaccess").equals(readFileSync("hosting/htaccess.txt")), "Missing or modified .htaccess rules");
const catalog = "data/active.csv";
const header = read(catalog).toString().split(/\r?\n/, 1)[0];

assert(
  header.startsWith("OBJECT_NAME,OBJECT_ID,EPOCH,") && header.includes(",NORAD_CAT_ID,"),
  "Invalid catalog header",
);

const home = read("index.html").toString();
const { id } = JSON.parse(read("_nuxt/builds/latest.json"));
assert(id && home.includes(`buildId:"${id}"`), "The page and Nuxt manifest have different build IDs");
const assets = [home.match(/src="\/(_nuxt\/[\w.-]+\.js)"/)?.[1], home.match(/href="\/(_nuxt\/[\w.-]+\.css)"/)?.[1]];

for (const worker of ["predict", "propagation"]) {
  const name = [...files].find((path) => path.startsWith(`_nuxt/${worker}-`) && path.endsWith(".js"));
  assert(name, `Missing ${worker} worker`);
  assets.push(name);
}

for (const path of assets) assert(files.has(path), `Missing entry asset or worker ${path ?? ""}`);
console.log(`Verified ${files.size} files for Nuxt build ${id}.`);

async function download(path) {
  const url = new URL(path, "https://noradtrack.jacob-alspaw.com/");
  url.searchParams.set("release", id);
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  assert(response.ok, `${url.pathname} returned HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function verifyLive() {
  const html = (await download("/")).toString();
  assert(html.includes(id) && html.includes(assets[0]), "The live homepage does not match this release");

  await Promise.all(
    [...assets, "site.webmanifest", "apple-touch-icon.png", "social-card.jpg"].map(async (path) => {
      assert((await download(path)).equals(read(path)), `The live file differs from the release at ${path}`);
    }),
  );

  // The scheduled updater may already have replaced our starter catalog.
  const csv = (await download(catalog)).toString().trim().split(/\r?\n/);
  assert(csv[0] === header && csv.length > 1000, "The live catalog is missing or incomplete");
}

if (process.argv.includes("--live")) {
  const deadline = Date.now() + 180_000;

  for (;;) {
    try {
      await verifyLive();
      console.log("Verified the live homepage, entry files, workers and catalog.");
      break;
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      console.warn(`Live check failed (${error.message}). Retrying in 10 seconds.`);
      await wait(10000);
    }
  }
}
