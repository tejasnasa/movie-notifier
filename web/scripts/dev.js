import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const children = [
  spawn("npm", ["run", "api"], { stdio: "inherit", shell: true }),
  spawn("npm", ["run", "dev:app"], { stdio: "inherit", shell: true }),
];

printOpenUrl();

let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill();
  }
  setTimeout(() => process.exit(code), 100);
}

for (const child of children) {
  child.on("exit", (code) => {
    if (!stopping) stop(code ?? 0);
  });
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

function printOpenUrl() {
  const envFile = path.join(fileURLToPath(new URL("..", import.meta.url)), ".env.local");
  let token = "";
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      if (line.startsWith("SITE_TOKEN=")) {
        token = line.slice("SITE_TOKEN=".length).trim().replace(/^(['"])(.*)\1$/, "$2");
        break;
      }
    }
  }
  if (token) {
    console.log(`\n  Open the watchlist: http://127.0.0.1:5173/?k=${token}`);
    console.log("  (one click — the token comes from web/.env.local and sets a login cookie)\n");
  } else {
    console.log("\n  Copy web/.env.example to web/.env.local and set SITE_TOKEN, then restart.\n");
  }
}
