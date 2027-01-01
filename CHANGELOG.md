# Changelog

All notable changes to the Arca MCP Server will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.5.10] - 2027-01-01

### Fixed

- MCP initialize `serverInfo.version` now reads the package version from `package.json` at runtime instead of the stale hardcoded `1.5.7`, so it matches the published package version.
- Added a server-info test asserting that `serverInfo.version` matches `package.json`.

## [1.5.9] - 2027-01-01

### Changed

- `create_task` and `update_task` now accept and forward `parent_task_id` for creating and reparenting subtasks; pass `null` on `update_task` to detach a subtask from its parent.
- Added subtask guidance to `SERVER_INSTRUCTIONS` and the README tool reference.
- Added a subtask test suite covering `parent_task_id` forwarding on POST and PATCH, `null` detach, and malformed ID rejection.

## [1.5.8] - 2027-01-01

### Changed

- Release-triggered npm publishing workflow and release rules added. No runtime behavior changes from 1.5.7.

## [1.5.7] - 2026-12-29

### Changed

- Re-release of 1.5.6 with committed repository history and matching release tag. No runtime behavior changes from 1.5.6.

## [1.5.6] - 2026-12-28

### Changed

- Add explicit MCP tool annotations (`title`, `readOnlyHint`, `destructiveHint`, `openWorldHint`) to all 31 tools for OpenAI plugin directory review and safer client behavior.

## [1.5.1] - 2026-12-16

### Changed

- Document account-level agents (Settings → Agents): one `arca_agent_*` key per principal across multiple workspace grants.
- `list_agent_assignments` accepts optional `workspace_id` filter; redeem response lists `grantedWorkspaceIds`.

## [1.5.0] - 2026-12-15

### Added

- **AI agent principals:** `redeem_agent_invite`, `list_agent_assignments`, and `post_agent_task_results` tools for `arca_agent_*` API keys.
- Server instructions for human vs agent API key types.

## [1.3.0] - 2026-04-17

### Added

**Assignee Support in Task Creation:**

- **`assignee_ids` parameter** added to `create_task` tool — Pass an array of user ID strings to assign members to a task at creation time
- **Updated tool description** to mention calling `list_members` first to resolve user IDs before creating tasks
- **Assignees shown in response** — The success message now includes the names of assigned users

To assign users when creating a task:

1. Call `list_members` with the workspace ID to get user IDs
2. Pass the desired IDs as `assignee_ids` in `create_task`

Invalid or non-member IDs are silently ignored.

## [1.2.1] - 2026-04-13

### Changed

**Simplified Task Creation:**

- **Removed `workspace_id` parameter** from `create_task` tool — The workspace is now automatically derived from the `list_id`, eliminating redundant input
- **Updated tool description** to clarify that only `list_id` is required for task creation
- **Updated server instructions** to reflect the simplified workflow pattern

This change makes the API more intuitive and reduces the number of required parameters when creating tasks.

## [1.2.0] - 2026-04-13

### Added

**Smart Tool Chaining & LLM Guidance:**

- **Server Instructions Prompt** — Comprehensive usage instructions registered as an MCP prompt (`server_instructions`) that guide LLMs to make intelligent multi-step decisions
- **Enhanced Tool Descriptions** — Key tools now include explicit workflow guidance:
  - `list_workspaces` — Explicitly instructs LLMs to use this first when users provide workspace names instead of IDs
  - `list_tasks` — Clarifies its dual role for listing and searching tasks by title
  - `create_task` — Suggests calling `list_statuses` first for better context

**What This Means:**

Instead of telling users "workspace name is not supported," LLMs will now automatically:

1. Call `list_workspaces` to resolve the workspace name to an ID
2. Use that ID in the subsequent tool call
3. Return results seamlessly

This applies to common scenarios like:

- _"Show me tasks in My Project workspace"_ → Auto-resolves workspace name
- _"Create a task in Development workspace"_ → Finds workspace ID first
- _"Update the 'Fix bug' task"_ → Searches for task by title, then updates

The instructions cover:

- Architecture overview (workspace-centric design)
- ID resolution strategies
- Multi-step workflow patterns
- Data relationships
- Common user request patterns
- Error handling best practices
- DO/DON'T guidelines for LLMs

## [1.0.0] - 2026-04-08

### Added

Initial release of the Arca MCP Server for Claude Desktop and MCP-compatible LLMs.

- **STDIO Transport** — Runs locally on user's machine via `npx arca-mcp`
- **npm Distribution** — Install with a single command, no setup required
- **Direct API Integration** — Authenticates to Arca API with user's personal API key

#### Available Tools

**Workspace Management:**

- `list_workspaces` — List all accessible workspaces
- `get_workspace` — Get detailed workspace information

**Task Management:**

- `list_tasks` — List tasks with optional list filtering
- `get_task` — Get detailed task information with full metadata
- `create_task` — Create new tasks with title, description, priority, status, dates
- `update_task` — Update task properties (title, description, priority, status, dates, list)
- `delete_task` — Delete tasks permanently

**List Management:**

- `list_lists` — List all lists in a workspace or folder
- `create_list` — Create new lists with optional folder assignment
- `update_list` — Update list properties and move between folders
- `delete_list` — Delete lists (cascades to contained tasks)

**Folder Management:**

- `list_folders` — List all folders in a workspace
- `create_folder` — Create new folders with name, icon, color
- `update_folder` — Update folder properties
- `delete_folder` — Delete folders (cascades to lists and tasks)

**Comment Management:**

- `list_comments` — List all comments on a task
- `create_comment` — Add comments to tasks (HTML supported)

#### Features

- ✅ **Zero-config installation** — Works immediately with `npx`
- ✅ **Secure authentication** — API key stays on user's machine
- ✅ **Type-safe** — Full TypeScript support with Zod validation
- ✅ **Error handling** — User-friendly error messages
- ✅ **ISC License** — Open source and free to use

#### Requirements

- Node.js 16 or higher
- Arca account with API access
- Claude Desktop or MCP-compatible client

- API keys required for all operations
- Environment variable-based configuration (no hardcoded secrets)
- HTTPS-only communication with Arca API
- Bearer token authentication

### Documentation

- Complete README with setup and usage instructions
- Example Claude for Desktop configuration
- Tool descriptions for all 20 available tools
- Troubleshooting guide
