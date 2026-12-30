import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(repoRoot, "bin", "aitd-translate.mjs");

function runCli(cwd, args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, ...args], {
      cwd,
      env: { ...process.env, AITD_API_TOKEN: "", AITD_TRANSLATE_TOKEN: "", ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

describe("CLI", () => {
  it("prints help", async () => {
    const result = await runCli(tmpdir(), ["--help"], {});
    assert.equal(result.code, 0);
    assert.match(result.stdout, /aitd-translate push/);
    assert.match(result.stdout, /--max-cost/);
  });

  it("fails cleanly when no token is set", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aitd-cli-"));
    writeFileSync(join(dir, "en.json"), '{"hello":"Hello"}\n');
    assert.equal((await runCli(dir, ["init"], {})).code, 0);
    const status = await runCli(dir, ["status"], { AITD_API_URL: "http://127.0.0.1:9" });
    assert.notEqual(status.code, 0);
    assert.match(status.stderr, /Set AITD_API_TOKEN/);
    assert.doesNotMatch(status.stderr, /\n\s+at /);
  });
});

describe("CLI against a mock server", () => {
  it("inits, quotes, respects max-cost, and writes target files", async () => {
    const jobs = new Map();
    let started = 0;
    const server = createServer((req, res) => {
      const url = req.url || "";
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== "Bearer test-token") {
        send(401, { error: "That API token is invalid" });
        return;
      }
      if (req.method === "POST" && url === "/api/v1/jobs") {
        jobs.set("job-1", { status: "quoted", priceMicro: 1_500_000 });
        send(200, {
          job: { id: "job-1", priceMicro: 1_500_000, billableWordCount: 1000, tmWordCount: 0 },
          quote: { priceUsd: 1.5 },
        });
        return;
      }
      if (req.method === "POST" && url === "/api/v1/jobs/job-1/start") {
        started += 1;
        jobs.set("job-1", { status: "completed", priceMicro: 1_500_000 });
        send(200, { job: { id: "job-1", status: "completed" } });
        return;
      }
      if (req.method === "GET" && url === "/api/v1/jobs/job-1") {
        send(200, { job: { id: "job-1", status: jobs.get("job-1")?.status || "quoted", priceMicro: 1_500_000, chargedMicro: 1_500_000 } });
        return;
      }
      if (req.method === "GET" && url === "/api/v1/jobs/job-1/strings") {
        send(200, {
          strings: [
            { filename: "en.json.delta.json", key: "hello", translations: { ja: "こんにちは" } },
          ],
        });
        return;
      }
      send(404, { error: "not found" });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    const dir = mkdtempSync(join(tmpdir(), "aitd-cli-"));
    writeFileSync(join(dir, "en.json"), JSON.stringify({ hello: "Hello" }, null, 2) + "\n");
    const env = { AITD_API_TOKEN: "test-token", AITD_API_URL: "http://127.0.0.1:" + port };

    try {
      const init = await runCli(dir, ["init"], {});
      assert.equal(init.code, 0);
      const config = JSON.parse(readFileSync(join(dir, "aitd-translate.json"), "utf8"));
      assert.equal(config.format, "json");
      assert.equal(config.apiUrl, "https://translate.aitokendepot.com");

      const blocked = await runCli(dir, ["push", "--max-cost", "0.10"], env);
      assert.notEqual(blocked.code, 0);
      assert.match(blocked.stderr, /exceeds --max-cost/);
      assert.equal(started, 0);

      const pushed = await runCli(dir, ["translate", "--max-cost", "2"], env);
      assert.equal(pushed.code, 0, pushed.stderr);
      assert.match(pushed.stdout, /Quote: \$1\.5000/);
      assert.deepEqual(JSON.parse(readFileSync(join(dir, "ja.json"), "utf8")), { hello: "こんにちは" });

      const again = await runCli(dir, ["push"], env);
      assert.equal(again.code, 0, again.stderr);
      assert.match(again.stdout, /No new or changed strings/);

      const status = await runCli(dir, ["status", "job-1"], env);
      assert.equal(status.code, 0);
      assert.match(status.stdout, /job-1/);

      const bad = await runCli(dir, ["status", "job-1"], { ...env, AITD_API_TOKEN: "wrong" });
      assert.notEqual(bad.code, 0);
      assert.match(bad.stderr, /invalid/);
    } finally {
      server.close();
    }
  });
});
