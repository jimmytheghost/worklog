import { afterEach, expect, it, vi } from "vitest";
import { ServiceEventHub } from "../src/events.js";
import { publishAfterSync } from "../src/website-publisher.js";

afterEach(() => { vi.useRealTimers(); });

it("publishes only successful or partial observations and coalesces simultaneous collectors", async () => {
  vi.useFakeTimers();
  const hub = new ServiceEventHub(), publish = vi.fn(async () => {});
  const close = publishAfterSync(hub, publish, vi.fn());
  const emit = (status: string) => hub.publish({ event: "github-sync", data: { status } });
  emit("running"); emit("failed");
  await vi.advanceTimersByTimeAsync(2000);
  expect(publish).not.toHaveBeenCalled();
  emit("partial"); emit("succeeded");
  await vi.advanceTimersByTimeAsync(2000);
  expect(publish).toHaveBeenCalledTimes(1);
  emit("succeeded"); close(); emit("partial");
  await vi.advanceTimersByTimeAsync(10000);
  expect(publish).toHaveBeenCalledTimes(1);
});

it("keeps one writer and publishes changes received during a slow run", async () => {
  vi.useFakeTimers();
  const hub = new ServiceEventHub();
  let finish!: () => void;
  const publish = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const close = publishAfterSync(hub, publish, vi.fn());
  const emit = () => hub.publish({ event: "codex-sync", data: { status: "partial" } });
  emit();
  await vi.advanceTimersByTimeAsync(2000);
  emit(); emit();
  await vi.advanceTimersByTimeAsync(3000);
  expect(publish).toHaveBeenCalledTimes(1);
  finish();
  await vi.advanceTimersByTimeAsync(2000);
  expect(publish).toHaveBeenCalledTimes(2);
  finish(); close();
});

it("bounds retries while offline and resumes on a new source observation", async () => {
  vi.useFakeTimers();
  const hub = new ServiceEventHub(), onFailure = vi.fn();
  const publish = vi.fn(async () => { throw new Error("offline"); });
  const close = publishAfterSync(hub, publish, onFailure);
  const emit = () => hub.publish({ event: "codex-account-sync", data: { status: "succeeded" } });
  emit();
  await vi.advanceTimersByTimeAsync(180000);
  expect(onFailure).toHaveBeenCalledTimes(3);
  emit();
  await vi.advanceTimersByTimeAsync(2000);
  expect(publish).toHaveBeenCalledTimes(4);
  close();
});
