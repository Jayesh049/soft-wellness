import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveNodeExe } from "./resolve-node.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const frontendDir = path.join(repoRoot, "frontend");
const nodeExe = resolveNodeExe();
const npmCli = path.join(path.dirname(nodeExe), "npm.cmd");

if (!fs.existsSync(npmCli)) {
  process.stderr.write(`npm not found next to ${nodeExe}\n`);
  process.exit(1);
}

const r = spawnSync(npmCli, ["run", "dev"], {
  cwd: frontendDir,
  stdio: "inherit",
  shell: false,
  env: {
    ...process.env,
    PATH: `${path.dirname(nodeExe)};${process.env.PATH ?? ""}`,
  },
});

process.exit(r.status ?? 1);
