// Preload for subtask tests: replace global fetch so no request leaves the
// process and record method, URL and JSON body for each attempted request.
import { appendFileSync } from "node:fs";

globalThis.fetch = async (input, init = {}) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const method = (init.method ?? "GET").toUpperCase();
  const body = init.body ? JSON.parse(String(init.body)) : null;
  appendFileSync(
    process.env.MOCK_FETCH_LOG,
    `${JSON.stringify({ method, url, body })}\n`,
  );

  const pathname = new URL(url).pathname;
  let responseBody = {};
  if (pathname.endsWith("/tasks") && method === "POST") {
    responseBody = {
      id: 101,
      identifier: "GRE-101",
      title: body?.title ?? "Created task",
      priority: body?.priority ?? "medium",
      status: { name: "To Do" },
      assignees: [],
      parent_task_id: body?.parent_task_id ?? null,
    };
  } else if (/\/tasks\/[^/]+$/.test(pathname) && method === "PATCH") {
    responseBody = {
      id: 2878,
      identifier: "GRE-2878",
      title: body?.title ?? "Updated task",
      parent_task_id:
        body && Object.prototype.hasOwnProperty.call(body, "parent_task_id")
          ? body.parent_task_id
          : null,
    };
  }

  return new Response(JSON.stringify(responseBody), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
