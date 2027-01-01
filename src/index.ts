#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// API configuration
const API_BASE_URL = "https://api.getarca.app/api/v1";

// Get API key from environment variable
const API_KEY = process.env.ARCA_API_KEY;

if (!API_KEY) {
  console.error("Error: ARCA_API_KEY environment variable is required");
  console.error(
    "Human users: Settings → API Keys. AI agents: Settings → Agents → Add agent (arca_agent_* key).",
  );
  process.exit(1);
}

// Arca resource IDs are positive BIGINT UNSIGNED integers. Validate them at the
// input boundary so malformed values are rejected before any URL is built.
const RESOURCE_ID_PATTERN = /^[1-9]\d{0,19}$/;
const resourceIdSchema = z
  .string()
  .regex(
    RESOURCE_ID_PATTERN,
    "Resource ID must be a positive integer (at most 20 digits)",
  );

// Agent invite hashes are 64-char lowercase hex values; legacy tokens use the
// same URL-safe token alphabet.
const INVITE_HASH_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const inviteHashSchema = z
  .string()
  .regex(INVITE_HASH_PATTERN, "Invalid invite hash");

// Encode every dynamic path segment before interpolating it into an API path.
function segment(value: string): string {
  return encodeURIComponent(value);
}

// Read the version from package.json at runtime so serverInfo.version always
// matches the published package version.
function readPackageVersion(): string {
  const packageJsonPath = new URL("../package.json", import.meta.url);
  const packageJson: unknown = JSON.parse(
    readFileSync(packageJsonPath, "utf8"),
  );
  const version =
    typeof packageJson === "object" && packageJson !== null
      ? (packageJson as { version?: unknown }).version
      : undefined;
  if (typeof version !== "string" || version.length === 0) {
    throw new Error("package.json is missing a version string");
  }
  return version;
}

// Server instance
const server = new McpServer({
  name: "arca-mcp",
  version: readPackageVersion(),
});

