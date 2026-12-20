import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const root = "domains/jacob-alspaw.com/public_html/noradtrack";
const header = "OBJECT_NAME,OBJECT_ID,EPOCH,NORAD_CAT_ID,MEAN_MOTION\n";
const starter = header + "starter\n".repeat(1000);
const live = header + "fresh\n".repeat(1200);
const rules = readFileSync("hosting/htaccess.txt", "utf8");
const read = (path) => readFileSync(path, "utf8");
function write(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value, { mode: 0o700 });
}

// Run the real rsync client and server in isolated folders. Replace the SSH
// transport and HTTPS responses so tests never need network access or secrets.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "noradtrack-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const home = join(dir, "account");
  const site = join(home, root);
  const backup = join(home, ".noradtrack-backups/42-1");
  const release = join(dir, ".output/public");
  mkdirSync(site, { recursive: true });
  symlinkSync(resolve("hosting"), join(dir, "hosting"));
  const html = '<script src="/_nuxt/main.js"></script><link href="/_nuxt/main.css">buildId:"test-build"';
  for (const name of ["index.html", "200.html", "404.html"]) write(join(release, name), html);
  for (const name of ["main.js", "main.css", "predict-test.js", "propagation-test.js"])
    write(join(release, "_nuxt", name), name);
  write(join(release, "_nuxt/builds/latest.json"), '{"id":"test-build"}');
  write(join(release, "data/active.csv"), starter);
  write(join(dir, "public/data/active.csv"), starter);
  write(join(release, ".htaccess"), rules);
  write(
    join(dir, "ssh"),
    `#!/bin/bash
set -eu
[[ $1 == -F ]]
case "$3" in
  -MNf)
    grep -q 'StrictHostKeyChecking yes' "$2"
    echo connect >> "$ACCOUNT/connections"
    if [[ "$FAIL" == key ]]; then echo "Host key verification failed" >&2; exit 255; fi
    if [[ "$FAIL" == retry && $(wc -l < "$ACCOUNT/connections") -lt 2 ]]; then echo "Connection timed out" >&2; exit 255; fi
    exit 0 ;;
  noradtrack)
    shift 3
    cd "$ACCOUNT"
    if [[ "$1" == rsync ]]; then exec "$@"; fi
    exec bash -c "$*" ;;
  *) exit 98 ;;
esac
`,
  );
  write(join(dir, "sleep"), "#!/bin/bash\nexit 0\n");
  write(
    join(dir, "offline.mjs"),
    `
    import { readFileSync } from "node:fs";
    import { join } from "node:path";
    globalThis.fetch = async ({ pathname }) => {
      if (process.env.FAIL === "live") process.exit(27);
      const file = pathname === "/" ? "index.html" : pathname;
      return new Response(readFileSync(join(process.env.ACCOUNT, process.env.HOSTINGER_SITE_PATH, file)));
    };
  `,
  );
  let attempt = 0;
  function run(mode = "publish", fail = "") {
    const result = spawnSync("bash", ["hosting/deploy.sh", mode], {
      cwd: dir,
      encoding: "utf8",
      timeout: 15000,
      env: {
        PATH: dir + ":" + process.env.PATH,
        NODE_OPTIONS: "--import=./offline.mjs",
        TMPDIR: dir,
        ACCOUNT: home,
        FAIL: fail,
        HOSTINGER_HOST: "test-host",
        HOSTINGER_USER: "test-user",
        HOSTINGER_PORT: "65002",
        HOSTINGER_KEY: "test-private-key",
        HOSTINGER_KNOWN_HOSTS: "test-host-key",
        HOSTINGER_SITE_PATH: root,
        GITHUB_RUN_ID: "42",
        GITHUB_RUN_ATTEMPT: String(++attempt),
      },
    });
    if (result.error) throw result.error;
    const output = result.stdout + result.stderr;
    assert.doesNotMatch(output, /test-private-key|test-host-key/);
    assert(!readdirSync(dir).some((entry) => entry.startsWith("tmp.")));
    return { status: result.status, output };
  }
  return { run, site, home, release, backup };
}

test("refuse unsupported modes and links into a different site", (t) => {
  const { run, site, home } = fixture(t);
  assert.equal(run("delete").status, 2);
  assert(!existsSync(join(home, "connections")));
  symlinkSync(home, join(site, "data"));
  assert.notEqual(run().status, 0);
  assert(!existsSync(join(home, ".noradtrack-backups")));
});

test("the preview retries a timeout without uploading or backing up files", (t) => {
  const { run, site, home } = fixture(t);
  const result = run("check-connection", "retry");
  assert.equal(result.status, 0, result.output);
  assert.equal(read(join(home, "connections")), "connect\nconnect\n");
  assert.deepEqual(readdirSync(site), []);
  assert(!existsSync(join(home, ".noradtrack-backups")));
});

test("a host key mismatch fails immediately", (t) => {
  const { run, home } = fixture(t);
  assert.equal(run("publish", "key").status, 255);
  assert.equal(read(join(home, "connections")), "connect\n");
});

test("a fresh site gets one catalog and one block of cache rules across releases", (t) => {
  const { run, site, release } = fixture(t);
  const result = run();
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Verified the live homepage/);
  assert.equal(read(join(site, "data/active.csv")), starter);
  write(join(site, "data/active.csv"), live);
  write(join(release, "_nuxt/predict-test.js"), "updated");
  const second = run();
  assert.equal(second.status, 0, second.output);
  assert.equal(read(join(site, "data/active.csv")), live);
  assert.equal(read(join(site, "_nuxt/predict-test.js")), "updated");
  assert.equal(read(join(site, ".htaccess")).split("# BEGIN NoradTrack").length, 2);
});

test("publish preserves existing rules and files, with a private backup outside both sites", (t) => {
  const { run, site, backup, release } = fixture(t);
  write(join(site, ".htaccess"), "# custom\n" + rules);
  write(join(site, "index.html"), "old");
  write(join(site, "keep.txt"), "keep");
  write(join(site, "data/active.csv"), live);
  const result = run();
  assert.equal(result.status, 0, result.output);
  assert.equal(read(join(site, "index.html")), read(join(release, "index.html")));
  assert.equal(read(join(site, "data/active.csv")), live);
  assert.equal(read(join(site, "keep.txt")), "keep");
  assert.equal(read(join(site, ".htaccess")), "# custom\n# BEGIN NoradTrack\n" + rules + "# END NoradTrack\n");
  assert.equal(read(join(backup, "index.html")), "old");
  assert(!existsSync(join(backup, "data/active.csv")));
});

test("invalid server rule markers stop before publication", (t) => {
  const { run, site, home } = fixture(t);
  write(join(site, ".htaccess"), "# BEGIN NoradTrack\n");
  assert.notEqual(run().status, 0);
  assert(!existsSync(join(home, ".noradtrack-backups")));
});

test("failed live verification restores replaced assets, settings and homepage, leaving fresh data alone", (t) => {
  const { run, site } = fixture(t);
  for (const path of ["index.html", ".htaccess", "_nuxt/main.js"]) write(join(site, path), "original");
  write(join(site, "data/active.csv"), live);
  const result = run("publish", "live");
  assert.equal(result.status, 27, result.output);
  for (const path of ["index.html", ".htaccess", "_nuxt/main.js"]) assert.equal(read(join(site, path)), "original");
  assert.equal(read(join(site, "data/active.csv")), live);
});
