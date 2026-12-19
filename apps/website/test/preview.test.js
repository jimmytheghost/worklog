import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assets } from "../assets.mjs";

test("rebuilding removes retired assets and preserves separate feed snapshots", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "worklog-build-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const name of ["src", "assets.mjs", "build.mjs"]) {
    await cp(new URL(`../${name}`, import.meta.url), join(cwd, name), { recursive: true });
  }
  const dist = join(cwd, "dist");
  await mkdir(dist);
  await writeFile(join(dist, "retired.js"), "obsolete");
  await writeFile(join(dist, "activity.json"), "{}");
  await promisify(execFile)(process.execPath, ["build.mjs"], { cwd });
  assert.deepEqual((await readdir(dist)).sort(), [...assets, "activity.json"].sort());
  assert.equal(await readFile(join(dist, "activity.json"), "utf8"), "{}");
});

test("isolated preview uses only local feeds and preserves missing devices", async () => {
  await promisify(execFile)(process.execPath, ["build.mjs"], { cwd: new URL("../", import.meta.url) });
  const directory = await mkdtemp(join(tmpdir(), "worklog-preview-"));
  const drafts = join(directory, "drafts.json");
  await writeFile(drafts, JSON.stringify({ "012345abcdef": "Synthetic preview name" }));
  const child = spawn(process.execPath, ["preview.mjs", "--port", "0", "--feed-dir", directory, "--project-names", drafts], {
    cwd: new URL("../", import.meta.url), stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    await writeFile(join(directory, "activity.json"), '{"schemaVersion":1,"months":[]}');
    const [output] = await once(child.stdout, "data");
    const base = output.toString().match(/http:\/\/127\.0\.0\.1:\d+\/worklog\//)?.[0];
    assert.ok(base);
    assert.match(await (await fetch(base + "project-names.js")).text(), /Synthetic preview name/);
    assert.equal((await fetch(base + "drafts.json")).status, 404);
    const published = await import("../dist/project-names.js");
    assert.ok(!Object.values(published.default).includes("Synthetic preview name"));
    const response = await fetch(base + "activity.json");
    assert.equal(response.headers.get("content-type"), "application/json");
    assert.deepEqual(await response.json(), { schemaVersion: 1, months: [] });
    assert.equal((await fetch(base + "codex-devices.json")).status, 404);
    assert.equal((await fetch(base + "activity.json", { method: "HEAD" })).status, 200);
    const page = await fetch(base);
    assert.equal(page.status, 200);
    const html = await page.text();
    const image = html.match(/property="og:image" content="([^"]+)"/)?.[1];
    assert.equal(image, "https://www.jimmyweber.com/worklog/preview-v3.jpg");
    assert.ok(html.includes(`name="twitter:image" content="${image}"`));
    const preview = await fetch(new URL(new URL(image).pathname, base));
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("content-type"), "image/jpeg");
    assert.ok(html.includes('property="og:image:type" content="image/jpeg"'));
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()),
      await readFile(new URL("../src/preview-v3.jpg", import.meta.url)));
    const font = await fetch(base + "roboto-mono-latin.woff2");
    assert.equal(font.headers.get("content-type"), "font/woff2");
    assert.equal(Buffer.from(await font.arrayBuffer()).toString("ascii", 0, 4), "wOF2");
    assert.match(await (await fetch(base + "roboto-mono-license.html")).text(), /SIL OPEN FONT LICENSE/);
    assert.equal((await fetch(base + "ledger.sqlite")).status, 404);
  } finally {
    child.kill();
    await once(child, "exit");
    await rm(directory, { recursive: true, force: true });
  }
});