// Provide server instructions to guide LLMs
const SERVER_INSTRUCTIONS = `# Arca MCP Server Usage Instructions

## Architecture Overview
Arca is a workspace-based task management system. All operations require workspace context.

## Agent vs human API keys
- Human integrations use \`arca_*\` keys from Settings → API Keys.
- AI agent principals use one \`arca_agent_*\` key per agent (Settings → Agents or redeem_agent_invite). Each key can access every workspace granted to that agent.
- Same MCP server and /api/v1 base; grant type is determined by the key prefix, not a separate header.

## Key Principles

### 1. Workspace ID Resolution
**IMPORTANT**: Most tools require workspace_id or task_id parameters. When users provide workspace or task names instead of IDs:
- ALWAYS use \`list_workspaces\` first to find the workspace ID by name
- ALWAYS use \`list_tasks\` to find task IDs by title when searching by name
- Never tell users "workspace name is not supported" - resolve it automatically

**Example**: "List tasks in My Project workspace"
1. Call \`list_workspaces\` to get all workspaces
2. Find "My Project" in the results to get its workspace_id
3. Call \`list_tasks\` with that workspace_id

### 2. Multi-Step Workflows
Common patterns require multiple tool calls:
- **Creating tasks with context**: Get workspace → List statuses/lists → Create task with proper IDs
- **Searching tasks**: List workspaces → List tasks → Filter in-memory by title/description
- **Moving tasks**: Get task → Update task with new list_id/status_id
- **Task context**: Get task → List comments for full conversation history

### 3. Data Relationships
- Workspaces contain: Lists, Labels, Statuses, Tasks
- Lists optionally belong to Folders (organizational only)
- Tasks optionally belong to Lists
- Tasks have: Status (required), Priority, Assignee, Labels, Due dates

### 4. Efficient Tool Selection
- Use \`get_task\` for single task details (includes all fields)
- Use \`list_tasks\` for bulk operations or searching
- Use \`list_workspaces\` as the starting point when workspace context is ambiguous
- Batch creates/updates when possible (e.g., creating multiple tasks)

### 5. Status vs Priority
- **Status**: Workflow state (e.g., "To Do", "In Progress", "Done") - workspace-specific, get from \`list_statuses\`
- **Priority**: Urgency level - standardized enum: \`low\`, \`medium\`, \`high\`, \`urgent\`

### 6. Date Formats
- Use ISO 8601 format for dates: \`YYYY-MM-DDTHH:mm:ss.sssZ\`
- Example: \`2024-03-15T14:30:00.000Z\`

### 7. HTML Descriptions
Task descriptions support HTML. For rich formatting:
- Use \`<p>\`, \`<strong>\`, \`<em>\`, \`<ul>\`, \`<ol>\` tags
- Plain text is acceptable but less powerful

### 8. Custom Fields
Custom fields extend tasks with extra data. Each workspace defines its own fields (types: text, number, rating, checkbox, date, dropdown, money, people).
- Task responses include a \`custom_fields\` array: \`[{ id, name, type, config, position, value }]\`
- Use \`list_custom_fields\` to get field definitions and IDs before reading/writing values
- Set values via \`create_task\` or \`update_task\` with \`custom_fields: [{ id, value }]\`
- Pass \`value: null\` to clear a field

### 9. Task attachments
\`get_task\` returns an \`attachments\` array with \`attachment_type\` (\`file\`, \`link\`, \`mindmap\`, \`document\`, \`color\`).
- **Files**: \`access_url\` and \`download_url\` are short-lived presigned URLs (~15 min). Call \`get_task_attachment_download_url\` to refresh.
- **Links**: \`link_url\` and \`access_url\` are the external URL.
- **Mindmap / document / color**: use \`mindmap_id\`, \`document_id\`, or \`color_name\` / \`color_value\` (no file URL).

### 10. Subtasks
Tasks can have one top-level parent via \`parent_task_id\`.
- Set \`parent_task_id\` on \`create_task\` or \`update_task\` to create a subtask under a top-level task.
- Pass \`parent_task_id: null\` on \`update_task\` to detach a subtask from its parent.
- \`list_tasks\` returns top-level tasks only. Use \`get_task\` to see a task's \`subtasks\` and \`parent_task_id\`.

## Common User Request Patterns

### "Show me all tasks in [Workspace Name]"
1. \`list_workspaces\` → find workspace_id
2. \`list_tasks\` with workspace_id

### "Create a task called [Title] in [List Name]"
1. \`list_lists\` → find list_id
2. (Optional) \`list_statuses\` to get default status
3. \`create_task\` with list_id (workspace_id is derived automatically)

### "Update task [Name/Title]"
1. \`list_tasks\` in likely workspace
2. Find task by title match → get task_id
3. \`update_task\` with task_id

### "What's the status of [Task Name]?"
1. \`list_tasks\` to search by title
2. Return status from results (no need for \`get_task\` unless more detail needed)

## Error Handling
- If a workspace name doesn't match exactly, try case-insensitive or partial matching
- If no workspace is specified, list all and ask user to clarify
- If a tool fails, explain why and suggest the correct approach

## Best Practices
✅ **DO**: Resolve names to IDs transparently
✅ **DO**: Chain tools to fulfill complex requests
✅ **DO**: Provide context when creating tasks (list, status, priority)
✅ **DO**: Use descriptive responses with task identifiers and titles

❌ **DON'T**: Tell users "this tool requires an ID" - fetch the ID for them
❌ **DON'T**: Give up if one tool call fails - try alternative approaches
❌ **DON'T**: Assume workspace context - always verify or list available workspaces`;

// Helper function for making authenticated API requests
async function makeApiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers = {
    Authorization: `Bearer ${API_KEY}`,
    "Content-Type": "application/json",
    ...options.headers,
  };

  try {
    const response = await fetch(url, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const errorMessage =
        errorData.error || `HTTP ${response.status}: ${response.statusText}`;
      throw new Error(errorMessage);
    }

    // DELETE-style endpoints return 204 (or sometimes an empty 200) with no
    // body. Treat those as success instead of trying to parse an empty JSON body.
    if (response.status === 204 || response.status === 205) {
      return undefined as T;
    }
    const responseText = await response.text();
    if (!responseText.trim()) {
      return undefined as T;
    }
    return JSON.parse(responseText) as T;
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error(`Request failed: ${error}`);
  }
}

// Register server instructions as a prompt
server.registerPrompt(
  "server_instructions",
  {
    description: "Instructions for using the Arca MCP server effectively",
  },
  async () => ({
    messages: [
      {
        role: "user" as const,
        content: {
          type: "text" as const,
          text: SERVER_INSTRUCTIONS,
        },
      },
    ],
  }),
);

