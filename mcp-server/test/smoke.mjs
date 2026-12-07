// Run from a fresh checkout: node mcp-server/test/smoke.mjs
// Uses isolated engine storage and downloads the pinned public engine on demand.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

function pdf(scans) {
  const obj = [];
  const add = (body) => (obj.push(body), obj.length);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const image = add("<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 9 >>\nstream\n00112233>\nendstream");
  const pages = scans.map((scan) => {
    const program = scan ? "q 50 0 0 50 0 0 cm /Im0 Do Q" : "BT /F1 16 Tf 30 120 Td (Lab invoice AX-3805: $71.42) Tj ET";
    const contents = add(`<< /Length ${program.length} >>\nstream\n${program}\nendstream`);
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${contents} 0 R /Resources << /Font << /F1 ${font} 0 R >> /XObject << /Im0 ${image} 0 R >> >> >>`);
  });
  obj[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((i) => i + " 0 R").join(" ")}] >>`;
  let data = "%PDF-1.4\n";
  const offsets = obj.map((s, i) => {
    const start = data.length;
    data += `${i + 1} 0 obj\n${s}\nendobj\n`;
    return start;
  });
  return data + `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n` +
    offsets.map((i) => `${String(i).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${obj.length + 1} /Root 1 0 R >>\nstartxref\n${data.length}\n%%EOF\n`;
}

const dir = mkdtempSync(join(tmpdir(), "pdf-to-text-smoke-"));
const launch = fileURLToPath(new URL("../launch.mjs", import.meta.url));
const child = spawn(process.execPath, [launch], {
  env: { ...process.env, PDF_TO_TEXT_HOME: join(dir, "engine") },
  stdio: ["pipe", "pipe", "inherit"],
});
const exited = new Promise((resolve) => child.once("close", resolve));
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const timeout = setTimeout(() => child.kill(), 150_000);
const send = (rpc) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...rpc }) + "\n");
async function call(id, method, params) {
  send({ id, method, params });
  while (true) {
    const next = await lines.next();
    assert.ok(!next.done, "MCP server closed stdout");
    const message = JSON.parse(next.value);
    if (message.id === id) {
      assert.ok(message.result, next.value);
      return message.result;
    }
  }
}

try {
  await call(1, "initialize", {
    protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1" },
  });
  send({ method: "notifications/initialized" });
  const { tools } = await call(2, "tools/list", {});
  assert.ok(tools.some((tool) => tool.name === "extract_pdf"));
  for (const [i, kind, pages] of [[3, "digital", [false]], [4, "scan", [true]], [5, "mixed", [false, true, false]]]) {
    const path = join(dir, kind + ".pdf");
    writeFileSync(path, pdf(pages));
    const result = await call(i, "tools/call", { name: "extract_pdf", arguments: { path } });
    const output = result.content.map((item) => item.text).join("\n");
    if (kind === "scan") {
      assert.equal(result.isError, true);
      assert.match(output, /Copy for AI/);
    } else {
      assert.ok(!result.isError, output);
      assert.match(output, /AX-3805: \$71\.42/);
      if (kind === "mixed") assert.match(output, /No readable text layer on page\(s\) 2/);
    }
    console.log(kind, "passed");
  }
} finally {
  clearTimeout(timeout);
  child.stdin.end();
  child.kill();
  await exited;
  rmSync(dir, { recursive: true, force: true });
}
