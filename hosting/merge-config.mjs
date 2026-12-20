import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [, , current, output] = process.argv;
const original = existsSync(current) ? readFileSync(current, "utf8") : "";
const rules = readFileSync(".output/public/.htaccess", "utf8").trim();
const start = "# BEGIN NoradTrack";
const end = "# END NoradTrack";
const block = [start, rules, end].join("\n");
const config = original.replaceAll("\r\n", "\n");
const lines = config.split("\n");
const first = lines.indexOf(start);
const last = lines.indexOf(end);
if (first === -1 && last === -1) {
  // Adopt the unmarked rules from a previous manual upload if present.
  const updated = config.includes(rules)
    ? config.replace(rules, () => block)
    : [config.trimEnd(), block].filter(Boolean).join("\n\n") + "\n";
  writeFileSync(output, updated);
} else {
  if (first < 0 || last <= first || lines.lastIndexOf(start) !== first || lines.lastIndexOf(end) !== last) {
    throw new Error("Review the NoradTrack markers in the existing .htaccess before publishing.");
  }
  lines.splice(first, last - first + 1, block);
  writeFileSync(output, lines.join("\n"));
}