// Tool: List Workspaces
server.registerTool(
  "list_workspaces",
  {
    annotations: {
      title: "List Workspaces",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "List all workspaces the API key owner belongs to, ordered alphabetically by name. **IMPORTANT**: Use this tool first when users provide workspace names instead of IDs - find the workspace ID from the results, then use it in subsequent calls to other tools (e.g., list_tasks, create_task).",
  },
  async () => {
    const workspaces = await makeApiRequest<any[]>(`/workspaces`);

    const workspaceList = workspaces
      .map(
        (ws: any) =>
          `- ${ws.name} (ID: ${ws.id}, slug: ${ws.slug}, role: ${ws.role})`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: workspaces.length
            ? `Workspaces:\n${workspaceList}`
            : "No workspaces found",
        },
      ],
    };
  },
);

// Tool: Get Workspace
server.registerTool(
  "get_workspace",
  {
    annotations: {
      title: "Get Workspace",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Get details of a specific workspace by ID",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
    }),
  },
  async ({ workspace_id }) => {
    const data = await makeApiRequest<any>(`/workspaces/${segment(workspace_id)}`);

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(data, null, 2),
        },
      ],
    };
  },
);

// Tool: List Members
server.registerTool(
  "list_members",
  {
    annotations: {
      title: "List Workspace Members",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "List all members of a workspace. Returns member IDs, names, roles, and avatars. Use this to resolve member names to IDs before assigning users to tasks.",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
    }),
  },
  async ({ workspace_id }) => {
    const members = await makeApiRequest<any[]>(
      `/workspaces/${segment(workspace_id)}/members`,
    );

    const memberList = members
      .map(
        (m: any) =>
          `- ${m.name} (ID: ${m.id}, role: ${m.role}${m.email ? `, email: ${m.email}` : ""})`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: members.length ? `Members:\n${memberList}` : "No members found",
        },
      ],
    };
  },
);

// Tool: List Tasks
server.registerTool(
  "list_tasks",
  {
    annotations: {
      title: "List Tasks",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "List all tasks in a workspace, optionally filtered by list. Returns task titles with IDs - useful for finding task_id when users provide task names. Each task includes a custom_fields array with all custom field values for that task. Can be used to search for tasks by filtering results in-memory by title/description.",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
      list_id: resourceIdSchema
        .optional()
        .describe("Optional list ID to filter by"),
    }),
  },
  async ({ workspace_id, list_id }) => {
    const endpoint = list_id
      ? `/workspaces/${segment(workspace_id)}/tasks?listId=${encodeURIComponent(list_id)}`
      : `/workspaces/${segment(workspace_id)}/tasks`;

    const response = await makeApiRequest<any>(endpoint);
    const tasks = response.data || [];

    const taskList = tasks
      .map(
        (task: any) =>
          `- ${task.title} (ID: ${task.id}, status: ${task.status?.name || "N/A"}, priority: ${task.priority || "N/A"})`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: tasks.length ? `Tasks:\n${taskList}` : "No tasks found",
        },
      ],
    };
  },
);

// Tool: Get Task
server.registerTool(
  "get_task",
  {
    annotations: {
      title: "Get Task",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Get full details of a specific task by ID, including custom_fields and attachments (file download URLs, link URLs, and metadata for mindmap/document/color attachments).",
    inputSchema: z.object({
      task_id: resourceIdSchema.describe("The task ID"),
    }),
  },
  async ({ task_id }) => {
    const data = await makeApiRequest<any>(`/tasks/${segment(task_id)}`);

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(data, null, 2),
        },
      ],
    };
  },
);

// Tool: Get Task Attachment Download URL
server.registerTool(
  "get_task_attachment_download_url",
  {
    annotations: {
      title: "Get Attachment Download URL",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Get a fresh access URL for a task attachment. For file attachments returns a new presigned download URL (~15 min). For link attachments returns link_url. Requires tasks:read.",
    inputSchema: z.object({
      task_id: resourceIdSchema.describe("The task ID"),
      attachment_id: resourceIdSchema.describe("The attachment ID from get_task"),
    }),
  },
  async ({ task_id, attachment_id }) => {
    const data = await makeApiRequest<any>(
      `/tasks/${segment(task_id)}/attachments/${segment(attachment_id)}/download`,
    );

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(data, null, 2),
        },
      ],
    };
  },
);

