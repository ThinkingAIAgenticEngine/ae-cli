import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { waitForSignal } from "../src/commands/automation/signal.ts";
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { detectCliLocale, setCliLocale } from "../src/tracking/i18n/locale.ts";
import {
  automationCommands,
  configuration,
  waitForRun,
} from "../src/commands/automation/index.ts";
import { setCliTokenManual } from "../src/core/cli-token.ts";
import teAgentCommands from "../src/commands/te-agent/index.ts";
import type { RuntimeContext } from "../src/framework/types.ts";
import { canPromptForConfirmation } from "../src/framework/runner.ts";
import { formatOutput } from "../src/framework/output.ts";

function context(values: Record<string, unknown> = {}): RuntimeContext {
  return {
    has: (k) =>
      Object.hasOwn(
        values,
        k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()),
      ),
    str: (k) => (values[k] === undefined ? "" : String(values[k])),
    num: (k) => Number(values[k]),
    optionalNum: (k) =>
      values[k] === undefined ? undefined : Number(values[k]),
    bool: (k) => values[k] === true,
    json: (k) => values[k],
    list: () => [],
    host: () => "https://automation-test.example",
    service: () => "automation",
    token: async () => "test",
    mcpUrl: () => undefined,
    out: async () => {},
    api: async () => {},
    communityReport: async () => {},
    localDataUpload: async () => {},
    querySql: async () => {},
    queryReportData: async () => {},
  };
}
function command(name: string, resource?: string) {
  return automationCommands.find(
    (c) => c.command === name && c.resource === resource,
  )!;
}

test("configuration preserves false, null, empty arrays and rejects cross-target fields", () => {
  assert.deepEqual(
    configuration(
      context({
        targetType: "agent",
        model: "null",
        reuseConversation: false,
        clearMessage: true,
      }),
      false,
    ),
    { model: null, reuseConversation: false, message: "" },
  );
  assert.deepEqual(
    configuration(
      context({
        targetType: "team",
        scope: null,
        channels: [],
        feishuChatId: "null",
      }),
      false,
    ),
    { scopeJson: null, channels: [], feishuChatId: null },
  );
  assert.throws(
    () => configuration(context({ targetType: "team", model: "m" }), false),
    /not applicable/,
  );
  assert.throws(
    () =>
      configuration(
        context({
          targetType: "agent",
          agentId: "a",
          teamId: "t",
          name: "A",
          triggerType: "manual",
        }),
        true,
      ),
    /only/,
  );
});
test("Agent effort is optional on create and update; adaptive clears the override", () => {
  for (const create of [true, false]) {
    const base = {
      targetType: "agent",
      agentId: "a",
      name: "A",
      triggerType: "manual",
    };
    assert.ok(!Object.hasOwn(configuration(context(base), create), "effort"));
    for (const effort of ["adaptive", "low", "medium", "high", "max"]) {
      assert.equal(
        configuration(context({ ...base, effort }), create).effort,
        effort === "adaptive" ? null : effort,
      );
    }
    for (const effort of ["", "xhigh", "null"]) {
      assert.throws(
        () => configuration(context({ ...base, effort }), create),
        /--effort/,
      );
    }
  }
});

test("Thing configuration distinguishes omission, binding and unbinding", () => {
  const agent = { targetType: "agent", agentId: "agent-1", name: "Test", triggerType: "manual" };
  assert.equal(configuration(context({ ...agent, thingId: "thing-a" }), true).primaryThingId, "thing-a");
  assert.deepEqual(
    configuration(context({ targetType: "agent", thingId: "thing-b" }), false),
    { primaryThingId: "thing-b" },
  );
  assert.deepEqual(
    configuration(context({ targetType: "agent", clearThing: true }), false),
    { primaryThingId: null },
  );
  assert.deepEqual(configuration(context({ targetType: "agent", name: "New name" }), false), {
    name: "New name",
  });
  for (const thingId of ["", "thing/a", " "]) {
    assert.throws(() => configuration(context({ ...agent, thingId }), true), /valid Thing ID/);
  }
  assert.throws(
    () => configuration(context({ ...agent, thingId: "thing-a", clearThing: true }), false),
    /not both/,
  );
  for (const input of [{ thingId: "thing-a" }, { clearThing: true }]) {
    assert.throws(
      () => configuration(context({ targetType: "team", ...input }), false),
      /single-Agent/,
    );
  }
});

test("Thing binding uses the current edit token and does not retry conflicts", async () => {
  const original = globalThis.fetch;
  const calls: { method: string; url: URL; body?: Record<string, unknown> }[] = [];
  const version = "binding-version-from-server";
  let replyStatus = 200;
  let editable = true;
  let bindingSupported = true;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (!url.pathname.endsWith("/api/cli/automation/v1/task")) return Response.json({});
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "GET")
      return Response.json({
        id: "task",
        ...(bindingSupported
          ? { thingBinding: { state: "unavailable", ...(editable ? { editToken: version } : {}) } }
          : {}),
      });
    if (replyStatus === 409)
      return Response.json({ code: "AUTOMATION_THING_BINDING_CONFLICT" }, { status: replyStatus });
    if (replyStatus === 400)
      return Response.json(
        { code: "BAD_REQUEST", error: 'Unrecognized key: "primaryThingId"' },
        { status: replyStatus },
      );
    return Response.json({ id: "task", valid: true });
  };
  try {
    const base = { id: "task", targetType: "agent", agentSpaceId: "space-a" };
    await command("update").execute!(context({ ...base, thingId: "thing-b" }));
    assert.deepEqual(calls.map((call) => call.method), ["GET", "PATCH"]);
    assert.ok(calls.every((call) => call.url.searchParams.get("agentSpaceId") === "space-a"));
    assert.deepEqual(calls[1].body, { primaryThingId: "thing-b", expectedThingBinding: version });

    calls.length = 0;
    const preview = await command("update").dryRun!(context({ ...base, clearThing: true }));
    assert.deepEqual(calls.map((call) => call.method), ["GET", "PATCH"]);
    assert.equal(calls[0].url.searchParams.has("dryRun"), false);
    assert.equal(calls[1].url.searchParams.get("dryRun"), "true");
    assert.deepEqual(calls[1].body, { primaryThingId: null, expectedThingBinding: version });
    assert.ok(!JSON.stringify(preview).includes(version));

    calls.length = 0;
    replyStatus = 409;
    await assert.rejects(command("update").execute!(context({ ...base, clearThing: true })), {
      code: "AUTOMATION_THING_BINDING_CONFLICT",
    });
    assert.deepEqual(calls.map((call) => call.method), ["GET", "PATCH"]);

    calls.length = 0;
    editable = false;
    await assert.rejects(command("update").execute!(context({ ...base, clearThing: true })), {
      code: "AUTOMATION_TASK_THING_EDIT_FORBIDDEN",
    });
    assert.deepEqual(calls.map((call) => call.method), ["GET"]);

    calls.length = 0;
    editable = true;
    bindingSupported = true;
    replyStatus = 400;
    await assert.rejects(command("update").execute!(context({ ...base, clearThing: true })), {
      code: "BAD_REQUEST",
    });
    assert.deepEqual(calls.map((call) => call.method), ["GET", "PATCH"]);
    assert.equal(calls[1].body?.primaryThingId, null);

    calls.length = 0;
    bindingSupported = false;
    await assert.rejects(command("update").execute!(context({ ...base, clearThing: true })), {
      code: "AUTOMATION_THING_BINDING_UNSUPPORTED",
    });
    assert.deepEqual(calls.map((call) => call.method), ["GET"]);

    calls.length = 0;
    replyStatus = 200;
    await command("update").execute!(context({ ...base, name: "New name" }));
    assert.deepEqual(calls.map((call) => call.method), ["PATCH"]);
    assert.deepEqual(calls[0].body, { name: "New name" });
  } finally {
    globalThis.fetch = original;
  }
});

test("binding on create is sent with the same request as task configuration", async () => {
  const original = globalThis.fetch;
  const requests: Record<string, unknown>[] = [];
  let serverSupportsBinding = true;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(init?.method, "POST");
    requests.push(JSON.parse(String(init?.body)));
    if (!serverSupportsBinding)
      return Response.json(
        { code: "BAD_REQUEST", error: 'Unrecognized key: "primaryThingId"' },
        { status: 400 },
      );
    return Response.json(
      url.searchParams.has("dryRun")
        ? { dryRun: true, valid: true }
        : { automation: { id: "task" } },
    );
  };
  try {
    const input = {
      targetType: "agent",
      agentId: "agent-a",
      name: "Test",
      message: "Process events",
      triggerType: "signal",
      thingId: "thing-a",
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
    };
    await command("create").dryRun!(context(input));
    await command("create").execute!(context(input));
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(requests[0].primaryThingId, "thing-a");
    assert.equal(requests[0].idempotencyKey, input.idempotencyKey);
    assert.ok(!Object.hasOwn(requests[0], "expectedThingBinding"));

    serverSupportsBinding = false;
    await assert.rejects(command("create").execute!(context(input)), { code: "BAD_REQUEST" });
    assert.equal(requests.length, 3);
    assert.equal(requests[2].primaryThingId, "thing-a");
  } finally {
    globalThis.fetch = original;
  }
});

