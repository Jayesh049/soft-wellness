// Runs the love-site + a photo-upload page on one port (default 5001).
//   node server.mjs           → http://localhost:5001  (site)  +  /upload
// Uploads are saved to photos/, processed with sharp (heart/mosaic/reel update
// live via HMR), and optionally pushed to MongoDB (?mongo=1).
import express from "express";
import multer from "multer";
import { createServer as createViteServer } from "vite";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const photosDir = path.join(root, "photos");
const PORT = Number(process.env.PORT) || 5001;

await fs.mkdir(photosDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, photosDir),
  filename: (_req, file, cb) => {
    const safe = (file.originalname || "photo").replace(/[^\w.\-]+/g, "_");
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 30 * 1024 * 1024 } });

// run one of our helper scripts with the SAME node that runs this server
function runScript(script, args = []) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(root, "scripts", script), ...args], { cwd: root });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(out.trim() || `exit ${code}`))));
  });
}

const app = express();

// upload page
app.get("/upload", (_req, res) => res.sendFile(path.join(root, "upload-ui.html")));

// remove existing photos (e.g. clear the demo placeholders) before a fresh batch
app.post("/api/clear", async (_req, res) => {
  try {
    let removed = 0;
    for (const f of await fs.readdir(photosDir)) {
      if (f === ".gitkeep") continue;
      await fs.rm(path.join(photosDir, f), { force: true });
      removed++;
    }
    res.json({ ok: true, removed });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e.message || e) });
  }
});

// receive images → save → process → (optional) push to Mongo
app.post("/api/upload", upload.array("photos", 1000), async (req, res) => {
  const received = (req.files || []).length;
  const result = { ok: true, received, processed: false, mongo: null };
  try {
    await runScript("prepare-photos.mjs");
    result.processed = true;
  } catch (e) {
    result.ok = false;
    result.error = `processing failed: ${String(e.message || e).split("\n")[0]}`;
  }
  if (req.query.mongo === "1") {
    try {
      await runScript("upload-to-mongo.mjs");
      result.mongo = "ok";
    } catch (e) {
      result.mongo = `failed: ${String(e.message || e).split("\n").pop()}`;
    }
  }
  res.json(result);
});

// the love-site itself (Vite dev + HMR), served at "/"
const vite = await createViteServer({
  root,
  base: "/",
  configFile: path.join(root, "vite.config.ts"),
  server: { middlewareMode: true },
  appType: "spa",
});
app.use(vite.middlewares);

app.listen(PORT, () => {
  console.log(`\n💖  forher is live:`);
  console.log(`    site   → http://localhost:${PORT}/`);
  console.log(`    upload → http://localhost:${PORT}/upload\n`);
});