// Tool: Create Task
server.registerTool(
  "create_task",
  {
    annotations: {
      title: "Create Task",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Create a new task in a list. The list_id is required and determines the workspace automatically. If user provides list name instead of ID, first call list_lists to resolve it. For better context, consider calling list_statuses to get available status options before creating. To assign users, call list_members first to get user IDs, then pass them in assignee_ids. To set custom field values, call list_custom_fields first to get field IDs, then pass them in custom_fields.",
    inputSchema: z.object({
      list_id: resourceIdSchema.describe("List ID to add task to (required)"),
      title: z.string().describe("Task title"),
      description: z.string().optional().describe("Task description (HTML)"),
      status_id: resourceIdSchema.optional().describe("Status ID"),
      priority: z
        .enum(["low", "medium", "high", "urgent"])
        .optional()
        .describe("Task priority"),
      due_date: z.string().optional().describe("Due date (ISO 8601 format)"),
      start_date: z
        .string()
        .optional()
        .describe("Start date (ISO 8601 format)"),
      assignee_ids: z
        .array(z.string())
        .optional()
        .describe(
          "User IDs to assign to the task. Use list_members to resolve member IDs.",
        ),
      custom_fields: z
        .array(
          z.object({
            id: z.union([z.string(), z.number()]).describe("Custom field ID"),
            value: z
              .string()
              .nullable()
              .describe("Field value as string, or null to clear"),
          }),
        )
        .optional()
        .describe(
          "Custom field values to set. Use list_custom_fields to get field IDs and types.",
        ),
      parent_task_id: resourceIdSchema
        .optional()
        .describe(
          "Optional parent task ID to create this task as a subtask. The parent must be a top-level task in the same workspace.",
        ),
    }),
  },
  async (args) => {
    const data = await makeApiRequest<any>(`/tasks`, {
      method: "POST",
      body: JSON.stringify(args),
    });

    const assigneeNames =
      data.assignees && data.assignees.length > 0
        ? data.assignees.map((a: any) => a.name).join(", ")
        : "None";

    return {
      content: [
        {
          type: "text" as const,
          text: `Task created successfully!\n\nID: ${data.id}\nIdentifier: ${data.identifier}\nTitle: ${data.title}\nPriority: ${data.priority || "none"}\nStatus: ${data.status?.name || "N/A"}\nAssignees: ${assigneeNames}`,
        },
      ],
    };
  },
);

// Tool: Update Task
server.registerTool(
  "update_task",
  {
    annotations: {
      title: "Update Task",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Update an existing task. Supports updating custom field values via the custom_fields parameter — use list_custom_fields to get field IDs first.",
    inputSchema: z.object({
      task_id: resourceIdSchema.describe("The task ID"),
      title: z.string().optional().describe("Task title"),
      description: z.string().optional().describe("Task description (HTML)"),
      list_id: resourceIdSchema
        .optional()
        .describe("List ID to move task to"),
      status_id: resourceIdSchema.optional().describe("Status ID"),
      priority: z
        .enum(["low", "medium", "high", "urgent"])
        .optional()
        .describe("Task priority"),
      due_date: z.string().optional().describe("Due date (ISO 8601 format)"),
      start_date: z
        .string()
        .optional()
        .describe("Start date (ISO 8601 format)"),
      assignee_ids: z
        .array(z.number())
        .optional()
        .describe(
          "Array of user IDs to assign. Replaces current assignees. Pass [] to remove all. Omit to keep unchanged. Use list_members to resolve member IDs.",
        ),
      custom_fields: z
        .array(
          z.object({
            id: z.union([z.string(), z.number()]).describe("Custom field ID"),
            value: z
              .string()
              .nullable()
              .describe("Field value as string, or null to clear"),
          }),
        )
        .optional()
        .describe(
          "Custom field values to update. Only listed fields are changed; omitted fields are left unchanged. Pass value: null to clear a field.",
        ),
      parent_task_id: resourceIdSchema
        .nullable()
        .optional()
        .describe(
          "Parent task ID. Set a parent task ID to make this a subtask, pass null to detach from its parent, or omit to leave unchanged.",
        ),
    }),
  },
  async ({ task_id, ...updates }) => {
    const data = await makeApiRequest<any>(`/tasks/${segment(task_id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Task updated successfully!\n\nID: ${data.id}\nIdentifier: ${data.identifier}\nTitle: ${data.title}`,
        },
      ],
    };
  },
);