test("invalid Agent effort is a CLI validation error", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "src/index.ts",
      "--no-update-check",
      "automation",
      "update",
      "--id",
      "test",
      "--target-type",
      "agent",
      "--effort",
      "xhigh",
    ],
    {
      encoding: "utf8",
      timeout: 15000,
      env: { ...process.env, TE_AGENT_CLI_CONFIG_DIR: "", TE_CLAUDE_BASE_URL: "http://127.0.0.1:9" },
    },
  );
  assert.equal(result.status, 1);
  const error = JSON.parse(result.stderr.trim()).error;
  assert.equal(error.type, "validation");
  assert.match(error.message, /--effort/);
});
test("Team ignores effort before validation; effort-only updates check scoped write permission without a PATCH", async () => {
  const original = globalThis.fetch;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  const calls: Array<{
    method: string;
    url: URL;
    body?: Record<string, unknown>;
  }> = [];
  const team = {
    id: "task",
    targetType: "team",
    agentSpaceId: "space",
    message: "private task",
    actions: { update: { allowed: true, reason: null as string | null } },
  };
  globalThis.fetch = async (url, init) => {
    calls.push({
      method: init?.method ?? "GET",
      url: new URL(String(url)),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return Response.json(init?.method === "POST" ? { automation: team } : team);
  };
  try {
    for (const mode of ["dryRun", "execute"] as const) {
      const fields = {
        id: "task",
        agentSpaceId: "space",
        targetType: "team",
        effort: "not-an-agent-level",
      };
      const create = context({
        ...fields,
        teamId: "T",
        name: "team",
        triggerType: "manual",
      });
      command("create").validate!(create);
      const created = await command("create")[mode]!(create);
      assert.deepEqual((created.validation ?? created).ignoredFields, ["effort"]);
      assert.equal(calls.at(-1)?.method, "POST");
      assert.ok(!Object.hasOwn(calls.at(-1)!.body!, "effort"));
      const update = context({ ...fields, name: "new name" });
      const mixed = await command("update")[mode]!(update);
      assert.deepEqual((mixed.validation ?? mixed).ignoredFields, ["effort"]);
      assert.notEqual((mixed.validation ?? mixed).unchanged, true);
      assert.equal(calls.at(-1)?.method, "PATCH");
      assert.deepEqual(calls.at(-1)?.body, { name: "new name" });
      const start = calls.length;
      for (const extra of [
        { name: "" },
        { status: "" },
        { clearMessage: false },
      ]) {
        await assert.rejects(
          () => command("update")[mode]!(context({ ...fields, ...extra })),
          /No fields to update/,
        );
      }
      const result = await command("update")[mode]!(context(fields));
      assert.equal(result.validation?.unchanged ?? result.unchanged, true);
      assert.deepEqual((result.validation ?? result).ignoredFields, ["effort"]);
      if (mode === "dryRun")
        assert.ok(!JSON.stringify(result).includes("private task"));
      team.actions.update = { allowed: false, reason: "AUTOMATION_FORBIDDEN" };
      await assert.rejects(() => command("update")[mode]!(context(fields)), {
        code: "AUTOMATION_FORBIDDEN",
      });
      team.actions.update = { allowed: true, reason: null };
      assert.equal(calls.length - start, 2);
      for (const { method, url, body } of calls.slice(start)) {
        assert.equal(method, "GET");
        assert.equal(url.searchParams.get("agentSpaceId"), "space");
        assert.equal(url.searchParams.get("targetType"), "team");
        assert.ok(!url.searchParams.has("dryRun"));
        assert.equal(body, undefined);
      }
    }
    assert.throws(
      () =>
        command("update").validate!(
          context({ id: "task", targetType: "team" }),
        ),
      /No fields to update/,
    );
    assert.throws(
      () =>
        command("update").validate!(
          context({
            id: "task",
            targetType: "team",
            effort: "max",
            model: "m",
          }),
        ),
      /not applicable/,
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("all frequencies and manual creation validate before normal or dry-run transport", async () => {
  const original = globalThis.fetch;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async () => Response.json({ dryRun: true, valid: true });
  try {
    for (const schedule of [
      { scheduleKind: "hourly", minute: 0 },
      { scheduleKind: "daily", time: "09:00" },
      { scheduleKind: "weekly", time: "14:35", weekday: 0 },
      { scheduleKind: "monthly", time: "14:35", dayOfMonth: 28 },
      { triggerType: "manual" },
    ]) {
      const ctx = context({
        targetType: "agent",
        agentId: "a",
        name: "A",
        ...schedule,
      });
      command("create").validate!(ctx);
      assert.equal(
        (await command("create").dryRun!(ctx)).request.method,
        "POST",
      );
    }
  } finally {
    globalThis.fetch = original;
  }
  const invalid = context({
    targetType: "agent",
    agentId: "a",
    name: "A",
    scheduleKind: "monthly",
    time: "09:00",
    dayOfMonth: 32,
  });
  assert.throws(() => command("create").validate!(invalid), /1 to 31/);
  await assert.rejects(() => command("create").dryRun!(invalid), /1 to 31/);
  assert.throws(
    () =>
      configuration(
        context({ targetType: "team", teamId: "t", name: "T" }),
        true,
      ),
    /requires a schedule/,
  );
});
test("destructive actions require confirmation and identifiers are escaped", async () => {
  assert.equal(command("delete").risk, "high-risk-write");
  assert.equal(command("stop", "runs").risk, "high-risk-write");
  const original = globalThis.fetch;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async () => Response.json({ dryRun: true, valid: true });
  try {
    const preview = await command("result", "runs").dryRun!(
      context({ id: "a/b", runId: "r?x" }),
    );
    assert.equal(
      preview.request.url,
      "/api/cli/automation/v1/a%2Fb/runs/r%3Fx/result",
    );
    const deletion = await command("delete").dryRun!(context({ id: "a/b" }));
    assert.equal(deletion.request.method, "DELETE");
    assert.equal(deletion.validation.valid, true);
  } finally {
    globalThis.fetch = original;
  }
});
test("run posts one idempotent request and wait only reads that execution", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(
      JSON.stringify(
        init?.method === "POST"
          ? { accepted: true, runId: "run-1" }
          : { status: "success", availability: "available", text: "done" },
      ),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const output = await command("run").execute(
      context({ id: "a", commandId: "request-1", wait: true }),
    );
    assert.equal(output.result.text, "done");
    assert.equal(output.result.executionCompleted, true);
    assert.equal(calls.filter((c) => c.method === "POST").length, 1);
    assert.deepEqual(calls.find((c) => c.method === "POST")?.body, {
      commandId: "request-1",
    });
    assert.ok(calls.some((c) => /\/a\/runs\/run-1\/result$/.test(c.url)));
  } finally {
    globalThis.fetch = original;
  }
});
test("wait timeout retains result and never triggers again", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        status: "running",
        runId: "r",
        availability: "pending",
      }),
      { status: 200 },
    );
  try {
    assert.deepEqual(await waitForRun(context({ timeout: 0 }), "a", "r"), {
      status: "running",
      runId: "r",
      availability: "pending",
      executionCompleted: false,
      timedOut: true,
    });
  } finally {
    globalThis.fetch = original;
  }
});

test("team names match Web Unicode and whitespace limits", () => {
  for (const name of ["字".repeat(50), "😀".repeat(50), "字 ".repeat(50)])
    assert.doesNotThrow(() =>
      configuration(
        context({
          targetType: "team",
          teamId: "t",
          name,
          triggerType: "manual",
        }),
        true,
      ),
    );
  for (const name of ["字".repeat(51), "😀".repeat(51), " ".repeat(192)])
    assert.throws(() =>
      configuration(
        context({
          targetType: "team",
          teamId: "t",
          name,
          triggerType: "manual",
        }),
        true,
      ),
    );
});
test("poll failure retains accepted execution and creation identifiers", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_url, init) =>
    init?.method === "POST"
      ? new Response(
          JSON.stringify({
            automation: { id: "a" },
            execution: { runId: "r", accepted: true },
          }),
          { status: 200 },
        )
      : new Response(JSON.stringify({ error: "unavailable" }), { status: 503 });
  try {
    const output = (await command("create").execute!(
      context({
        targetType: "agent",
        agentId: "a",
        name: "A",
        triggerType: "manual",
        triggerImmediately: true,
        wait: true,
        commandId: "c",
      }),
    )) as any;
    assert.equal(output.execution.runId, "r");
    assert.equal(output.commandId, "c");
    assert.deepEqual(
      { ...output.observation, message: undefined },
      {
        status: "failed",
        code: undefined,
        message: undefined,
        automationId: "a",
        runId: "r",
      },
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("real runtime uses user identity with or without an explicit host", async () => {
  const { createRuntimeContext } = await import("../src/framework/runner.ts");
  const root = mkdtempSync(join(tmpdir(), "automation-terminal-"));
  const host = "https://automation-test.example";
  mkdirSync(join(root, ".ae-config"));
  writeFileSync(join(root, ".ae-config", "cli-token.json"),
    JSON.stringify({ url: host, token: "cli_terminal_automation" }));
  const keys = ["TE_CLAUDE_BASE_URL", "SANDBOX_ID", "SECRET_KEY", "SANDBOX_RUNTIME_ROOT"];
  const saved = keys.map((k) => process.env[k]);
  const original = globalThis.fetch;
  const seen: Headers[] = [];
  Object.assign(process.env, {
    TE_CLAUDE_BASE_URL: `${host}/agent`,
    SANDBOX_RUNTIME_ROOT: root,
    SANDBOX_ID: "sandbox-test",
    SECRET_KEY: "test-secret",
  });
  globalThis.fetch = async (_url, init) => {
    seen.push(new Headers(init?.headers));
    return new Response("{}", { status: 200 });
  };
  try {
    const c = command("list");
    await c.execute!(createRuntimeContext(c, {}, {}));
    assert.equal(seen.at(-1)?.get("X-Sandbox-Id"), null);
    assert.equal(seen.at(-1)?.get("cli-token"), "cli_terminal_automation");
    await c.execute!(createRuntimeContext(c, {}, { host }));
    assert.equal(seen.at(-1)?.get("X-Sandbox-Id"), null);
    assert.equal(seen.at(-1)?.get("cli-token"), "cli_terminal_automation");
  } finally {
    globalThis.fetch = original;
    rmSync(root, { recursive: true, force: true });
    keys.forEach((k, i) => {
      if (saved[i] === undefined) delete process.env[k];
      else process.env[k] = saved[i];
    });
  }
});

test("blank update names fail validation before normal and dry-run transport", async () => {
  const ctx = context({ id: "a", targetType: "team", name: " " });
  assert.throws(() => command("update").validate!(ctx), /blank/);
  await assert.rejects(() => command("update").dryRun!(ctx), /blank/);
  await assert.rejects(() => command("update").execute!(ctx), /blank/);
});

test("automation dry-run performs server preflight and keeps payload redacted", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return Response.json({
      dryRun: true,
      valid: true,
      operation: "update",
      targetType: "team",
      agentSpaceId: "space",
      automationId: "a",
    });
  };
  try {
    const result = await command("update").dryRun!(
      context({ id: "a", targetType: "team", message: "secret" }),
    );
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].url,
      "https://automation-test.example/agent/api/cli/automation/v1/a?targetType=team&dryRun=true",
    );
    assert.deepEqual(calls[0].body, { message: "secret" });
    assert.deepEqual(result, {
      request: {
        method: "PATCH",
        url: "/api/cli/automation/v1/a?targetType=team",
        body: { payload: "[REDACTED]" },
      },
      validation: {
        dryRun: true,
        valid: true,
        operation: "update",
        targetType: "team",
        agentSpaceId: "space",
        automationId: "a",
      },
    });
  } finally {
    globalThis.fetch = original;
  }
});

