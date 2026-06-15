import "./load-env-override.mjs";
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { resolveNodeExe } from "./resolve-node.mjs";

const nodeExe = resolveNodeExe();

const args = process.argv.slice(2);
if (!args.length) {
  process.stderr.write("Usage: node scripts/run-env-cmd.mjs <command> [args...]\n");
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const prismaEntry = path.join(repoRoot, "node_modules", "prisma", "build", "index.js");
const tsxEntry = path.join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");

let cmd = args[0];
let rest = args.slice(1);

/** Avoid global `npx prisma` resolving to Prisma 7 (this repo stays on Prisma 6 schema). */
if (cmd === "prisma") {
  if (!fs.existsSync(prismaEntry)) {
    process.stderr.write(
      `Prisma CLI not found at ${prismaEntry}. Run npm ci (or npm install) in the repo root.\n`
    );
    process.exit(1);
  }
  cmd = nodeExe;
  rest = [prismaEntry, ...rest];
}

/** Windows: `npx` is a .cmd shim — spawnSync(shell:false) fails silently. Use local tsx. */
if (cmd === "npx" && rest[0] === "tsx") {
  if (!fs.existsSync(tsxEntry)) {
    process.stderr.write(
      `tsx not found at ${tsxEntry}. Run npm install in the repo root.\n`
    );
    process.exit(1);
  }
  cmd = nodeExe;
  rest = [tsxEntry, ...rest.slice(1)];
}

const r = spawnSync(cmd, rest, { stdio: "inherit", shell: false, env: process.env });
process.exit(r.status ?? 1);