// Tool: Delete Task
server.registerTool(
  "delete_task",
  {
    annotations: {
      title: "Delete Task",
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
    description: "Delete a task by ID",
    inputSchema: z.object({
      task_id: resourceIdSchema.describe("The task ID"),
    }),
  },
  async ({ task_id }) => {
    await makeApiRequest<any>(`/tasks/${segment(task_id)}`, {
      method: "DELETE",
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Task ${task_id} deleted successfully`,
        },
      ],
    };
  },
);

// Tool: List Lists
server.registerTool(
  "list_lists",
  {
    annotations: {
      title: "List Lists",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "List all lists in a workspace, optionally filtered by folder",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
      folder_id: resourceIdSchema
        .optional()
        .describe("Optional folder ID to filter by"),
    }),
  },
  async ({ workspace_id, folder_id }) => {
    const endpoint = folder_id
      ? `/folders/${segment(folder_id)}/lists`
      : `/workspaces/${segment(workspace_id)}/lists`;

    const lists = await makeApiRequest<any[]>(endpoint);

    const listText = lists
      .map(
        (list: any) =>
          `- ${list.name} (ID: ${list.id}, folder: ${list.folder_id || "None"}, position: ${list.position})`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: lists.length ? `Lists:\n${listText}` : "No lists found",
        },
      ],
    };
  },
);

// Tool: Create List
server.registerTool(
  "create_list",
  {
    annotations: {
      title: "Create List",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Create a new list in a workspace",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
      name: z.string().describe("List name"),
      folder_id: resourceIdSchema
        .optional()
        .describe("Optional folder ID"),
      icon: z.string().optional().describe("Icon name"),
      color: z.string().optional().describe("Color value"),
    }),
  },
  async (args) => {
    const data = await makeApiRequest<any>(`/lists`, {
      method: "POST",
      body: JSON.stringify(args),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `List created successfully!\n\nID: ${data.id}\nName: ${data.name}\nPosition: ${data.position}`,
        },
      ],
    };
  },
);

// Tool: Update List
server.registerTool(
  "update_list",
  {
    annotations: {
      title: "Update List",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Update an existing list",
    inputSchema: z.object({
      list_id: resourceIdSchema.describe("The list ID"),
      name: z.string().optional().describe("List name"),
      folder_id: resourceIdSchema
        .optional()
        .describe("Folder ID (null to unassign)"),
      icon: z.string().optional().describe("Icon name"),
      color: z.string().optional().describe("Color value"),
    }),
  },
  async ({ list_id, ...updates }) => {
    const data = await makeApiRequest<any>(`/lists/${segment(list_id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `List updated successfully!\n\nID: ${data.id}\nName: ${data.name}`,
        },
      ],
    };
  },
);

// Tool: Delete List
server.registerTool(
  "delete_list",
  {
    annotations: {
      title: "Delete List",
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
    description: "Delete a list by ID",
    inputSchema: z.object({
      list_id: resourceIdSchema.describe("The list ID"),
    }),
  },
  async ({ list_id }) => {
    await makeApiRequest<any>(`/lists/${segment(list_id)}`, {
      method: "DELETE",
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `List ${list_id} deleted successfully`,
        },
      ],
    };
  },
);

// Tool: List Folders
server.registerTool(
  "list_folders",
  {
    annotations: {
      title: "List Folders",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "List all folders in a workspace",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
    }),
  },
  async ({ workspace_id }) => {
    const folders = await makeApiRequest<any[]>(
      `/workspaces/${segment(workspace_id)}/folders`,
    );

    const folderList = folders
      .map(
        (folder: any) =>
          `- ${folder.name} (ID: ${folder.id}, position: ${folder.position})`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: folders.length ? `Folders:\n${folderList}` : "No folders found",
        },
      ],
    };
  },
);

