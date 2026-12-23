import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const rules = readFileSync("hosting/htaccess.txt", "utf8");
const header = "OBJECT_NAME,OBJECT_ID,EPOCH,NORAD_CAT_ID,MEAN_MOTION\n";

function write(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

// Exercise the real publisher against a local bare remote, including the first
// release where production doesn't exist yet. Never contact GitHub or Hostinger.
function checkout(t, liveCatalog) {
  const dir = mkdtempSync(join(tmpdir(), "noradtrack-release-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const remote = join(dir, "remote.git");
  const cwd = join(dir, "source");
  const release = join(cwd, ".output/public");
  const output = join(dir, "outputs");

  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
    GITHUB_OUTPUT: output,
    LIVE_CATALOG_URL: liveCatalog ? pathToFileURL(liveCatalog).href : "",
  };

  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  mkdirSync(cwd);
  git("init", "-q", "--bare", "-b", "main", remote);
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", "file://" + remote);

  cpSync("hosting", join(cwd, "hosting"), { recursive: true });
  write(join(cwd, ".gitignore"), ".output/\n");
  write(join(cwd, "package.json"), "{}");

  const html = '<script src="/_nuxt/main.js"></script><link href="/_nuxt/main.css">buildId:"build1"';
  const files = {
    ".htaccess": rules,
    "index.html": html,
    "404.html": html,
    "200.html": html,
    "orbit.svg": "mark",
    "favicon.svg": "tab icon",

    "favicon.ico": "legacy tab icon",
    "icons/favicon-16x16.png": "small tab icon",
    "icons/favicon-32x32.png": "large tab icon",
    "apple-touch-icon.png": "apple icon",
    "icons/icon-192.png": "small app icon",
    "icons/icon-512.png": "large app icon",
    "icons/icon-maskable-512.png": "maskable app icon",
    "site.webmanifest": "manifest",
    "social-card.jpg": "link preview",

    "data/active.csv": header + "starter\n".repeat(1000),
    "_nuxt/builds/latest.json": '{"id":"build1"}',
    "_nuxt/main.js": "console.log(1)",
    "_nuxt/main.css": "body{}",
    "_nuxt/propagation-test.js": "position",
    "_nuxt/predict-test.js": "forecast",
    "textures/earth-1024.webp": "imagery",
    "models/iss-compact.glb": "spacecraft",
  };

  for (const [file, body] of Object.entries(files)) {
    write(join(release, file), body);

    if (/^(data|textures|models)\//.test(file)) write(join(cwd, "public", file), body);
  }

  git("add", ".");
  git("commit", "-qm", "Source");
  git("push", "-q", "origin", "HEAD:main");

  files["release.json"] = JSON.stringify({ commit: git("rev-parse", "HEAD"), builtAt: new Date().toISOString() });
  write(join(release, "release.json"), files["release.json"]);

  const publish = (sha = git("rev-parse", "HEAD")) => {
    rmSync(output, { force: true });

    return spawnSync("bash", ["hosting/publish-production.sh"], {
      cwd,
      env: { ...env, GITHUB_SHA: sha },
      encoding: "utf8",
      timeout: 15000,
    });
  };

  const production = (...args) => git("--git-dir", remote, ...args, "production");

  return { git, publish, production, files, release, output, remote };
}

test("production starts with only the verified static files and no source history", (t) => {
  const { git, publish, production, files, output, remote } = checkout(t);
  const source = git("rev-parse", "HEAD");
  const result = publish();

  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(output, "utf8").trim(), "production_sha=" + production("rev-parse"));
  assert.deepEqual(production("ls-tree", "-r", "--name-only").split("\n"), Object.keys(files).sort());
  assert.equal(production("log", "-1", "--format=%P"), "");
  assert.match(production("log", "-1", "--format=%B"), new RegExp(source));
  assert.equal(git("--git-dir", remote, "show", "production:.htaccess"), rules.trim());
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(git("rev-parse", "HEAD"), source);
});

test("a repeat is a no-op and a new release appends history and drops obsolete chunks", (t) => {
  const { publish, production, release, output } = checkout(t);
  const chunk = join(release, "_nuxt/old.js");
  write(chunk, "old");
  assert.equal(publish().status, 0);
  const first = production("rev-parse");
  assert.equal(publish().status, 0);
  assert.equal(readFileSync(output, "utf8").trim(), "production_sha=" + production("rev-parse"));
  assert.equal(production("rev-parse"), first);
  rmSync(chunk);
  const result = publish();

  assert.equal(result.status, 0, result.stderr);
  assert.equal(production("log", "-1", "--format=%P"), first);
  assert(!production("ls-tree", "-r", "--name-only").includes("old.js"));
  assert.equal(readFileSync(output, "utf8").trim(), "production_sha=" + production("rev-parse"));
});

test("a deployment carries forward newer validated orbits between scheduled updates", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "noradtrack-feed-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const live = join(dir, "live.csv");
  const { git, publish, remote, release } = checkout(t, live);
  const [columns, row] = readFileSync("tests/fixtures/denver.csv", "utf8").trim().split(/\r?\n/);
  const records = Array.from({ length: 1200 }, (_, i) => row.replace("48274", String(100000 + i)));
  const seed = [columns, ...records].join("\n");
  const updated = seed.replaceAll("2026-12-19", "2026-12-20");

  const deploy = (expected) => {
    // Each CI run starts from a fresh artifact containing the old bundled CSV.
    write(join(release, "data/active.csv"), seed);
    const result = publish();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const published = git("--git-dir", remote, "show", "production:data/active.csv");
    assert.ok(published === expected, result.stdout + result.stderr);
  };

  write(live, updated);
  deploy(seed); // No site is connected on first publication.
  deploy(updated);

  for (const candidate of [
    updated.replaceAll("T06:", "T05:"),
    updated.replaceAll("2026-12-20", "2026-12-21").split("\n").slice(0, 1001).join("\n"),
    updated.replace("100001", "100000"),
    "<html>Service unavailable</html>",
    "",
  ]) {
    write(live, candidate);
    deploy(updated);
  }

  rmSync(live);
  deploy(updated);
});

test("a mismatched checkout or outdated main cannot publish", (t) => {
  const { git, publish, production } = checkout(t);
  assert.equal(publish().status, 0);
  const previous = production("rev-parse");

  assert.match(publish("wrong").stderr, /differs from the tested commit/);
  git("commit", "-qm", "Newer source", "--allow-empty");
  git("push", "-q", "origin", "HEAD:main");
  git("checkout", "-q", "--detach", "HEAD~");
  assert.match(publish().stderr, /newer commit/);
  assert.equal(production("rev-parse"), previous);
});

test("an existing source branch is never replaced with a static build", (t) => {
  const { git, publish, production } = checkout(t);
  git("push", "-q", "origin", "HEAD:production");
  assert.match(publish().stderr, /contains source code/);
  assert.equal(production("rev-parse"), git("rev-parse", "HEAD"));
});

test("server secrets, altered rules, symlinks and incomplete releases fail before publication", (t) => {
  const { publish, release, production } = checkout(t);
  assert.equal(publish().status, 0);
  const first = production("rev-parse");

  for (const file of [
    ".env",
    "_nuxt/.hidden/file.js",
    "update-catalog.php",
    ".htaccess",
    "icons/unlisted.png",
    "models/source.fbx",
    "models/source.glb",
  ]) {
    write(join(release, file), "unapproved");
    assert.notEqual(publish().status, 0);
    rmSync(join(release, file.startsWith("_nuxt/") ? "_nuxt/.hidden" : file), { recursive: true });
  }

  write(join(release, ".htaccess"), rules);
  const link = join(release, "textures/linked.webp");
  symlinkSync("earth-1024.webp", link);
  assert.notEqual(publish().status, 0);
  rmSync(link);

  for (const file of [
    "data/active.csv",
    "site.webmanifest",
    "icons/icon-maskable-512.png",
    "social-card.jpg",
    "_nuxt/predict-test.js",
    "_nuxt/propagation-test.js",
    "_nuxt/main.js",
    "textures/earth-1024.webp",
    "models/iss-compact.glb",
  ]) {
    const path = join(release, file);
    const original = readFileSync(path);
    rmSync(path);
    assert.notEqual(publish().status, 0);
    write(path, original);
  }

  assert.equal(production("rev-parse"), first);
});

test("the publisher refuses a different build even when the checkout is current", (t) => {
  const { publish, release } = checkout(t);
  const other = { commit: "a".repeat(40), builtAt: new Date().toISOString() };

  writeFileSync(join(release, "release.json"), JSON.stringify(other));

  const result = publish();

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /different source commit/);
});
