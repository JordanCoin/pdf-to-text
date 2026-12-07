// Engine bridge. Historically this loaded a WASM build; the plugin now ships
// the native `pdf-extract` binary (installed by install.sh on demand).
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface CharEntry {
  c: string;
  x: number;
  y: number;
  f: number;
  l: number;
}

export interface CharsPage {
  page: number;
  text: string;
  chars: CharEntry[];
  fonts: string[];
  resolution: Record<string, number>;
  verdict?: "text_layer" | "garbled" | "image_only";
}

export interface CharsExtractionResult {
  pages: CharsPage[];
  success: boolean;
  total_chars: number;
  total_resolved: number;
  total_unresolved: number;
}

export function engineDir(): string {
  return process.env["PDF_TO_TEXT_HOME"] ?? resolve(homedir(), ".pdf-to-text");
}

function enginePath(): string {
  return resolve(engineDir(), "bin", "pdf-to-text");
}

// Install on first use only when the engine is missing and share any
// concurrent setup request. Tool discovery doesn't need the native engine.
let setup: Promise<void> | undefined;
async function ensureEngine(): Promise<void> {
  if (setup) return setup;
  if (existsSync(enginePath())) return;
  const installer = fileURLToPath(new URL("../../../hooks/install-engine.sh", import.meta.url));
  setup = run("bash", [installer], { timeout: 120_000 }).then(() => {
    if (!existsSync(enginePath())) throw new Error("Setup did not produce the native engine.");
  }).catch(() => {
    throw new Error("Could not install the native PDF to Text engine. Run install.sh --engine-only from the plugin directory or check network access.");
  }).finally(() => { setup = undefined; });
  return setup;
}

/** Write bytes to a temp file, run the engine with `flag`, return stdout. */
export async function runEngine(pdfBytes: Uint8Array, flag?: string): Promise<string> {
  await ensureEngine();
  const dir = mkdtempSync(join(tmpdir(), "pdf-to-text-"));
  const file = join(dir, "input.pdf");
  try {
    writeFileSync(file, pdfBytes);
    const args = flag ? [file, flag] : [file];
    const { stdout } = await run(enginePath(), args, { maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface EngineJson {
  pages: Array<{ n: number; text: string; chars: number; unresolved: number; verdict: CharsPage["verdict"] }>;
  summary: { pages: number; chars: number; unresolved: number };
}

export async function extractChars(pdfBytes: Uint8Array): Promise<CharsExtractionResult> {
  const data = JSON.parse(await runEngine(pdfBytes, "--json")) as EngineJson;
  return {
    pages: data.pages.map((p) => ({
      page: p.n,
      text: p.text,
      chars: [], // per-char positions are not exposed by the native CLI
      fonts: [],
      resolution: { unresolved: p.unresolved },
      verdict: p.verdict,
    })),
    success: true,
    total_chars: data.summary.chars,
    total_resolved: data.summary.chars - data.summary.unresolved,
    total_unresolved: data.summary.unresolved,
  };
}

export async function extractText(pdfBytes: Uint8Array): Promise<string> {
  const r = await extractChars(pdfBytes);
  return r.pages.map((p) => p.text).join("\n\n");
}