test("Agent discovery sends the CLI language without changing the search term or identity", async () => {
  const previous = detectCliLocale();
  const original = globalThis.fetch;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  try {
    setCliLocale("ko");
    let requests = 0;
    globalThis.fetch = async (input, init) => {
      requests++;
      assert.equal(new Headers(init?.headers).get("accept-language"), "ko");
      assert.ok(new Headers(init?.headers).get("cli-token"));
      assert.equal(new URL(String(input)).searchParams.get("q"), "에이전트");
      return Response.json({ agents: [] });
    };
    const list = teAgentCommands.find((item) => item.command === "+list-agents")!;
    await list.execute!(context({ q: "에이전트" }));
    assert.equal(requests, 1);
  } finally {
    setCliLocale(previous);
    globalThis.fetch = original;
  }
});

test("Webhook form links are opt-in previews and never create tasks", async () => {
  const original = globalThis.fetch;
  const requests: URL[] = [];
  const path =
    "/tenant/agent/workspace/automations?agentSpaceId=space&create=semantic#draft=encoded";
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    return Response.json({
      valid: true,
      ...(url.searchParams.has("formLink") ? { formPath: path } : {}),
    });
  };
  try {
    const create = command("create");
    const fields = {
      agentSpaceId: "space",
      targetType: "agent",
      agentId: "chosen",
      triggerType: "signal",
      name: "Alert",
      message: "private instructions",
    };
    const preview = await create.dryRun!(
      context({ ...fields, formLink: true }),
    );
    assert.equal(preview.validation.formPath, path);
    assert.equal(requests[0].searchParams.get("dryRun"), "true");
    assert.equal(requests[0].searchParams.get("formLink"), "true");
    const standard = await create.dryRun!(context(fields));
    assert.equal(requests[1].searchParams.has("formLink"), false);
    assert.doesNotMatch(
      JSON.stringify(standard),
      /formPath|private instructions/,
    );
    await assert.rejects(
      () => create.execute!(context({ ...fields, formLink: true })),
      /requires --dry-run/,
    );
    await assert.rejects(
      () =>
        create.dryRun!(
          context({ ...fields, triggerType: "manual", formLink: true }),
        ),
      /requires --trigger-type signal/,
    );
    assert.equal(requests.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("every automation action sends a server dry-run preflight", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), method: init?.method ?? "GET" });
    return Response.json({ dryRun: true, valid: true });
  };
  const cases = [
    [command("list"), {}],
    [command("get"), { id: "a" }],
    [command("get", "webhook"), {id:"a"}],
    [command("credential", "webhook"), {id:"a"}],
    [command("update", "webhook"), {id:"a", expectedAuthRevision:3, hmacEnabled:false, ipAllowlist:[]}],
    [command("rotate", "webhook"), {id:"a", expectedVersion:2, expectedAuthRevision:3}],
    [command("get", "events"), {id:"a", receiptId:"r"}],
    [command("cancel", "events"), {id:"a", receiptId:"r"}],
    [
      command("create"),
      {
        targetType: "agent",
        agentId: "agent",
        name: "A",
        triggerType: "manual",
      },
    ],
    [command("update"), { id: "a", targetType: "agent", name: "B" }],
    [command("enable"), { id: "a" }],
    [command("disable"), { id: "a" }],
    [command("delete"), { id: "a" }],
    [command("run"), { id: "a", commandId: "run-command" }],
    [command("list", "runs"), { id: "a" }],
    [command("get", "runs"), { id: "a", runId: "r" }],
    [command("result", "runs"), { id: "a", runId: "r" }],
    [command("stop", "runs"), { id: "a", runId: "r" }],
    [
      command("retry", "runs"),
      { id: "a", runId: "r", commandId: "retry-command" },
    ],
  ] as const;
  try {
    for (const [item, values] of cases) {
      const result = await item.dryRun!(context(values));
      assert.equal(result.validation.valid, true);
      assert.equal(result.request.body?.message, undefined);
    }
    assert.equal(calls.length, cases.length);
    assert.ok(
      calls.every(
        ({ url }) => new URL(url).searchParams.get("dryRun") === "true",
      ),
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("automation errors preserve the server message code and hint", async () => {
  const original = globalThis.fetch;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async () =>
    Response.json(
      {
        code: "BAD_REQUEST",
        error: "执行目标类型不匹配",
        hint: "先查询自动化详情。",
      },
      { status: 400 },
    );
  try {
    await assert.rejects(
      () =>
        command("update").execute!(
          context({ id: "a", targetType: "team", name: "B" }),
        ),
      (error: any) =>
        error?.message === "执行目标类型不匹配" &&
        error?.code === "BAD_REQUEST" &&
        error?.hint === "先查询自动化详情。",
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("run errors provide an English recovery hint and retain the reusable command ID", async () => {
  const original = globalThis.fetch;
  setCliTokenManual("cli_test_automation", "https://automation-test.example");
  globalThis.fetch = async () =>
    Response.json(
      {
        code: "AUTOMATION_SCHEDULE_PAUSED",
        error: "自动化已暂停",
        hint: "先启用该单 Agent 自动化，再发起执行。",
      },
      { status: 409 },
    );
  try {
    await assert.rejects(
      () =>
        command("run").execute!(
          context({ id: "a", commandId: "stable-command" }),
        ),
      (error: any) =>
        error?.message === "The automation is paused." &&
        error?.code === "AUTOMATION_SCHEDULE_PAUSED" &&
        error?.hint.includes("Resume the automation") &&
        error?.hint.includes("stable-command"),
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("non-interactive high-risk writes fail immediately without --yes", () => {
  const started = Date.now();
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "src/index.ts",
      "--no-update-check",
      "automation",
      "delete",
      "--id",
      "automation-1",
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 15000,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        TE_CLAUDE_BASE_URL: "http://127.0.0.1:9",
        SANDBOX_ID: "non-interactive-test",
        SECRET_KEY: "non-interactive-secret",
      },
    },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.ok(Date.now() - started < 12000);
  assert.match(result.stderr, /CONFIRMATION_REQUIRED/);
  assert.match(result.stderr, /--yes/);
  assert.doesNotMatch(result.stderr, /Continue\?/);
  assert.doesNotMatch(result.stderr, /NETWORK_ERROR|Network request/);
});

test("interactive confirmation remains available only when both streams are TTYs", () => {
  assert.equal(
    canPromptForConfirmation({ isTTY: true }, { isTTY: true }),
    true,
  );
  assert.equal(
    canPromptForConfirmation({ isTTY: false }, { isTTY: true }),
    false,
  );
  assert.equal(
    canPromptForConfirmation({ isTTY: true }, { isTTY: false }),
    false,
  );
});

test("legacy Agent automation commands are not registered", () => {
  const retired = new Set([
    "+list-automations",
    "+create-automation",
    "+update-automation",
  ]);
  assert.deepEqual(
    teAgentCommands
      .filter((item) => retired.has(item.command))
      .map((item) => item.command),
    [],
  );
  const publishedFiles = [
    "README.md",
    "README.zh.md",
    "open-source/README.opensource.md",
    "open-source/README.opensource.zh.md",
    "skills/ae-agent/SKILL.md",
    "skills/ae-workspace/SKILL.md",
    "skills/ae-automation/SKILL.md",
    "skills/ae-automation/references/cli.md",
    "src/commands/te-agent/index.ts",
  ];
  for (const file of publishedFiles) {
    const content = readFileSync(file, "utf8");
    for (const commandName of retired)
      assert.doesNotMatch(
        content,
        new RegExp(`\\${commandName}`),
        `${file} still documents ${commandName}`,
      );
  }
});

test("legacy Agent automation invocations fail as unknown commands", () => {
  for (const retired of [
    "+list-automations",
    "+create-automation",
    "+update-automation",
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "src/index.ts",
        "--no-update-check",
        "agent",
        retired,
      ],
      { cwd: process.cwd(), encoding: "utf8", timeout: 15000 },
    );
    assert.equal(result.status, 1, `${retired}: ${result.stderr}`);
    assert.match(result.stderr, /unknown command/i);
  }
});

test("Agent and Team share all notification fields and preserve patch omission", () => {
  const channels = [
    "feishu",
    "lark",
    "slack",
    "discord",
    "dingtalk",
    "wecom",
    "mattermost",
    "google_chat",
    "zoom_chat",
    "whatsapp",
  ];
  for (const targetType of ["agent", "team"]) {
    assert.deepEqual(
      configuration(
        context({
          targetType,
          channels,
          feishuChatId: "chat-f",
          larkChatId: "chat-l",
          slackChannelId: "channel-s",
        }),
        false,
      ),
      {
        channels,
        feishuChatId: "chat-f",
        larkChatId: "chat-l",
        slackChannelId: "channel-s",
      },
    );
    assert.deepEqual(
      configuration(
        context({
          targetType,
          channels: [],
          feishuChatId: "null",
          larkChatId: "null",
          slackChannelId: "null",
        }),
        false,
      ),
      {
        channels: [],
        feishuChatId: null,
        larkChatId: null,
        slackChannelId: null,
      },
    );
    assert.deepEqual(
      configuration(context({ targetType, name: "Updated" }), false),
      { name: "Updated" },
    );
    assert.throws(
      () =>
        configuration(context({ targetType, channels: ["invalid"] }), false),
      /supported notification channels/,
    );
  }
  assert.throws(
    () => configuration(context({ targetType: "agent", scope: {} }), false),
    /not applicable/,
  );
});

test("automation uses the current session CLI identity instead of shared sandbox binding", async () => {
  const root = mkdtempSync(join(tmpdir(), "automation-session-auth-"));
  const env = {
    SANDBOX_RUNTIME_ROOT: root,
    TE_CLAUDE_BASE_URL: "http://automation-main.local",
    SANDBOX_ID: "space-sandbox",
    SANDBOX_SECRET_KEY: "sandbox-test-secret",
    TE_AGENT_CURRENT_AGENT_SPACE_ID: "space-shared",
    TE_AGENT_CONVERSATION_ID: "conversation-shared",
  };
  const previous = Object.fromEntries(
    Object.keys(env).map((k) => [k, process.env[k]]),
  );
  mkdirSync(join(root, ".ae-config"), { recursive: true });
  writeFileSync(
    join(root, ".ae-config", "cli-token.json"),
    JSON.stringify({
      url: "https://automation-user.example",
      token: "cli_current_session",
    }),
  );
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  globalThis.fetch = async (url, init) => {
    calls.push({
      url: String(url),
      headers: init?.headers as Record<string, string>,
    });
    if (String(url).includes("/workspace/v1/target"))
      return Response.json({
        ok: true,
        data: { agentSpaceId: "space-from-conversation" },
      });
    return Response.json({
      return_code: 0,
      items: [],
      valid: true,
      automation: { id: "created-automation" },
    });
  };
  try {
    Object.assign(process.env, env);
    const ctx = {
      ...context(),
      hostOverride: () => undefined,
      host: () => "https://automation-user.example",
    };
    await command("list").execute(ctx);
    const call = calls.find((c) => c.url.includes("/api/cli/automation/v1"))!;
    assert.equal(call.headers["cli-token"], "cli_current_session");
    assert.equal(call.headers["X-Sandbox-Id"], undefined);
    assert.equal(call.headers["X-Sandbox-Secret-Key"], undefined);
    assert.match(call.url, /agentSpaceId=space-shared/);
    await command("create").execute({
      ...ctx,
      ...context({
        targetType: "agent",
        agentId: "agent-1",
        name: "test",
        triggerType: "manual",
        channels: ["slack"],
      }),
      hostOverride: () => undefined,
    });
    assert.match(calls.at(-1)!.url, /agentSpaceId=space-shared/);
    await command("list").execute({
      ...ctx,
      ...context({ agentSpaceId: "space-explicit" }),
      hostOverride: () => undefined,
    });
    assert.match(calls.at(-1)!.url, /agentSpaceId=space-explicit/);
    process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID = "";
    await command("list").execute(ctx);
    assert.match(calls.at(-1)!.url, /agentSpaceId=space-from-conversation/);
    assert.ok(
      calls.some((c) => c.url.includes("conversationId=conversation-shared")),
    );
    process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID = "space-shared";
    calls.length = 0;
    globalThis.fetch = async (url, init) => {
      calls.push({
        url: String(url),
        headers: init?.headers as Record<string, string>,
      });
      return Response.json(
        { error: "Space is read-only", code: "FORBIDDEN" },
        { status: 403 },
      );
    };
    await assert.rejects(
      () => command("list").execute(ctx),
      /Space is read-only/,
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers["cli-token"], "cli_current_session");
    assert.equal(calls[0].headers["X-Sandbox-Id"], undefined);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  }
});

test("shared space conversations keep their own credentials and fail closed", async () => {
  const root = mkdtempSync(join(tmpdir(), "automation-two-users-"));
  const host = "https://two-users-automation.example";
  const keys = ["SANDBOX_RUNTIME_ROOT", "TE_AGENT_CLI_CONFIG_DIR"];
  const previous = keys.map((k) => process.env[k]);
  const { getCliToken, peekCliToken } =
    await import("../src/core/cli-token.ts");
  const shared = join(root, ".ae-config");
  const a = join(root, "conversation-a", ".ae-config", "attempt-a");
  const b = join(root, "conversation-b", ".ae-config", "attempt-b");
  for (const [dir, token] of [
    [shared, "cli_user_b"],
    [a, "cli_user_a"],
    [b, "cli_user_b"],
  ]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "cli-token.json"),
      JSON.stringify({ url: host, token }),
    );
  }
  try {
    process.env.SANDBOX_RUNTIME_ROOT = root;
    process.env.TE_AGENT_CLI_CONFIG_DIR = a;
    const firstA = getCliToken(host);
    process.env.TE_AGENT_CLI_CONFIG_DIR = b;
    const firstB = getCliToken(host);
    assert.deepEqual(await Promise.all([firstA, firstB]), [
      "cli_user_a",
      "cli_user_b",
    ]);
    process.env.TE_AGENT_CLI_CONFIG_DIR = a;
    assert.equal(await getCliToken(host), "cli_user_a");
    assert.equal(peekCliToken(host), "cli_user_a");
    await assert.rejects(
      () => getCliToken("https://unrelated.example"),
      /session.*credential/i,
    );
    rmSync(join(a, "cli-token.json"));
    await assert.rejects(() => getCliToken(host), /session.*credential/i);
    assert.equal(peekCliToken(host), undefined);
    writeFileSync(join(a, "cli-token.json"), "{}");
    await assert.rejects(() => getCliToken(host), /session.*credential/i);
  } finally {
    keys.forEach((k, i) => {
      if (previous[i] === undefined) delete process.env[k];
      else process.env[k] = previous[i];
    });
    rmSync(root, { recursive: true, force: true });
  }
});

test("multi-date schedules preserve legacy fields and validate arrays", () => {
  for (const targetType of ["agent", "team"]) {
    for (const [fields, schedule] of [
      [
        { scheduleKind: "weekly", time: "09:17", weekdays: [5, 1, 3, 1] },
        { kind: "weekly", time: "09:17", weekdays: [1, 3, 5] },
      ],
      [
        { scheduleKind: "monthly", time: "09:59", daysOfMonth: [31, 1] },
        { kind: "monthly", time: "09:59", daysOfMonth: [1, 31] },
      ],
      [
        {
          scheduleKind: "monthly",
          time: "09:17",
          daysOfMonth: ["L", 31, 1, "L"],
        },
        { kind: "monthly", time: "09:17", daysOfMonth: [1, 31, "L"] },
      ],
      [
        { scheduleKind: "monthly", time: "09:17", daysOfMonth: ["L"] },
        { kind: "monthly", time: "09:17", daysOfMonth: ["L"] },
      ],
      [
        { scheduleKind: "monthly", time: "09:01", dayOfMonth: 31 },
        { kind: "monthly", time: "09:01", dayOfMonth: 31 },
      ],
    ])
      assert.deepEqual(
        configuration(context({ targetType, ...fields }), false).schedule,
        schedule,
      );
    for (const fields of [
      { scheduleKind: "weekly", time: "09:17", weekdays: [] },
      { scheduleKind: "weekly", time: "09:17", weekdays: [7] },
      { scheduleKind: "weekly", time: "09:17", weekdays: [1], weekday: 1 },
      { scheduleKind: "monthly", time: "09:17", daysOfMonth: [0, 32] },
      { scheduleKind: "monthly", time: "09:17", daysOfMonth: ["last"] },
      {
        scheduleKind: "monthly",
        time: "09:17",
        daysOfMonth: ["L"],
        dayOfMonth: 1,
      },
      { scheduleKind: "weekly", time: "09:17", weekdays: ["L"] },
      {
        scheduleKind: "monthly",
        time: "09:17",
        daysOfMonth: [1],
        dayOfMonth: 1,
      },
      { scheduleKind: "daily", time: "09:17", weekdays: [1] },
      { weekdays: [1] },
      { weekdays: [] },
      { daysOfMonth: [] },
    ])
      assert.throws(() =>
        configuration(context({ targetType, ...fields }), false),
      );
    for (const cronExpression of [
      "17 9 * * 1,3,5",
      "59 9 1,15,31 * *",
      "17 9 L * *",
      "17 9 1,31,L * *",
    ])
      assert.equal(
        configuration(context({ targetType, cronExpression }), false)
          .cronExpression,
        cronExpression,
      );
    for (const cronExpression of [
      "17 9 * * 1,7",
      "17 9 1,32 * *",
      "17 9 * * 1,",
      "17 9 1 * 1",
      "17 9 * * L",
      "17 9 L,L, * *",
      "17 9 L-1 * *",
      "17 9 L L *",
    ])
      assert.throws(() =>
        configuration(context({ targetType, cronExpression }), false),
      );
  }
});

test("create and update expose plural JSON date flags alongside legacy numeric flags", () => {
  for (const name of ["create", "update"]) {
    for (const flag of ["weekdays", "days-of-month"])
      assert.equal(
        command(name).flags?.find((item) => item.name === flag)?.type,
        "json",
      );
    for (const flag of ["weekday", "day-of-month"])
      assert.equal(
        command(name).flags?.find((item) => item.name === flag)?.type,
        "number",
      );
  }
});

const signalReceipt = {
  receiptId: "receipt-1",
  eventId: "event-1",
  status: "accepted",
  disposition: "queued",
  eventState: "queued",
  taskState: "active",
  conversationUrl: "/tenant/agent/workspace/automations/a?agentSpaceId=space",
};

test("AE chat receives the exact management path in a compact creation receipt", async () => {
  const skill = readFileSync("skills/ae-automation/SKILL.md", "utf8");
  const reference = readFileSync("skills/ae-automation/references/cli.md", "utf8");
  const examples = [...reference.matchAll(/```json\n([\s\S]+?)\n```/g)]
    .map((match) => JSON.parse(match[1]));
  const creation = examples.find((item) => item.data?.automation);
  const task = creation.data.automation;
  const receipt = examples.find((item) => item.disposition === "skipped");
  assert.ok(task?.detailPath.startsWith("/tenant/agent/"));
  const jq = reference.match(/--jq '([^']+)'/);
  assert.ok(jq);
  const full = { automation: { ...task, message: "long input ".repeat(3000) }, execution: null };
  const actual = JSON.parse(await formatOutput(full, "json", jq[1]));
  assert.deepEqual(actual.data, creation.data);
  assert.match(skill, /chat attaches the management link from `data\.automation\.detailPath`/);
  assert.match(skill, /leave the management URL out of the answer/);
  assert.equal(receipt?.conversationUrl, task.detailPath);
  assert.ok(receipt.receiptId);
  assert.deepEqual([...new URL(task.detailPath, "https://portal.example").searchParams.keys()], ["agentSpaceId"]);
  assert.match(reference, /events get --id TASK --receipt-id RECEIPT/);
});

test("webhook get displays the endpoint on the selected HTTPS portal using the deployment path once", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ae-webhook-get-"));
  const previous = process.env.TE_AGENT_CLI_CONFIG_DIR;
  t.after(() => {
    if (previous === undefined) delete process.env.TE_AGENT_CLI_CONFIG_DIR;
    else process.env.TE_AGENT_CLI_CONFIG_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.TE_AGENT_CLI_CONFIG_DIR = dir;
  const path = "/agent/api/automation/webhook/task";
  const settings = { url: path, tokenMask: "****", canManage: true };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(settings));
  for (const host of ["https://portal.example:8443/agent", "http://service.internal/agent"]) {
    writeFileSync(join(dir, "cli-token.json"), JSON.stringify({ url: host, token: "cli_example" }));
    const ctx = { ...context({ id: "task", agentSpaceId: "space" }), host: () => host };
    const output = await command("get", "webhook").execute(ctx);
    const expectedUrl = host.startsWith("https://") ? "https://portal.example:8443" + path : path;
    assert.deepEqual(output, { ...settings, url: expectedUrl });
    const [destination, init] = fetch.mock.calls.at(-1)!.arguments;
    assert.equal(String(destination), host + "/api/cli/automation/v1/task/webhook?agentSpaceId=space");
    assert.equal(new Headers(init?.headers).get("Origin"), null);
  }
});

test("signal creation omits a request key during preview and reuses the confirmed creation UUID", async (t) => {
  const fields = {
    targetType: "agent",
    agentId: "agent",
    name: "Payment alerts",
    message: "Analyze this alert",
    triggerType: "signal",
    queuePolicy: "queue",
    hmacEnabled: false,
    ipAllowlist: [],
    agentSpaceId: "space",
  };
  const seen: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    seen.push(JSON.parse(String(init?.body)));
    return Response.json({ automation: { id: "a" }, execution: null });
  });
  const create = command("create");
  await create.dryRun!(context(fields));
  assert.equal(seen[0].idempotencyKey, undefined);
  const key = "32ac7f35-6fdc-4220-85e7-9651492f5e94";
  const accepted = await create.execute(
    context({ ...fields, idempotencyKey: key }),
  );
  assert.equal(accepted.idempotencyKey, key);
  assert.equal(seen[1].idempotencyKey, key);
  assert.equal(seen[1].commandId, undefined);
  assert.equal(seen[1].cronExpression, undefined);
  assert.deepEqual([seen[1].hmacEnabled, seen[1].ipAllowlist], [false, []]);
  for (const bad of [
    { targetType: "team", agentId: undefined, teamId: "t" },
    { scheduleKind: "daily", time: "09:00" },
    { triggerImmediately: true },
    { commandId: "manual" },
    { queuePolicy: "drop" },
    { message: " " },
    { ipAllowlist: ["ok", 1] },
    { hmacEnabled: "true" },
    { idempotencyKey: "no" },
    { triggerType: "manual" },
    { time: "09:00" },
  ])
    assert.throws(() => create.validate!(context({ ...fields, ...bad })));
  assert.throws(() => configuration(context({ ...fields, id: "a" }), false));
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("network");
  });
  await assert.rejects(
    () => create.execute(context(fields)),
    (error: any) =>
      /--idempotency-key [a-f0-9-]{36}/.test(error.hint) &&
      !/command.id/i.test(error.hint),
  );
});

