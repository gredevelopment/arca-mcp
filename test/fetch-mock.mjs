// Preload for regression tests: replace global fetch so no request leaves the
// process and record each attempted request to MOCK_FETCH_LOG.
import { appendFileSync } from "node:fs";

globalThis.fetch = async (input, init = {}) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const method = (init.method ?? "GET").toUpperCase();
  appendFileSync(process.env.MOCK_FETCH_LOG, `${JSON.stringify({ method, url })}\n`);

  const pathname = new URL(url).pathname;
  if (method === "DELETE") {
    // Production DELETE endpoints return 204 No Content with an empty body.
    return new Response(null, { status: 204 });
  }
  let body = [];
  if (pathname.endsWith("/agent/assignments")) {
    body = { tasks: [] };
  } else if (pathname.endsWith("/results")) {
    body = { success: true };
  } else if (pathname.includes("/agent-invites/")) {
    body = {
      agentName: "Test Agent",
      grantedWorkspaceIds: [12],
      apiKey: "arca_agent_returned_key",
    };
  }

  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
