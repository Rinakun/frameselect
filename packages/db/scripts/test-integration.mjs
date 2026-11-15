import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// Always create a disposable database; never consume a developer's DATABASE_URL.
const require = createRequire(import.meta.url);
const cwd = fileURLToPath(new URL("../", import.meta.url));
const windowsDocker = `${process.env.LOCALAPPDATA}/Programs/DockerDesktop/resources/bin/docker.exe`;
const docker = process.platform === "win32" && existsSync(windowsDocker) ? windowsDocker : "docker";
const name = "frameselect-it-pg";
const password = randomBytes(24).toString("hex");
const ownerUrl = `postgresql://frameselect_owner:${password}@127.0.0.1:5433/frameselect`;
const appUrl = `postgresql://frameselect_app:${password}@127.0.0.1:5433/frameselect`;
const env = { ...process.env, MIGRATION_DATABASE_URL: ownerUrl, DATABASE_URL: appUrl,
  DATABASE_MAX_CONNECTIONS: "8", FRAMESELECT_INTEGRATION: "disposable-postgres-18" };
let started = false;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (exit ${result.status})`);
  return result;
}
function cleanup() {
  if (started) {
    started = false;
    run(docker, ["stop", "--time", "5", name]);
  }
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { cleanup(); process.exit(signal === "SIGINT" ? 130 : 143); });
}

try {
  // A name/port conflict fails without touching the existing container.
  run(docker, ["run", "--rm", "--detach", "--name", name,
    "--publish", "127.0.0.1:5433:5432", "--memory", "512m",
    "--env", "POSTGRES_USER=frameselect_owner", "--env", `POSTGRES_PASSWORD=${password}`,
    "--env", `FRAMESELECT_APP_PASSWORD=${password}`, "postgres:18-bookworm"]);
  started = true;
  const deadline = Date.now() + 60_000;
  for (;;) {
    const probe = new pg.Client({ connectionString: ownerUrl.replace(/\/frameselect$/, "/postgres"), connectionTimeoutMillis: 1000 });
    try { await probe.connect(); await probe.query("select 1"); break; }
    catch (error) { if (Date.now() >= deadline) throw error; }
    finally { await probe.end(); }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  // Execute the production role bootstrap, normalizing Windows checkout line endings.
  const bootstrap = readFileSync(new URL("../../../infra/postgres/00-create-runtime-role.sh", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  run(docker, ["exec", "--interactive", name, "bash", "-s"], { input: bootstrap, stdio: ["pipe", "inherit", "inherit"] });
  run(process.execPath, [require.resolve("tsx/cli"), "src/migrate.ts"]);
  run(process.execPath, [join(dirname(require.resolve("vitest/package.json")), "vitest.mjs"), "run", "--config", "vitest.integration.config.ts"]);
} catch (error) {
  console.error(error instanceof Error ? error.message.replaceAll(password, "[redacted]") : "Integration runner failed");
  process.exitCode = 1;
} finally {
  cleanup();
}