// Tool: Create Folder
server.registerTool(
  "create_folder",
  {
    annotations: {
      title: "Create Folder",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Create a new folder in a workspace",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
      name: z.string().describe("Folder name"),
      icon: z.string().optional().describe("Icon name"),
      color: z.string().optional().describe("Color value"),
    }),
  },
  async (args) => {
    const data = await makeApiRequest<any>(`/folders`, {
      method: "POST",
      body: JSON.stringify(args),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Folder created successfully!\n\nID: ${data.id}\nName: ${data.name}\nPosition: ${data.position}`,
        },
      ],
    };
  },
);

// Tool: Update Folder
server.registerTool(
  "update_folder",
  {
    annotations: {
      title: "Update Folder",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Update an existing folder",
    inputSchema: z.object({
      folder_id: resourceIdSchema.describe("The folder ID"),
      name: z.string().optional().describe("Folder name"),
      icon: z.string().optional().describe("Icon name"),
      color: z.string().optional().describe("Color value"),
    }),
  },
  async ({ folder_id, ...updates }) => {
    const data = await makeApiRequest<any>(`/folders/${segment(folder_id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Folder updated successfully!\n\nID: ${data.id}\nName: ${data.name}`,
        },
      ],
    };
  },
);

// Tool: Delete Folder
server.registerTool(
  "delete_folder",
  {
    annotations: {
      title: "Delete Folder",
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
    description: "Delete a folder by ID",
    inputSchema: z.object({
      folder_id: resourceIdSchema.describe("The folder ID"),
    }),
  },
  async ({ folder_id }) => {
    await makeApiRequest<any>(`/folders/${segment(folder_id)}`, {
      method: "DELETE",
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Folder ${folder_id} deleted successfully`,
        },
      ],
    };
  },
);

// Tool: List Comments
server.registerTool(
  "list_comments",
  {
    annotations: {
      title: "List Comments",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "List all comments on a task",
    inputSchema: z.object({
      task_id: resourceIdSchema.describe("The task ID"),
    }),
  },
  async ({ task_id }) => {
    const comments = await makeApiRequest<any[]>(`/tasks/${segment(task_id)}/comments`);

    const commentList = comments
      .map(
        (comment: any) =>
          `- ${comment.author?.name || "Unknown"} (${new Date(comment.created_at).toLocaleString()}): ${comment.content}`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: comments.length
            ? `Comments:\n${commentList}`
            : "No comments found",
        },
      ],
    };
  },
);

// Tool: Create Comment
server.registerTool(
  "create_comment",
  {
    annotations: {
      title: "Create Comment",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Create a comment on a task",
    inputSchema: z.object({
      task_id: resourceIdSchema.describe("The task ID"),
      content: z.string().describe("Comment content (HTML supported)"),
    }),
  },
  async ({ task_id, content }) => {
    const data = await makeApiRequest<any>(`/tasks/${segment(task_id)}/comments`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Comment created successfully!\n\nID: ${data.id}\nAuthor: ${data.name || "Unknown"}\nContent: ${data.content}`,
        },
      ],
    };
  },
);

// Tool: List Statuses
server.registerTool(
  "list_statuses",
  {
    annotations: {
      title: "List Statuses",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "List all statuses in a workspace, ordered by position",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
    }),
  },
  async ({ workspace_id }) => {
    const statuses = await makeApiRequest<any[]>(
      `/workspaces/${segment(workspace_id)}/statuses`,
    );

    const statusList = statuses
      .map(
        (s: any) =>
          `- ${s.name} (ID: ${s.id}, category: ${s.category}, color: ${s.color || "none"}, position: ${s.position})`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: statuses.length
            ? `Statuses:\n${statusList}`
            : "No statuses found",
        },
      ],
    };
  },
);

// Tool: Create Status
server.registerTool(
  "create_status",
  {
    annotations: {
      title: "Create Status",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Create a new status in a workspace (requires owner or admin role)",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
      name: z.string().describe("Status name"),
      category: z
        .enum(["pending", "active", "done", "completed", "cancelled"])
        .describe("Status category"),
      icon: z.string().optional().describe("Icon name"),
      color: z.string().optional().describe("Color value"),
    }),
  },
  async (args) => {
    const data = await makeApiRequest<any>(`/statuses`, {
      method: "POST",
      body: JSON.stringify(args),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Status created successfully!\n\nID: ${data.id}\nName: ${data.name}\nCategory: ${data.category}\nPosition: ${data.position}`,
        },
      ],
    };
  },
);

