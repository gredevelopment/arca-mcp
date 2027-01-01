import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = path.join(root, "build/index.js");
const mockPath = path.join(root, "test/fetch-mock.mjs");

test("initialize serverInfo.version matches package.json version", async (t) => {
  const packageJson = JSON.parse(
    await readFile(path.join(root, "package.json"), "utf8"),
  );

  const tempDir = await mkdtemp(path.join(tmpdir(), "arca-mcp-server-info-test-"));
  const logPath = path.join(tempDir, "fetch.log");
  await writeFile(logPath, "");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", pathToFileURL(mockPath).href, serverPath],
    env: {
      ...process.env,
      ARCA_API_KEY: "arca_TEST_SECRET_9f8e7d6c",
      MOCK_FETCH_LOG: logPath,
    },
    stderr: "pipe",
  });

  const client = new Client({
    name: "arca-mcp-server-info-test",
    version: "1.0.0",
  });
  await client.connect(transport);

  t.after(async () => {
    await client.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  const serverInfo = client.getServerVersion();
  assert.ok(serverInfo, "initialize response is missing serverInfo");
  assert.equal(serverInfo.name, "arca-mcp");
  assert.equal(
    serverInfo.version,
    packageJson.version,
    "initialize serverInfo.version must match package.json version",
  );
});
