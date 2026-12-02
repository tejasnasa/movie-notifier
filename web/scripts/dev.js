import { spawn } from "node:child_process";

const children = [
  spawn("npm", ["run", "api"], { stdio: "inherit", shell: true }),
  spawn("npm", ["run", "dev:app"], { stdio: "inherit", shell: true }),
];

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
