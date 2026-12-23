import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { readRelease, verifyLive } from "./verify-live.mjs";

const live = process.argv.includes("--live");
const release = resolve(process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".output/public");
const read = (path) => readFileSync(join(release, path));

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

const allowed = new Set([...pages, ...branding, "release.json", ".htaccess", "data/active.csv"]);

const assetPatterns = [
  /^_nuxt\/[\w/-]+[\w.-]*\.(?:js|css|json|woff2)$/,
  /^textures\/[\w/-]+\.webp$/,
  /^models\/[\w-]+-(?:compact|standard|high)\.glb$/,
];

const files = new Set();

for (const entry of readdirSync(release, { recursive: true, withFileTypes: true })) {
  const path = relative(release, join(entry.parentPath, entry.name)).replaceAll("\\", "/");

  assert(
    !entry.isSymbolicLink() && (path === ".htaccess" || !entry.name.startsWith(".")),
    `Unsafe release path ${path}`,
  );

  if (entry.isDirectory()) continue;

  // The archive includes hidden files for .htaccess. Only ship the static site.
  const approved = allowed.has(path) || assetPatterns.some((pattern) => pattern.test(path));
  assert(entry.isFile() && approved, `Unexpected release file ${path}`);
  assert(statSync(join(release, path)).size, `Empty release file ${path}`);
  files.add(path);
}

const required = [...allowed];

// A manual live check can target a release older than the source checkout.
if (!live) {
  for (const path of readdirSync("public", { recursive: true })) {
    if (statSync(join("public", path)).isFile()) required.push(path.replaceAll("\\", "/"));
  }
}

for (const path of required) {
  assert(files.has(path), `Missing release file ${path}`);
}

assert(read(".htaccess").equals(readFileSync("hosting/htaccess.txt")), "Missing or modified .htaccess rules");

const catalog = "data/active.csv";
const header = read(catalog).toString().split(/\r?\n/, 1)[0];

assert(
  header.startsWith("OBJECT_NAME,OBJECT_ID,EPOCH,") && header.includes(",NORAD_CAT_ID,"),
  "Invalid catalog header",
);

readRelease(read, process.env.RELEASE_SOURCE);

const home = read("index.html").toString();
const { id } = JSON.parse(read("_nuxt/builds/latest.json"));

assert(id && home.includes(`buildId:"${id}"`), "The page and Nuxt manifest have different build IDs");

const assets = [home.match(/src="\/(_nuxt\/[\w.-]+\.js)"/)?.[1], home.match(/href="\/(_nuxt\/[\w.-]+\.css)"/)?.[1]];

for (const worker of ["predict", "propagation"]) {
  const name = [...files].find((path) => path.startsWith(`_nuxt/${worker}-`) && path.endsWith(".js"));
  assert(name, `Missing ${worker} worker`);
  assets.push(name);
}

for (const path of assets) {
  assert(files.has(path), `Missing entry asset or worker ${path ?? ""}`);
}

console.log(`Verified ${files.size} files for Nuxt build ${id}.`);

if (live) {
  await verifyLive({
    site: process.env.HOSTINGER_URL || "https://noradtrack.jacob-alspaw.com/",
    read,
    assets: [
      ...assets,
      "site.webmanifest",
      "apple-touch-icon.png",
      "social-card.jpg",
      {
        path: catalog,
        // The scheduled updater can replace the starter catalog after deployment.
        validate(body) {
          const csv = body.toString().trim().split(/\r?\n/);
          assert(csv[0] === header && csv.length > 1000, "The live catalog is missing or incomplete");
        },
      },
    ],
  });
}
