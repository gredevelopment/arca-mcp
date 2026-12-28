# Arca ChatGPT / Codex plugin package

This folder contains the OpenAI plugin submission package for Arca's hosted MCP server.

## Package layout

- `package/plugin.json` — Agent Plugins manifest with OpenAI interface, review cases, and publication metadata.
- `package/mcp.json` — Remote MCP connection using Streamable HTTP and OAuth with Dynamic Client Registration.
- `package/assets/icon.png` and `package/assets/logo.png` — 512×512 Arca app icons.
- `arca-1.0.0.zip` — Upload archive with the files above at the ZIP root.

## Sample demo data required by review cases

Create these in the dedicated reviewer/demo Arca account before recording the demo or submitting:

1. Workspace: `Arca Plugin Demo`
2. List in that workspace: `Launch Plan`
3. Default statuses: `To Do`, `In Progress`, `Done`
4. Tasks in `Launch Plan`:
   - `Draft launch announcement` — status `In Progress`, priority `High`, description: `Draft the public announcement for the Arca plugin launch.`
   - `Prepare demo recording` — status `To Do`, priority `Medium`, description: `Record a short walkthrough of connecting Arca and tracking a task.`
   - `Review pricing page` — status `Done`, priority `Low`, description: `Check pricing details before launch.`

Reset the demo data before each full review run because write test cases create a task and a comment.

## Deploy before uploading

1. Publish `arca-mcp@1.5.6` (adds tool safety annotations and the attachment download-URL handling already in this repo). Do not publish until the local diff has been reviewed.
2. Update the hosted bridge dependency and lockfile:

   ```bash
   cd ../arca-http-mcp
   npm install arca-mcp@1.5.6
   npm test
   ```

   On macOS, three pre-existing Linux `/proc` process-metrics tests fail; the OAuth and challenge tests should pass.

3. Commit and push `arca-mcp` and `arca-http-mcp`, then redeploy the hosted bridge at `https://mcp.getarca.app`.
4. Confirm the live bridge reports `1.5.6` and exposes tool annotations during the OpenAI tool scan.
5. Initially the bridge returns 404 for `/.well-known/openai-apps-challenge` because `OPENAI_APPS_CHALLENGE_TOKEN` is unset. After uploading the ZIP, copy the challenge token from the OpenAI dashboard, set it in the bridge environment, redeploy, and verify:

   ```bash
   curl -s https://mcp.getarca.app/.well-known/openai-apps-challenge
   ```

## OpenAI dashboard steps

1. Upload `arca-1.0.0.zip` at https://platform.openai.com/plugins using the verified business account.
2. Complete domain verification with the challenge token described above.
3. Connect the MCP server via OAuth using the dedicated demo/reviewer account, then run the tool scan.
4. Enter reviewer credentials only in the dashboard Review details. Never add credentials or reviewer instructions to the ZIP.
5. Add an accessible demo recording URL showing OAuth connection and a few prompts/tool calls. The recording URL is intentionally omitted from the ZIP until the video is ready; it is required before final review submission.
6. Confirm the 5 positive and 3 negative review cases still match the demo data, then submit for review.

If the demo data or review prompts change, edit `package/plugin.json` and rebuild the archive:

```bash
cd chatgpt-plugin/package
zip -r ../arca-1.0.0.zip plugin.json mcp.json assets
```

Metadata and review-case changes require uploading a new ZIP and a new review.