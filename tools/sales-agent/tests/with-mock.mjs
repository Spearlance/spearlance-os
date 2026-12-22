import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

// From any working directory: node <path>/with-mock.mjs node <integration-test.mjs>
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error("Supply an offline test command.");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const settings = {
  SALES_EVE_BEARER: randomBytes(32).toString("hex"),
  SALES_EVE_URL: "http://127.0.0.1:4359",
  SALES_EVE_MOCK: "true",
};
const server = spawn("node_modules/.bin/eve", ["start", "--host", "127.0.0.1", "--port", "4359", "--no-schedules"], {
  cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...settings },
  stdio: ["ignore", "pipe", "inherit"],
});
let listening = false;
server.stdout.on("data", chunk => {
  if (String(chunk).includes("[START] server listening")) listening = true;
});
try {
  for (let i = 0; !listening && i < 200; i++) {
    if (server.exitCode !== null) throw new Error("Local Eve stopped during startup.");
    await wait(100);
  }
  if (!listening) throw new Error("Local Eve did not start.");
  const test = spawn(command, args, { stdio: "inherit", env: { ...process.env, ...settings } });
  const [code] = await once(test, "close");
  process.exitCode = code ?? 1;
} finally {
  if (server.exitCode === null) server.kill();
}
