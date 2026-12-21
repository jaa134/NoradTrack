import { readFileSync, writeFileSync, copyFileSync } from "node:fs";

// Keep Nuxt's entry and its imports. Optional views and workers load when requested.
const root = ".output/public/";

for (const page of ["index.html", "200.html", "404.html"]) {
  const source = readFileSync(root + page, "utf8");
  const result = source.replace(/<link\b[^>]*>/gi, (tag) =>
    /\brel="prefetch"/i.test(tag) || (/\brel="modulepreload"/i.test(tag) && /\/(predict|propagation)-/.test(tag))
      ? ""
      : tag,
  );
  writeFileSync(root + page, result);
}

copyFileSync("hosting/htaccess.txt", root + ".htaccess");
