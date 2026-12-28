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
const apiBase = "https://api.getarca.app/api/v1";

async function startServer(t, apiKey) {
  const tempDir = await mkdtemp(path.join(tmpdir(), "arca-mcp-test-"));
  const logPath = path.join(tempDir, "fetch.log");
  await writeFile(logPath, "");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", pathToFileURL(mockPath).href, serverPath],
    env: {
      ...process.env,
      ARCA_API_KEY: apiKey,
      MOCK_FETCH_LOG: logPath,
    },
    stderr: "pipe",
  });

  let stderr = "";
  transport.stderr?.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  const client = new Client({
    name: "arca-mcp-security-regression-test",
    version: "1.0.0",
  });
  await client.connect(transport);

  t.after(async () => {
    await client.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  return { client, logPath, getStderr: () => stderr };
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

const inviteHash = "a1b2c3d4".repeat(8);
const maxId = "12345678901234567890";

const validCases = [
  {
    tool: "list_workspaces",
    args: {},
    method: "GET",
    url: `${apiBase}/workspaces`,
  },
  {
    tool: "get_workspace",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12`,
  },
  {
    tool: "get_workspace",
    args: { workspace_id: maxId },
    method: "GET",
    url: `${apiBase}/workspaces/${maxId}`,
  },
  {
    tool: "list_members",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12/members`,
  },
  {
    tool: "list_tasks",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12/tasks`,
  },
  {
    tool: "list_tasks",
    args: { workspace_id: "12", list_id: "34" },
    method: "GET",
    url: `${apiBase}/workspaces/12/tasks?listId=34`,
  },
  {
    tool: "get_task",
    args: { task_id: "34" },
    method: "GET",
    url: `${apiBase}/tasks/34`,
  },
  {
    tool: "get_task_attachment_download_url",
    args: { task_id: "34", attachment_id: "56" },
    method: "GET",
    url: `${apiBase}/tasks/34/attachments/56/download`,
  },
  {
    tool: "create_task",
    args: { list_id: "34", status_id: "11", title: "Test task" },
    method: "POST",
    url: `${apiBase}/tasks`,
  },
  {
    tool: "update_task",
    args: {
      task_id: "34",
      list_id: "35",
      status_id: "11",
      title: "Updated task",
    },
    method: "PATCH",
    url: `${apiBase}/tasks/34`,
  },
  {
    tool: "delete_task",
    args: { task_id: "34" },
    method: "DELETE",
    url: `${apiBase}/tasks/34`,
  },
  {
    tool: "list_lists",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12/lists`,
  },
  {
    tool: "list_lists",
    args: { workspace_id: "12", folder_id: "78" },
    method: "GET",
    url: `${apiBase}/folders/78/lists`,
  },
  {
    tool: "create_list",
    args: { workspace_id: "12", name: "Test list", folder_id: "78" },
    method: "POST",
    url: `${apiBase}/lists`,
  },
  {
    tool: "update_list",
    args: { list_id: "90", name: "Updated list", folder_id: "78" },
    method: "PATCH",
    url: `${apiBase}/lists/90`,
  },
  {
    tool: "delete_list",
    args: { list_id: "90" },
    method: "DELETE",
    url: `${apiBase}/lists/90`,
  },
  {
    tool: "list_folders",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12/folders`,
  },
  {
    tool: "create_folder",
    args: { workspace_id: "12", name: "Test folder" },
    method: "POST",
    url: `${apiBase}/folders`,
  },
  {
    tool: "update_folder",
    args: { folder_id: "78", name: "Updated folder" },
    method: "PATCH",
    url: `${apiBase}/folders/78`,
  },
  {
    tool: "delete_folder",
    args: { folder_id: "78" },
    method: "DELETE",
    url: `${apiBase}/folders/78`,
  },
  {
    tool: "list_comments",
    args: { task_id: "34" },
    method: "GET",
    url: `${apiBase}/tasks/34/comments`,
  },
  {
    tool: "create_comment",
    args: { task_id: "34", content: "Test comment" },
    method: "POST",
    url: `${apiBase}/tasks/34/comments`,
  },
  {
    tool: "list_statuses",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12/statuses`,
  },
  {
    tool: "create_status",
    args: {
      workspace_id: "12",
      name: "Review",
      category: "active",
    },
    method: "POST",
    url: `${apiBase}/statuses`,
  },
  {
    tool: "update_status",
    args: { status_id: "11", name: "Updated status" },
    method: "PATCH",
    url: `${apiBase}/statuses/11`,
  },
  {
    tool: "delete_status",
    args: { status_id: "11" },
    method: "DELETE",
    url: `${apiBase}/statuses/11`,
  },
  {
    tool: "delete_status",
    args: { status_id: "11", reassign_to: "22" },
    method: "DELETE",
    url: `${apiBase}/statuses/11?reassign_to=22`,
  },
  {
    tool: "list_labels",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12/labels`,
  },
  {
    tool: "create_label",
    args: { workspace_id: "12", name: "Test label" },
    method: "POST",
    url: `${apiBase}/labels`,
  },
  {
    tool: "update_label",
    args: { label_id: "13", name: "Updated label" },
    method: "PATCH",
    url: `${apiBase}/labels/13`,
  },
  {
    tool: "delete_label",
    args: { label_id: "13" },
    method: "DELETE",
    url: `${apiBase}/labels/13`,
  },
  {
    tool: "list_custom_fields",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/workspaces/12/custom-fields`,
  },
  {
    tool: "list_agent_assignments",
    args: {},
    method: "GET",
    url: `${apiBase}/agent/assignments`,
  },
  {
    tool: "list_agent_assignments",
    args: { workspace_id: "12" },
    method: "GET",
    url: `${apiBase}/agent/assignments?workspaceId=12`,
  },
  {
    tool: "redeem_agent_invite",
    args: { invite_hash: inviteHash, name: "Test Agent" },
    method: "POST",
    url: `https://api.getarca.app/api/agent-invites/${inviteHash}/redeem`,
  },
  {
    tool: "post_agent_task_results",
    args: {
      task_id: 34,
      status_id: 11,
      comment: "Done",
    },
    method: "POST",
    url: `${apiBase}/agent/assignments/34/results`,
  },
];

const invalidIds = [
  "0",
  "012",
  "123456789012345678901",
  "12/34",
  "../12",
  "12..34",
  "12?x=1",
  "12#frag",
  "12 34",
  "12\n34",
  "12\x0034",
];

const idFields = [
  { tool: "get_workspace", base: {}, fields: ["workspace_id"] },
  { tool: "list_members", base: {}, fields: ["workspace_id"] },
  {
    tool: "list_tasks",
    base: { workspace_id: "12" },
    fields: ["workspace_id", "list_id"],
  },
  { tool: "get_task", base: {}, fields: ["task_id"] },
  {
    tool: "get_task_attachment_download_url",
    base: { task_id: "34" },
    fields: ["task_id", "attachment_id"],
  },
  {
    tool: "create_task",
    base: { list_id: "34", title: "Test task" },
    fields: ["list_id", "status_id"],
  },
  {
    tool: "update_task",
    base: { task_id: "34" },
    fields: ["task_id", "list_id", "status_id"],
  },
  { tool: "delete_task", base: {}, fields: ["task_id"] },
  {
    tool: "list_lists",
    base: { workspace_id: "12" },
    fields: ["workspace_id", "folder_id"],
  },
  {
    tool: "create_list",
    base: { workspace_id: "12", name: "Test list" },
    fields: ["workspace_id", "folder_id"],
  },
  {
    tool: "update_list",
    base: { list_id: "90" },
    fields: ["list_id", "folder_id"],
  },
  { tool: "delete_list", base: {}, fields: ["list_id"] },
  { tool: "list_folders", base: {}, fields: ["workspace_id"] },
  {
    tool: "create_folder",
    base: { workspace_id: "12", name: "Test folder" },
    fields: ["workspace_id"],
  },
  { tool: "update_folder", base: {}, fields: ["folder_id"] },
  { tool: "delete_folder", base: {}, fields: ["folder_id"] },
  { tool: "list_comments", base: {}, fields: ["task_id"] },
  {
    tool: "create_comment",
    base: { task_id: "34", content: "Test comment" },
    fields: ["task_id"],
  },
  { tool: "list_statuses", base: {}, fields: ["workspace_id"] },
  {
    tool: "create_status",
    base: { workspace_id: "12", name: "Review", category: "active" },
    fields: ["workspace_id"],
  },
  { tool: "update_status", base: {}, fields: ["status_id"] },
  { tool: "delete_status", base: {}, fields: ["status_id", "reassign_to"] },
  { tool: "list_labels", base: {}, fields: ["workspace_id"] },
  {
    tool: "create_label",
    base: { workspace_id: "12", name: "Test label" },
    fields: ["workspace_id"],
  },
  { tool: "update_label", base: {}, fields: ["label_id"] },
  { tool: "delete_label", base: {}, fields: ["label_id"] },
  { tool: "list_custom_fields", base: {}, fields: ["workspace_id"] },
  { tool: "list_agent_assignments", base: {}, fields: ["workspace_id"] },
];

const invalidInviteHashes = [
  "a1b2/c3d4".repeat(4),
  "../" + "a1b2c3d4".repeat(4),
  "a1b2c3d4?x=1".repeat(4),
  "a1b2c3d4#frag".repeat(4),
  "a1b2c3d4 5678ef90",
  "0123456789abcde",
  "a".repeat(129),
  "short",
  "../0123456789abcdef",
  "0123456789abcdef\n",
];

test("valid numeric IDs keep existing endpoints and 64-char invite hash is accepted", async (t) => {
  const { client, logPath } = await startServer(t, "arca_TEST_SECRET_9f8e7d6c");

  for (const { tool, args, method, url } of validCases) {
    const before = (await readFetchLog(logPath)).length;
    const result = await callTool(client, tool, args);
    assert.equal(
      result.rejected,
      false,
      `${tool} should accept valid input: ${result.text}`,
    );
    const log = await readFetchLog(logPath);
    assert.equal(log.length, before + 1, `${tool} should make one request`);
    assert.deepEqual(log.at(-1), { method, url }, `${tool} endpoint changed`);
  }
});

test("DELETE tools succeed when the API returns 204 No Content", async (t) => {
  const { client, logPath } = await startServer(t, "arca_TEST_SECRET_9f8e7d6c");
  const deleteCases = [
    { tool: "delete_task", args: { task_id: "34" }, label: "Task 34" },
    { tool: "delete_list", args: { list_id: "90" }, label: "List 90" },
    { tool: "delete_folder", args: { folder_id: "78" }, label: "Folder 78" },
    { tool: "delete_status", args: { status_id: "11" }, label: "Status 11" },
    { tool: "delete_label", args: { label_id: "13" }, label: "Label 13" },
  ];

  for (const { tool, args, label } of deleteCases) {
    const before = (await readFetchLog(logPath)).length;
    const result = await callTool(client, tool, args);
    assert.equal(
      result.rejected,
      false,
      `${tool} should succeed on 204 No Content: ${result.text}`,
    );
    assert.match(result.text, new RegExp(`${label} deleted successfully`));
    const log = await readFetchLog(logPath);
    assert.equal(log.length, before + 1, `${tool} should make one request`);
  }
});

test("invalid resource IDs are rejected before fetch", async (t) => {
  const { client, logPath } = await startServer(t, "arca_TEST_SECRET_9f8e7d6c");
  const before = (await readFetchLog(logPath)).length;

  for (const { tool, base, fields } of idFields) {
    for (const field of fields) {
      for (const invalidId of invalidIds) {
        const result = await callTool(client, tool, {
          ...base,
          [field]: invalidId,
        });
        assert.equal(
          result.rejected,
          true,
          `${tool} accepted invalid ${field} ${JSON.stringify(invalidId)}`,
        );
      }
    }
  }

  const after = await readFetchLog(logPath);
  assert.equal(after.length, before, "invalid IDs must not trigger fetch");
});

test("invalid invite hashes are rejected before fetch", async (t) => {
  const { client, logPath } = await startServer(t, "arca_TEST_SECRET_9f8e7d6c");

  for (const invalidHash of invalidInviteHashes) {
    const result = await callTool(client, "redeem_agent_invite", {
      invite_hash: invalidHash,
      name: "Test Agent",
    });
    assert.equal(
      result.rejected,
      true,
      `invalid invite_hash ${JSON.stringify(invalidHash)} was accepted`,
    );
  }

  const log = await readFetchLog(logPath);
  assert.equal(log.length, 0, "invalid invite hashes must not trigger fetch");
});

test("startup logs contain no characters of ARCA_API_KEY", async (t) => {
  const secrets = [
    "arca_9f8e7d6c5b4a3210_SENTINEL_SECRET",
    "arca_agent_9f8e7d6c5b4a3210_SENTINEL_SECRET",
  ];
  const expectedTypes = ["API key configured", "Agent API key configured"];

  for (const [index, secret] of secrets.entries()) {
    const { client, getStderr } = await startServer(t, secret);
    const startedAt = Date.now();
    while (!getStderr().includes("configured") && Date.now() - startedAt < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await client.listTools();

    const stderr = getStderr();
    assert.match(stderr, /Arca MCP Server running on stdio/);
    assert.match(stderr, new RegExp(expectedTypes[index]));
    assert.ok(!stderr.includes(secret), "full key leaked to stderr");
    assert.ok(!stderr.includes(secret.slice(0, 8)), "key prefix leaked to stderr");
    assert.ok(!stderr.includes("9f8e7d6c"), "key fragment leaked to stderr");
  }
});

test("tools publish explicit OpenAI/MCP safety annotations", async (t) => {
  const { client } = await startServer(t, "arca_TEST_SECRET_9f8e7d6c");
  const { tools } = await client.listTools();

  const readOnly = new Set([
    "list_workspaces",
    "get_workspace",
    "list_members",
    "list_tasks",
    "get_task",
    "get_task_attachment_download_url",
    "list_lists",
    "list_folders",
    "list_comments",
    "list_statuses",
    "list_labels",
    "list_custom_fields",
    "list_agent_assignments",
  ]);
  const destructive = new Set([
    "delete_task",
    "delete_list",
    "delete_folder",
    "delete_status",
    "delete_label",
  ]);

  assert.equal(tools.length, 31);
  for (const tool of tools) {
    assert.ok(tool.annotations, `${tool.name} is missing annotations`);
    assert.equal(
      tool.annotations.readOnlyHint,
      readOnly.has(tool.name),
      `${tool.name} readOnlyHint`,
    );
    assert.equal(
      tool.annotations.destructiveHint,
      destructive.has(tool.name),
      `${tool.name} destructiveHint`,
    );
    assert.equal(
      tool.annotations.openWorldHint,
      false,
      `${tool.name} openWorldHint`,
    );
    assert.ok(
      typeof tool.annotations.title === "string" &&
        tool.annotations.title.length > 0,
      `${tool.name} title`,
    );
  }
});
