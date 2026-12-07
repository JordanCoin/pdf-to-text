// Bootstrap a fresh plugin checkout before opening the MCP stdio transport.
// Install/build diagnostics must never be written to protocol stdout.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const cwd = dirname(fileURLToPath(import.meta.url));
const entry = resolve(cwd, "dist/index.js");
if (!existsSync(entry) || !existsSync(resolve(cwd, "node_modules/@modelcontextprotocol/sdk/package.json"))) {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  for (const args of [
    ["ci", "--include=dev", "--no-audit", "--no-fund"],
    ["run", "build"],
  ]) {
    const result = spawnSync(npm, args, {
      cwd, stdio: ["ignore", 2, 2], shell: process.platform === "win32",
    });
    if (result.error || result.status !== 0) {
      console.error("[pdf-to-text] MCP setup failed. Install Node and npm, then restart the plugin.", result.error?.message ?? "");
      process.exit(1);
    }
  }
}
await import(pathToFileURL(entry).href);