test("signal file input preserves bytes and business IDs in preflight, acceptance and retry errors", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ae-event-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "event.json");
  const original =
    '{ "id":"event-1", "source":"payment", "data":{"n":9007199254740993,"文本":"收到","n2":0.0100} }\n';
  writeFileSync(file, original);
  const fields = { id: "a", agentSpaceId: "space", eventFile: file };
  const run = command("run");
  const fetch = t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(String(input));
    assert.match(url.pathname, /\/a\/webhook\/send$/);
    assert.equal(
      Buffer.from(init?.body as Uint8Array).toString("utf8"),
      original,
    );
    assert.equal(
      new Headers(init?.headers).get("content-type"),
      "application/json",
    );
    assert.equal(init?.redirect, "error");
    return url.searchParams.get("dryRun")
      ? Response.json({ dryRun: true, valid: true, operation: "send" })
      : Response.json(signalReceipt, { status: 202 });
  });
  assert.deepEqual(await run.execute(context(fields)), signalReceipt);
  const skipped = {
    ...signalReceipt,
    receiptId: "receipt-2",
    eventId: "event-2",
    eventState: "skipped",
    disposition: "skipped",
  };
  for (const receipt of [
    { ...signalReceipt, status: "duplicate" },
    skipped,
    { ...skipped, status: "duplicate" },
  ]) {
    fetch.mock.mockImplementationOnce(async () => Response.json(receipt, { status: 202 }));
    assert.deepEqual(await run.execute(context(fields)), receipt);
  }
  for (const invalidPath of [
    null,
    "https://portal.example/workspace/automations/a?agentSpaceId=space",
    "//portal.example/workspace/automations/a?agentSpaceId=space",
    signalReceipt.conversationUrl + "&receiptId=receipt-1",
    signalReceipt.conversationUrl + "&session=chat",
    "/#/workspace/automations/a?agentSpaceId=space",
    "/agent/chat?agentSpaceId=space",
    "/workspace/automations/other?agentSpaceId=space",
    "/workspace/automations/a?agentSpaceId=other",
    "/workspace/automations/a?agentSpaceId=space&agentSpaceId=space",
    "/workspace/automations/a?agentSpaceId=",
    "/workspace/automations/a",
  ]) {
    fetch.mock.mockImplementationOnce(async () =>
      Response.json({ ...skipped, conversationUrl: invalidPath }, { status: 202 }),
    );
    await assert.rejects(() => run.execute(context(fields)), { code: "INVALID_RECEIPT" });
  }
  const encodedPath = "/edge/acme/workspace/automations/a%2Fb?agentSpaceId=space%20one";
  fetch.mock.mockImplementationOnce(async () =>
    Response.json({ ...signalReceipt, conversationUrl: encodedPath }, { status: 202 }),
  );
  const scoped = await run.execute(context({ ...fields, id: "a/b", agentSpaceId: "space one" }));
  assert.equal(scoped.conversationUrl, encodedPath);
  const personalPath = "/workspace/automations/a?agentSpaceId=personal-space";
  fetch.mock.mockImplementationOnce(async () =>
    Response.json({ ...signalReceipt, conversationUrl: personalPath }, { status: 202 }),
  );
  const personal = await run.execute(context({ ...fields, agentSpaceId: undefined }));
  assert.equal(personal.conversationUrl, personalPath);
  const draft = await run.dryRun!(context(fields));
  assert.deepEqual(draft.request.body, { payload: "[REDACTED]" });
  assert.ok(!JSON.stringify(draft).includes("9007199"));
  assert.throws(
    () => run.validate!(context({ ...fields, commandId: "manual" })),
    /event.id/,
  );
  assert.throws(
    () => run.validate!(context({ ...fields, stdin: true })),
    /--event-file/,
  );
  fetch.mock.mockImplementation(async () => Response.json({valid:false}));
  await assert.rejects(() => run.dryRun!(context(fields)), (error:any) =>
    error.code === "INVALID_SIGNAL_PREFLIGHT" && !error.hint);
  for (const status of [200, 503, 429, 401]) {
    fetch.mock.mockImplementation(async () =>
      status === 200
        ? new Response("<html>login</html>")
        : Response.json(
            status === 401
              ? {
                  errorCode: "WEBHOOK_SIGNATURE_INVALID",
                  error: "invalid webhook signature",
                }
              : {},
            { status, headers: { "retry-after": "12" } },
          ),
    );
    await assert.rejects(
      () => run.execute(context(fields)),
      (error: any) => {
        if (status === 401)
          return (
            error.code === "WEBHOOK_SIGNATURE_INVALID" &&
            !/auth login/.test(error.hint ?? error.message)
          );
        assert.match(error.hint, /original event ID/);
        assert.doesNotMatch(error.hint, /command.id/i);
        return status !== 429 || /12 seconds/.test(error.hint);
      },
    );
  }
  fetch.mock.mockImplementation(async () => {
    throw new TypeError("network");
  });
  await assert.rejects(
    () => run.execute(context(fields)),
    (e: any) => e.code === "NETWORK_ERROR" && /original event ID/.test(e.hint),
  );
  const calls = fetch.mock.callCount();
  for (const bytes of [
    Buffer.alloc(256 * 1024 + 1),
    Buffer.from([0xc3, 0x28]),
    Buffer.alloc(0),
  ]) {
    writeFileSync(file, bytes);
    await assert.rejects(
      () => run.execute(context(fields)),
      /256 KiB|UTF-8|event with id/,
    );
  }
  assert.equal(fetch.mock.callCount(), calls);
});