// Tool: Update Status
server.registerTool(
  "update_status",
  {
    annotations: {
      title: "Update Status",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Update an existing status (requires owner or admin role)",
    inputSchema: z.object({
      status_id: resourceIdSchema.describe("The status ID"),
      name: z.string().optional().describe("Status name"),
      category: z
        .enum(["pending", "active", "done", "completed", "cancelled"])
        .optional()
        .describe("Status category"),
      icon: z.string().optional().describe("Icon name"),
      color: z.string().optional().describe("Color value"),
      position: z.number().optional().describe("Display position (integer)"),
    }),
  },
  async ({ status_id, ...updates }) => {
    const data = await makeApiRequest<any>(`/statuses/${segment(status_id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Status updated successfully!\n\nID: ${data.id}\nName: ${data.name}\nCategory: ${data.category}`,
        },
      ],
    };
  },
);

// Tool: Delete Status
server.registerTool(
  "delete_status",
  {
    annotations: {
      title: "Delete Status",
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
    description:
      "Delete a status by ID (requires owner or admin role). If tasks use this status, provide reassign_to.",
    inputSchema: z.object({
      status_id: resourceIdSchema.describe("The status ID to delete"),
      reassign_to: resourceIdSchema
        .optional()
        .describe(
          "Status ID to reassign tasks to before deleting (required if tasks use this status)",
        ),
    }),
  },
  async ({ status_id, reassign_to }) => {
    const endpoint = reassign_to
      ? `/statuses/${segment(status_id)}?reassign_to=${encodeURIComponent(reassign_to)}`
      : `/statuses/${segment(status_id)}`;

    await makeApiRequest<any>(endpoint, { method: "DELETE" });

    return {
      content: [
        {
          type: "text" as const,
          text: `Status ${status_id} deleted successfully`,
        },
      ],
    };
  },
);

// Tool: List Labels
server.registerTool(
  "list_labels",
  {
    annotations: {
      title: "List Labels",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "List all labels in a workspace, ordered alphabetically",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
    }),
  },
  async ({ workspace_id }) => {
    const labels = await makeApiRequest<any[]>(
      `/workspaces/${segment(workspace_id)}/labels`,
    );

    const labelList = labels
      .map((l: any) => `- ${l.name} (ID: ${l.id}, color: ${l.color || "none"})`)
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: labels.length ? `Labels:\n${labelList}` : "No labels found",
        },
      ],
    };
  },
);

// Tool: Create Label
server.registerTool(
  "create_label",
  {
    annotations: {
      title: "Create Label",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Create a new label in a workspace",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
      name: z.string().describe("Label name"),
      color: z.string().optional().describe("Color value"),
    }),
  },
  async (args) => {
    const data = await makeApiRequest<any>(`/labels`, {
      method: "POST",
      body: JSON.stringify(args),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Label created successfully!\n\nID: ${data.id}\nName: ${data.name}\nColor: ${data.color || "none"}`,
        },
      ],
    };
  },
);

// Tool: Update Label
server.registerTool(
  "update_label",
  {
    annotations: {
      title: "Update Label",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description: "Update an existing label (requires owner or admin role)",
    inputSchema: z.object({
      label_id: resourceIdSchema.describe("The label ID"),
      name: z.string().optional().describe("Label name"),
      color: z.string().optional().describe("Color value"),
    }),
  },
  async ({ label_id, ...updates }) => {
    const data = await makeApiRequest<any>(`/labels/${segment(label_id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: `Label updated successfully!\n\nID: ${data.id}\nName: ${data.name}`,
        },
      ],
    };
  },
);

