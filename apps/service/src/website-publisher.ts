import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { ServiceEventHub } from "./events.js";

const settings = z.object({
  host: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  directory: z.string().regex(/^\/[^\r\n\0]+$/),
  device: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
}).strict();

// A normal installation has no publisher config. Only a deliberately enrolled
// service uses this path, never a dev service on a different port or ledger.
export function installedPublisher(directory = join(homedir(), ".agent-dashboard", "website-publisher")) {
  const file = join(directory, "config.json");
  if (!existsSync(file)) return undefined;
  const config = settings.parse(JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")));
  const args = [join(directory, "publish-activity.py"), config.host, config.directory];
  if (config.device) args.push("--device", config.device);
  const publish = () => new Promise<void>((resolve, reject) => {
    execFile(process.platform === "win32" ? "python.exe" : "/usr/bin/python3", args,
      { windowsHide: true, timeout: 90_000, maxBuffer: 128_000 },
      error => error ? reject(new Error("Publication unavailable")) : resolve());
  });
  return Object.assign(publish, { primary: !config.device });
}

export function publishAfterSync(events: ServiceEventHub, publish: () => Promise<void>, onFailure: () => void) {
  let timer: NodeJS.Timeout | undefined;
  let pending = false;
  let running = false;
  let closed = false;
  let failures = 0;
  const queue = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => { void flush(); }, delay);
    timer.unref();
  };
  const flush = async () => {
    if (!pending || closed || running) return;
    pending = false;
    running = true;
    try {
      await publish();
      failures = 0;
    } catch {
      onFailure();
      failures++;
      // Short, bounded retries for a network that has not reconnected on wake.
      // Further attempts come from the next successful collector event.
      if (failures <= 2) pending = true;
    } finally {
      running = false;
      if (pending && !closed) queue(failures ? 15_000 * Math.min(4, failures) : 1800);
    }
  };
  const unsubscribe = events.subscribe(({ data }) => {
    if (data.status !== "succeeded" && data.status !== "partial") return;
    pending = true;
    if (!running) queue(1800);
  });
  return () => {
    closed = true;
    unsubscribe();
    clearTimeout(timer);
  };
}