async function invokeAutomationCli(args: string[], env: NodeJS.ProcessEnv, stdin = "") {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "src/index.ts",
      "--no-update-check",
      "--format",
      "json",
      "--yes",
      "automation",
      ...args,
    ],
    {
      env: { ...process.env, AE_CLI_NO_COMPAT_CHECK: "1", NO_COLOR: "1", ...env },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const exited = once(child, "close");
  child.stdin.end(stdin);
  const [code] = await exited;
  return { code, stdout, stderr };
}

test("real CLI accepts stdin and forwards the active task proof only to the AE webhook service", async (t) => {
  const calls: Array<{ url?: string; grant?: string; body: string }> = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({
      url: req.url,
      grant: req.headers["x-task-cli-grant"] as string | undefined,
      body: Buffer.concat(chunks).toString("utf8"),
    });
    res.writeHead(req.method === "POST" ? 202 : 200, {
      "content-type": "application/json",
    });
    res.end(
      JSON.stringify(
        req.method === "POST"
          ? signalReceipt
          : { id: "a", targetType: "agent" },
      ),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const url = "http://127.0.0.1:" + address.port;
  const dir = mkdtempSync(join(tmpdir(), "ae-event-stdin-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "token.json");
  writeFileSync(
    file,
    JSON.stringify({
      url,
      token: "cli_test_event_client",
      taskContext: {
        version: 1,
        grant: "fixture.signature",
        sandboxId: "sandbox",
        companyId: "company",
        executionId: "execution",
      },
    }),
    { mode: 0o600 },
  );
  const raw =
    '{"id":"event-1","source":"payment","data":{"x":9007199254740993}}\n';
  for (const args of [
    ["run", "--stdin"],
    ["run", "--event-file", "-"],
    ["get"],
  ]) {
    const { code, stdout, stderr } = await invokeAutomationCli(
      [...args, "--id", "a", "--agent-space-id", "space"],
      { AE_CLI_TOKEN_FILE: file, TE_AGENT_CLI_CONFIG_DIR: dir },
      args[0] === "run" ? raw : "",
    );
    assert.equal(code, 0, stderr);
    assert.equal(JSON.parse(stdout).ok, true);
    assert.ok(
      !stdout.includes("fixture.signature") &&
        !stderr.includes("fixture.signature"),
    );
  }
  assert.ok(
    calls
      .filter((c) => !c.url?.includes("webhook/send"))
      .every((c) => c.grant === undefined),
  );
  assert.deepEqual(
    calls
      .filter((c) => c.url?.includes("/api/cli/automation/v1/"))
      .map((c) => [c.url?.includes("webhook/send"), c.grant, c.body]),
    [
      [true, "fixture.signature", raw],
      [true, "fixture.signature", raw],
      [false, undefined, ""],
    ],
  );
});

test("queue and Run share a deadline; terminal events, pause and observation errors retain the receipt", async (t) => {
  const { conversationUrl: taskPath, ...eventRecord } = signalReceipt;
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const calls: string[] = [];
  const fetch = t.mock.method(globalThis, "fetch", async (input) => {
    const path = new URL(String(input)).pathname;
    calls.push(path);
    if (path.includes("/events/")) {
      now += 290_000;
      return Response.json({
        ...eventRecord,
        eventState: "dispatched",
        runId: "run-61",
      });
    }
    now += 10_000;
    return Response.json({ status: "running" });
  });
  const ctx = context({ agentSpaceId: "space" });
  const result = await waitForSignal(
    ctx,
    signalReceipt,
    "/api/cli/automation/v1/a",
    "?agentSpaceId=space",
  );
  assert.deepEqual(
    calls.map((p) => p.split("/").slice(-2).join("/")),
    ["events/receipt-1", "run-61/result"],
  );
  assert.equal(result.timedOut, true);
  assert.equal(result.receiptId, "receipt-1");
  assert.equal(result.runId, "run-61");
  assert.equal(result.conversationUrl, taskPath);
  const initialCalls = fetch.mock.callCount();
  for (const eventState of ["skipped", "failed", "cancelled"]) {
    const final = await waitForSignal(
      ctx,
      { ...signalReceipt, eventState },
      "/api/cli/automation/v1/a",
      "",
    );
    assert.equal(final.executionCompleted, false);
    assert.equal(final.timedOut, false);
    assert.equal(final.eventState, eventState);
    assert.equal(final.conversationUrl, taskPath);
  }
  const paused = await waitForSignal(
    ctx,
    { ...signalReceipt, taskState: "paused", runId: "old-run" },
    "/api/cli/automation/v1/a",
    "",
  );
  assert.equal(paused.observation?.status, "paused");
  assert.equal(paused.runId, "old-run");
  assert.equal(fetch.mock.callCount(), initialCalls);
  fetch.mock.mockImplementation(async () => Response.json({
    ...signalReceipt,eventState:"dispatched",taskState:"paused",runId:"linked-before-pause",
  }));
  const replay=await waitForSignal(ctx,{...signalReceipt,status:"duplicate",eventState:"dispatched",taskState:"paused"},"/api/cli/automation/v1/a","");
  assert.equal(replay.observation?.status,"paused");
  assert.equal(replay.runId,"linked-before-pause");
  fetch.mock.mockImplementation(async () =>
    Response.json({ status: "running", taskState: "paused" }),
  );
  const pausedAfterDispatch = await waitForSignal(
    ctx, { ...signalReceipt, runId: "running-when-paused" }, "/api/cli/automation/v1/a", "",
  );
  assert.equal(pausedAfterDispatch.taskState, "paused");
  assert.equal(pausedAfterDispatch.runId, "running-when-paused");
  assert.equal(pausedAfterDispatch.observation?.status, "paused");
  assert.equal(pausedAfterDispatch.timedOut, false);
  fetch.mock.mockImplementation(async () =>
    Response.json({ ...signalReceipt, eventId: "other" }),
  );
  assert.equal(
    (await waitForSignal(ctx, signalReceipt, "/api/cli/automation/v1/a", ""))
      .observation?.status,
    "failed",
  );
  fetch.mock.mockImplementation(async () =>
    Response.json({ status: "success", taskState: "paused", text: "done" }),
  );
  const done = await waitForSignal(
    ctx,
    { ...signalReceipt, runId: "direct-run" },
    "/api/cli/automation/v1/a",
    "",
  );
  assert.equal(done.executionCompleted, true);
  assert.equal(done.result?.text, "done");
});

test("real CLI reports English webhook errors and preserves receipts and business output", async (t) => {
  const creationId = "7052c648-8f22-48c5-b1e2-1734d638fa2d";
  const webhookError = (errorCode: string, error: string, extra = {}) => ({
    errorCode,
    error,
    ...extra,
  });
  const missingRun = {
    status: 404,
    body: { code: "AUTOMATION_RUN_NOT_FOUND", type: "not_found", error: "执行记录不存在" },
  };
  const responses: Record<string, { status: number; body: unknown; retryAfter?: string }> = {
    "GET /member/webhook/credential": {
      status: 403,
      body: webhookError("AUTOMATION_FORBIDDEN", "需要任务管理权限"),
    },
    "POST /": {
      status: 409,
      body: {
        code: "CREATE_REQUEST_CONFLICT",
        type: "api",
        error: "同一创建请求的输入已变化",
        hint: "请检查创建参数",
      },
    },
    "POST /task/webhook/rotate": {
      status: 409,
      body: webhookError("CREDENTIAL_VERSION_CONFLICT", "版本或认证设置已变化，请刷新后重试"),
    },
    "POST /task/events/receipt-1/cancel": {
      status: 409,
      body: webhookError("ALREADY_DISPATCHED", "事件已经开始运行", { runId: "run-已派发" }),
    },
    "POST /invalid/webhook/send": {
      status: 400,
      body: webhookError("INVALID_EVENT", "事件缺少必填字段"),
    },
    "POST /signature/webhook/send": {
      status: 401,
      body: webhookError("WEBHOOK_SIGNATURE_INVALID", "签名无效或已过期", { hint: "请检查签名" }),
    },
    "POST /limited/webhook/send": {
      status: 429,
      retryAfter: "12",
      body: webhookError("RATE_LIMITED", "接收额度已满，请按等待秒数重投", { retryable: true }),
    },
    "GET /future/webhook": {
      status: 409,
      body: webhookError("FUTURE_RULE", "未公开的服务端细节", {
        hint: "未公开的提示",
        secret: "private-diagnostic-marker",
      }),
    },
    "POST /manual/run": {
      status: 409,
      body: { code: "SIGNAL_EVENT_REQUIRED", type: "api", error: "触发式任务须提供原始事件" },
    },
    "PATCH /task": {
      status: 400,
      body: {
        code: "INVALID_SIGNAL_CONFIG",
        type: "validation",
        error: "触发式任务必须指定任务指令",
      },
    },
    "PATCH /trigger-change": {
      status: 400,
      body: {
        code: "BAD_REQUEST",
        type: "validation",
        error: "触发式任务不支持修改执行类型或时间",
      },
    },
    "PATCH /notifications": {
      status: 400,
      body: {
        code: "AUTOMATION_NOTIFICATION_UNAVAILABLE",
        type: "validation",
        error: "通知渠道缺少企业绑定",
      },
    },
    "POST /task/runs/completed/stop": {
      status: 409,
      body: { code: "AUTOMATION_RUN_NOT_ACTIVE", type: "api", error: "只有运行中的任务可以停止" },
    },
    "GET /new-rule/runs/unknown": {
      status: 409,
      body: {
        code: "FUTURE_SHARED_RULE",
        type: "api",
        error: "新规则拒绝请求",
        hint: "请检查内部诊断",
        details: {
          receiptId: "receipt-已受理",
          eventId: "event-x",
          privateDiagnostic: "unpublished-shared-diagnostic",
        },
      },
    },
    "POST /task/runs/active/stop": {
      status: 403,
      body: { code: "AUTOMATION_FORBIDDEN", type: "permission", error: "无权操作该自动化" },
    },
    "GET /linked": {
      status: 200,
      body: { id: "linked", thingBinding: { editToken: "a".repeat(64) } },
    },
    "PATCH /linked": {
      status: 409,
      body: { code: "AUTOMATION_THING_BINDING_CONFLICT", error: "事项关联已变化" },
    },
    "GET /read-only": {
      status: 200,
      body: { id: "read-only", thingBinding: { state: "unavailable" } },
    },
    "PATCH /legacy": {
      status: 400,
      body: {
        code: "BAD_REQUEST",
        type: "validation",
        error: "The legacy title is too long.",
        hint: "Use the 100-character title limit.",
        details: { field: "name" },
      },
    },
    "POST /unobserved/webhook/send": {
      status: 202,
      body: { ...signalReceipt, conversationUrl: "/agent/workspace/automations/unobserved?agentSpaceId=space" },
    },
    "GET /unobserved/events/receipt-1": {
      status: 404,
      body: { code: "EVENT_NOT_FOUND", type: "not_found", error: "回执不存在或无权访问" },
    },
    "POST /observed/webhook/send": {
      status: 202,
      body: { ...signalReceipt, conversationUrl: "/agent/workspace/automations/observed?agentSpaceId=space" },
    },
    "GET /observed/events/receipt-1": {
      status: 200,
      body: { ...signalReceipt, eventState: "dispatched", runId: "run-result" },
    },
    "GET /observed/runs/run-result/result": {
      status: 200,
      body: { status: "success", text: "原始业务结果 🍎" },
    },
    "GET /observed/runs/missing": missingRun,
    "GET /observed/runs/missing/result": missingRun,
  };
  const prefix = "/api/cli/automation/v1";
  const calls = new Map<string, string>();
  const triggerChanges: Array<{ triggerType: string; dryRun: boolean }> = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const key = `${req.method} ${path.slice(path.indexOf(prefix) + prefix.length) || "/"}`;
    const bytes: Buffer[] = [];
    for await (const chunk of req) bytes.push(chunk);
    const response = path.includes(prefix) ? responses[key] : { status: 200, body: {} };
    if (path.includes(prefix)) calls.set(key, Buffer.concat(bytes).toString("utf8"));
    if (key === "PATCH /trigger-change") {
      const { triggerType } = JSON.parse(calls.get(key)!);
      triggerChanges.push({ triggerType, dryRun: url.searchParams.get("dryRun") === "true" });
    }
    res.writeHead(response?.status ?? 404, {
      "Content-Type": "application/json",
      ...(response?.retryAfter ? { "Retry-After": response.retryAfter } : {}),
    });
    res.end(JSON.stringify(response?.body ?? { error: "unexpected test route" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  );
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const dir = mkdtempSync(join(tmpdir(), "ae-webhook-error-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    AE_CLI_TOKEN: "cli_loopback_fixture",
    AE_CLI_TOKEN_HOST: `http://127.0.0.1:${address.port}`,
    TE_AGENT_CLI_CONFIG_DIR: dir,
  };
  const raw = '{"id":"event-1","source":"测试","data":{"amount":9007199254740993}}\n';
  const run = (args: string[], stdin = "") =>
    invokeAutomationCli([...args, "--agent-space-id", "space"], env, stdin);
  async function failure(args: string[], code: string, type: string, guidance: RegExp, input = "") {
    const result = await run(args, input);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.equal(result.stdout, "");
    const envelope = JSON.parse(result.stderr);
    assert.equal(envelope.ok, false);
    const error = envelope.error;
    assert.equal(error.code, code);
    assert.equal(error.type, type);
    assert.ok(error.message.length > 0);
    assert.match(error.hint, guidance);
    assert.doesNotMatch(`${error.message} ${error.hint}`, /[\u3400-\u9fff]/u);
    return error;
  }
  await t.test("Thing flags preserve conflict and permission errors at the CLI entry point", async () => {
    const args = ["update", "--target-type", "agent"];
    await failure([...args, "--id", "linked", "--thing-id", "thing-b"],
      "AUTOMATION_THING_BINDING_CONFLICT", "api", /review/i);
    assert.deepEqual(JSON.parse(calls.get("PATCH /linked")!), {
      primaryThingId: "thing-b",
      expectedThingBinding: "a".repeat(64),
    });
    await failure([...args, "--id", "read-only", "--clear-thing", "--dry-run"],
      "AUTOMATION_TASK_THING_EDIT_FORBIDDEN", "permission", /creator/i);
    assert.ok(calls.has("GET /read-only"));
    assert.ok(!calls.has("PATCH /read-only"));
  });
  await t.test("ordinary member credential denial retains permission classification", async () => {
    const error = await failure(
      ["webhook", "credential", "--id", "member"],
      "AUTOMATION_FORBIDDEN",
      "permission",
      /creator|administrator/i,
    );
    assert.equal(error.details.httpStatus, 403);
    assert.match(error.message, /permission/i);
    assert.doesNotMatch(error.hint, /auth login/i);
  });
  await t.test(
    "update preflight and execution do not infer the current trigger from its requested replacement",
    async () => {
      for (const triggerType of ["manual", "scheduled"]) {
        for (const flags of [[], ["--dry-run"]]) {
          const error = await failure(
            [
              "update",
              "--id",
              "trigger-change",
              "--target-type",
              "agent",
              "--trigger-type",
              triggerType,
              ...flags,
            ],
            "BAD_REQUEST",
            "validation",
            /automation get/i,
          );
          assert.equal(error.details.httpStatus, 400);
        }
      }
      assert.deepEqual(triggerChanges, [
        { triggerType: "manual", dryRun: false },
        { triggerType: "manual", dryRun: true },
        { triggerType: "scheduled", dryRun: false },
        { triggerType: "scheduled", dryRun: true },
      ]);
    },
  );
  await t.test(
    "shared requests explain known errors and safely report future service codes",
    async () => {
      const notification = await failure(
        ["update", "--id", "notifications", "--target-type", "agent", "--channels", '["slack"]'],
        "AUTOMATION_NOTIFICATION_UNAVAILABLE",
        "validation",
        /channel/i,
      );
      assert.equal(notification.details.httpStatus, 400);
      const stop = await failure(
        ["runs", "stop", "--id", "task", "--run-id", "completed"],
        "AUTOMATION_RUN_NOT_ACTIVE",
        "api",
        /runs get/i,
      );
      assert.equal(stop.details.runId, "completed");
      assert.equal(stop.details.httpStatus, 409);
      const unknown = await failure(
        ["runs", "get", "--id", "new-rule", "--run-id", "unknown"],
        "FUTURE_SHARED_RULE",
        "api",
        /current state/i,
      );
      assert.deepEqual(unknown.details, {
        httpStatus: 409,
        runId: "unknown",
        receiptId: "receipt-已受理",
        eventId: "event-x",
      });
      assert.doesNotMatch(JSON.stringify(unknown), /unpublished-shared-diagnostic/);
    },
  );
  await t.test(
    "shared update and stop explain webhook requirements and keep legacy English errors",
    async () => {
      const update = await failure(
        ["update", "--id", "task", "--target-type", "agent", "--clear-message"],
        "INVALID_SIGNAL_CONFIG",
        "validation",
        /--message/,
      );
      assert.match(update.message, /instructions/i);
      assert.equal(update.details.httpStatus, 400);
      const stop = await failure(
        ["runs", "stop", "--id", "task", "--run-id", "active"],
        "AUTOMATION_FORBIDDEN",
        "permission",
        /task creator/i,
      );
      assert.match(stop.message, /only the task creator can stop/i);
      assert.doesNotMatch(stop.hint, /administrator|login/i);
      assert.equal(stop.details.httpStatus, 403);
      assert.equal(stop.details.runId, "active");
      const legacy = await failure(
        ["update", "--id", "legacy", "--target-type", "agent", "--name", "title"],
        "BAD_REQUEST",
        "validation",
        /^Use the 100-character title limit\.$/,
      );
      assert.equal(legacy.message, "The legacy title is too long.");
      assert.deepEqual(legacy.details, { field: "name" });
    },
  );
  await t.test("confirmed creation conflict identifies the original UUID", async () => {
    const error = await failure(
      [
        "create",
        "--name",
        "我的任务",
        "--target-type",
        "agent",
        "--agent-id",
        "agent",
        "--trigger-type",
        "signal",
        "--message",
        "分析业务",
        "--idempotency-key",
        creationId,
      ],
      "CREATE_REQUEST_CONFLICT",
      "api",
      /original settings/i,
    );
    assert.ok(error.hint.includes(creationId));
    assert.doesNotMatch(error.hint, /command.id/i);
    assert.equal(JSON.parse(calls.get("POST /")!).message, "分析业务");
  });
  await t.test(
    "stale rotate and cancel errors carry their corresponding recovery actions",
    async () => {
      await failure(
        [
          "webhook",
          "rotate",
          "--id",
          "task",
          "--expected-version",
          "2",
          "--expected-auth-revision",
          "3",
        ],
        "CREDENTIAL_VERSION_CONFLICT",
        "api",
        /webhook get/,
      );
      const error = await failure(
        ["events", "cancel", "--id", "task", "--receipt-id", "receipt-1"],
        "ALREADY_DISPATCHED",
        "api",
        /runs get/,
      );
      assert.equal(error.details.runId, "run-已派发");
      assert.equal(error.details.receiptId, "receipt-1");
    },
  );
  await t.test(
    "raw send validates the event, distinguishes a signing failure, and honors Retry-After",
    async () => {
      await failure(
        ["run", "--id", "invalid", "--stdin", "--dry-run"],
        "INVALID_EVENT",
        "validation",
        /UTF-8/,
        raw,
      );
      const signature = await failure(
        ["run", "--id", "signature", "--stdin"],
        "WEBHOOK_SIGNATURE_INVALID",
        "auth",
        /signing secret/i,
        raw,
      );
      assert.doesNotMatch(signature.hint, /auth login/i);
      const limit = await failure(
        ["run", "--id", "limited", "--stdin"],
        "RATE_LIMITED",
        "api",
        /12 seconds.*original event ID/i,
        raw,
      );
      assert.deepEqual(limit.details, { httpStatus: 429, retryAfter: "12", retryable: true });
      assert.equal(calls.get("POST /limited/webhook/send"), raw);
    },
  );
  await t.test(
    "a new backend code retains its identity without exposing raw diagnostics",
    async () => {
      const error = await failure(
        ["webhook", "get", "--id", "future"],
        "FUTURE_RULE",
        "api",
        /current state/i,
      );
      assert.doesNotMatch(JSON.stringify(error), /private-diagnostic-marker/);
      await failure(
        ["run", "--id", "manual", "--dry-run"],
        "SIGNAL_EVENT_REQUIRED",
        "api",
        /--event-file or --stdin/i,
      );
    },
  );
  await t.test(
    "accepted delivery survives a failed observation, and successful Run text keeps its language",
    async () => {
      const poll = async (id: string) => {
        const result = await run(["run", "--id", id, "--stdin", "--wait"], raw);
        assert.equal(result.code, 0, result.stderr);
        const envelope = JSON.parse(result.stdout);
        assert.equal(envelope.ok, true);
        assert.equal(envelope.data.receiptId, signalReceipt.receiptId);
        assert.equal(envelope.data.eventId, signalReceipt.eventId);
        return envelope.data;
      };
      const missed = await poll("unobserved");
      assert.equal(missed.observation.status, "failed");
      assert.equal(missed.observation.code, "EVENT_NOT_FOUND");
      assert.equal(missed.observation.type, "not_found");
      assert.equal(missed.observation.details.httpStatus, 404);
      assert.match(missed.observation.hint, /receipt ID/);
      assert.doesNotMatch(missed.observation.message + missed.observation.hint, /[\u3400-\u9fff]/u);
      const done = await poll("observed");
      assert.equal(done.executionCompleted, true);
      assert.equal(done.runId, "run-result");
      assert.equal(done.result.text, "原始业务结果 🍎");
      for (const action of ["get", "result"]) {
        const missing = await failure(
          ["runs", action, "--id", "observed", "--run-id", "missing"],
          "AUTOMATION_RUN_NOT_FOUND",
          "not_found",
          /task and Run IDs/,
        );
        assert.equal(missing.details.httpStatus, 404);
        assert.equal(missing.details.runId, "missing");
      }
    },
  );
  assert.deepEqual([...calls.keys()].sort(), Object.keys(responses).sort());
});
