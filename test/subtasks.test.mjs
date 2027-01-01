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
const mockPath = path.join(root, "test/subtasks-fetch-mock.mjs");
const apiBase = "https://api.getarca.app/api/v1";

async function startServer(t) {
  const tempDir = await mkdtemp(path.join(tmpdir(), "arca-mcp-subtasks-test-"));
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
    name: "arca-mcp-subtasks-test",
    version: "1.0.0",
  });
  await client.connect(transport);

  t.after(async () => {
    await client.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  return { client, logPath };
}

async function readFetchLog(logPath) {
  const raw = await readFile(logPath, "utf8");
  return raw
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

async function callTool(client, name, args) {
  let response;
  try {
    response = await client.callTool({ name, arguments: args });
  } catch (error) {
    return { rejected: true, text: String(error) };
  }
  const text = (response.content ?? [])
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n");
  return {
    rejected: response.isError === true,
    response,
    text,
  };
}

const malformedParentIds = [
  "0",
  "abc",
  "12/34",
  "../12",
  "12..34",
  "12?x=1",
  "12#frag",
  "012",
];

test("create_task forwards a valid parent_task_id in the POST body to /tasks", async (t) => {
  const { client, logPath } = await startServer(t);

  const result = await callTool(client, "create_task", {
    list_id: "34",
    title: "Outlook Calendar task 11196",
    parent_task_id: "166",
  });

  assert.equal(result.rejected, false, result.text);
  const log = await readFetchLog(logPath);
  assert.equal(log.length, 1);
  assert.equal(log[0].method, "POST");
  assert.equal(log[0].url, `${apiBase}/tasks`);
  assert.deepEqual(log[0].body, {
    list_id: "34",
    title: "Outlook Calendar task 11196",
    parent_task_id: "166",
  });
});

test("create_task rejects malformed parent_task_id before fetch", async (t) => {
  const { client, logPath } = await startServer(t);

  for (const parentTaskId of malformedParentIds) {
    const result = await callTool(client, "create_task", {
      list_id: "34",
      title: "Bad subtask",
      parent_task_id: parentTaskId,
    });
    assert.equal(
      result.rejected,
      true,
      `create_task accepted malformed parent_task_id ${JSON.stringify(parentTaskId)}`,
    );
  }

  const log = await readFetchLog(logPath);
  assert.equal(log.length, 0, "malformed parent_task_id must not trigger fetch");
});

test("update_task forwards parent_task_id on PATCH and preserves null to detach", async (t) => {
  const { client, logPath } = await startServer(t);

  const attach = await callTool(client, "update_task", {
    task_id: "2878",
    parent_task_id: "166",
  });
  assert.equal(attach.rejected, false, attach.text);

  let log = await readFetchLog(logPath);
  assert.equal(log.length, 1);
  assert.equal(log[0].method, "PATCH");
  assert.equal(log[0].url, `${apiBase}/tasks/2878`);
  assert.deepEqual(log[0].body, { parent_task_id: "166" });

  const detach = await callTool(client, "update_task", {
    task_id: "2878",
    parent_task_id: null,
  });
  assert.equal(detach.rejected, false, detach.text);

  log = await readFetchLog(logPath);
  assert.equal(log.length, 2);
  assert.equal(log[1].method, "PATCH");
  assert.equal(log[1].url, `${apiBase}/tasks/2878`);
  assert.deepEqual(log[1].body, { parent_task_id: null });
  assert.ok(
    Object.prototype.hasOwnProperty.call(log[1].body, "parent_task_id"),
    "null parent_task_id must be present in the PATCH body",
  );
});

test("update_task rejects malformed parent_task_id before fetch while accepting null", async (t) => {
  const { client, logPath } = await startServer(t);

  for (const parentTaskId of malformedParentIds) {
    const result = await callTool(client, "update_task", {
      task_id: "2878",
      parent_task_id: parentTaskId,
    });
    assert.equal(
      result.rejected,
      true,
      `update_task accepted malformed parent_task_id ${JSON.stringify(parentTaskId)}`,
    );
  }

  let log = await readFetchLog(logPath);
  assert.equal(log.length, 0, "malformed parent_task_id must not trigger fetch");

  const detach = await callTool(client, "update_task", {
    task_id: "2878",
    parent_task_id: null,
  });
  assert.equal(detach.rejected, false, detach.text);

  log = await readFetchLog(logPath);
  assert.equal(log.length, 1);
  assert.deepEqual(log[0].body, { parent_task_id: null });
});
