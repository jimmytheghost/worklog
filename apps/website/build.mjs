import { cp, mkdir, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assets } from "./assets.mjs";

const output = fileURLToPath(new URL("./dist/", import.meta.url));
await mkdir(output, { recursive: true });
for (const name of assets) {
  await cp(new URL(`./src/${name}`, import.meta.url), join(output, name));
}

// Only prune generated static files. Leave local feed snapshots and directories alone.
for (const entry of await readdir(output, { withFileTypes: true })) {
  if (!entry.isFile() || assets.has(entry.name)) continue;
  if (/\.(css|html|jpg|js|png|svg|woff2)$/.test(entry.name) || entry.name === "roboto-mono-license.txt") {
    await unlink(join(output, entry.name));
  }
}
