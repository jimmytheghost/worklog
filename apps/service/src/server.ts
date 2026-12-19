import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { CodexAccountCollector, CodexCollector } from "@agent-dashboard/collector-codex";
import { GitHubCollector } from "@agent-dashboard/collector-github";
import { openStorage } from "@agent-dashboard/storage";

import { localSunoStore } from "./suno.js";
import { buildApp } from "./app.js";
import { installedPublisher } from "./website-publisher.js";
import { DEFAULT_DATABASE_PATH, readConfig } from "./config.js";
import { readGitHubAuthorIdentities } from "./github-identities.js";

async function start(): Promise<void> {
  const config = readConfig();
  const authorIdentities = readGitHubAuthorIdentities(config.githubIdentitiesPath);
  if (config.databasePath !== ":memory:") {
    mkdirSync(dirname(config.databasePath), { recursive: true, mode: 0o700 });
  }
  const storage = openStorage({
    filename: config.databasePath,
    migrationsFolder: config.migrationsPath,
  });
  let publish;
  const installed = config.databasePath === DEFAULT_DATABASE_PATH && config.port === 4317 && config.host === "127.0.0.1";
  if (installed) {
    try {
      publish = installedPublisher();
    } catch {
      console.warn("Website publisher configuration is invalid. Local collection will continue.");
    }
  }
  const app = buildApp({
    ...(installed ? { sunoStore: localSunoStore(join(dirname(config.databasePath), "suno-credits.json")) } : {}),
    ...(publish ? { publish, primaryPublisher: publish.primary } : {}),
    logger: { level: config.logLevel },
    sseHeartbeatMs: config.sseHeartbeatMs,
    storage,
    githubCollector: new GitHubCollector({ authorIdentities }),
    githubSyncOnStart: config.githubSyncOnStart,
    githubSyncIntervalMs: config.githubSyncIntervalMs,
    codexCollector: new CodexCollector(),
    codexAccountCollector: new CodexAccountCollector(),
    codexSyncOnStart: config.codexSyncOnStart,
    sunoSyncIntervalMs: config.sunoSyncIntervalMs,
    codexSyncIntervalMs: config.codexSyncIntervalMs,
    fixtureMode: false,
    timeZone: config.timeZone,
  });

  const shutdown = async (signal: NodeJS.Signals) => {
    app.log.info({ signal }, "shutting down local service");
    await app.close();
    storage.close();
    process.exitCode = 0;
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    app.log.error(error, "failed to start local service");
    process.exitCode = 1;
    await app.close();
    storage.close();
  }
}

void start();