// Tool: Delete Label
server.registerTool(
  "delete_label",
  {
    annotations: {
      title: "Delete Label",
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
    description: "Delete a label by ID (requires owner or admin role)",
    inputSchema: z.object({
      label_id: resourceIdSchema.describe("The label ID"),
    }),
  },
  async ({ label_id }) => {
    await makeApiRequest<any>(`/labels/${segment(label_id)}`, { method: "DELETE" });

    return {
      content: [
        {
          type: "text" as const,
          text: `Label ${label_id} deleted successfully`,
        },
      ],
    };
  },
);

// Tool: List Custom Fields
server.registerTool(
  "list_custom_fields",
  {
    annotations: {
      title: "List Custom Fields",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "List all custom fields defined in a workspace. Returns each field's ID, name, type, config, position, and list/folder scope (`is_scope_restricted`, `granted_folder_ids`, `list_overrides`). Task responses only include fields that apply to the task's list. Use field IDs when setting custom_fields values in create_task or update_task.",
    inputSchema: z.object({
      workspace_id: resourceIdSchema.describe("The workspace ID"),
    }),
  },
  async ({ workspace_id }) => {
    const fields = await makeApiRequest<any[]>(
      `/workspaces/${segment(workspace_id)}/custom-fields`,
    );

    const fieldList = fields
      .map((f: any) => {
        const scope = f.is_scope_restricted
          ? `, scope: ${f.granted_folder_ids?.length ?? 0} folder(s), ${f.list_overrides?.length ?? 0} list override(s)`
          : ", scope: all lists";
        return `- ${f.name} (ID: ${f.id}, type: ${f.type}, position: ${f.position}${scope}${f.config ? `, config: ${JSON.stringify(f.config)}` : ""})`;
      })
      .join("\n");

    return {
      content: [
        {
          type: "text" as const,
          text: fields.length
            ? `Custom fields:\n${fieldList}`
            : "No custom fields defined",
        },
      ],
    };
  },
);

server.registerTool(
  "redeem_agent_invite",
  {
    annotations: {
      title: "Redeem Agent Invite",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Redeem an account-level agent invite (headless). Requires invite_hash from Settings → Agents and a display name. Returns a one-time arca_agent_* API key that may span multiple workspace grants.",
    inputSchema: z.object({
      invite_hash: inviteHashSchema.describe(
        "Secret hash from the agent invite link",
      ),
      name: z.string().describe("Display name for the agent in the workspace"),
    }),
  },
  async ({ invite_hash, name }) => {
    const base = API_BASE_URL.replace(/\/api\/v1\/?$/, "/api");
    const response = await fetch(
      `${base}/agent-invites/${encodeURIComponent(invite_hash)}/redeem`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      },
    );
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Redeem failed");
    }
    return {
      content: [
        {
          type: "text" as const,
          text: `Agent "${data.agentName}" ready. Granted workspaces: ${(data.grantedWorkspaceIds ?? []).join(", ") || "see Arca settings"}. Set ARCA_API_KEY to the returned apiKey (shown once):\n${data.apiKey}`,
        },
      ],
    };
  },
);

server.registerTool(
  "list_agent_assignments",
  {
    annotations: {
      title: "List Agent Assignments",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "List tasks assigned to the authenticated agent across all granted workspaces (optional workspace_id filter). Requires arca_agent_* API key.",
    inputSchema: z.object({
      workspace_id: resourceIdSchema
        .optional()
        .describe("Optional workspace ID to filter assignments"),
    }),
  },
  async ({ workspace_id }) => {
    const qs =
      workspace_id != null && workspace_id !== ""
        ? `?workspaceId=${encodeURIComponent(workspace_id)}`
        : "";
    const data = await makeApiRequest<{ tasks: unknown[] }>(
      `/agent/assignments${qs}`,
    );
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(data.tasks, null, 2),
        },
      ],
    };
  },
);

server.registerTool(
  "post_agent_task_results",
  {
    annotations: {
      title: "Post Agent Task Results",
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Post work results on an assigned task (comment, status, description). Requires arca_agent_* key.",
    inputSchema: z.object({
      task_id: z.number().describe("Task ID"),
      comment: z.string().optional(),
      status_id: z.number().optional(),
      description: z.string().optional(),
    }),
  },
  async ({ task_id, comment, status_id, description }) => {
    const result = await makeApiRequest<{ success: boolean }>(
      `/agent/assignments/${task_id}/results`,
      {
        method: "POST",
        body: JSON.stringify({
          comment,
          statusId: status_id,
          description,
        }),
      },
    );
    return {
      content: [
        { type: "text" as const, text: result.success ? "Results posted" : "Failed" },
      ],
    };
  },
);

// Start the server with STDIO transport
async function main() {
  const transport = new StdioServerTransport();

  await server.connect(transport);

  console.error("Arca MCP Server running on stdio");
  console.error(
    API_KEY!.startsWith("arca_agent_")
      ? "Agent API key configured"
      : "API key configured",
  );
}

main().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
