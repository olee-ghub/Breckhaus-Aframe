import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const DOCUMENTS = [
  ["samples/summit-county/str-rules.md", "str-rules.md"],
  ["samples/summit-county/lodging-tax.md", "lodging-tax.md"],
  ["samples/summit-county/events.md", "events.md"],
];

export function loadSamplesFromDisk() {
  const documents = DOCUMENTS.map(([path, name]) => ({
    name,
    text: readFileSync(join(root, path), "utf8"),
  }));
  const competitors = JSON.parse(
    readFileSync(join(root, "samples/competitors/summit-sample-set.json"), "utf8"),
  );
  return { documents, competitors };
}
