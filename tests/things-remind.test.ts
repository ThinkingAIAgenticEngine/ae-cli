import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const space = "space-fixture";
const thing = "thing-fixture";
const root = mkdtempSync(join(tmpdir(), "things-remind-"));
const requests: Record<string, unknown>[] = [];
let responseMode = "ok";
const success = (data: unknown) => JSON.stringify({ ok: true, data });
let successfulReply: (data: Record<string, unknown>) => string = success;

const server = createServer(async (req, res) => {
  const path = new URL(req.url!, "http://localhost").pathname;
  if (path.endsWith("/things/v1/target")) {
    res.end(JSON.stringify({ ok: true, data: { agentSpaceId: space } }));
    return;
  }
  if (
    !path.endsWith(`/things/v1/agent-spaces/${space}/things/${thing}/remind`)
  ) {
    res.writeHead(404).end();
    return;
  }
  assert.equal(req.method, "POST");
  assert.equal(req.headers["cli-token"], "cli_remind_fixture");
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  requests.push(body);
  if (responseMode === "disconnect") {
    req.socket.destroy();
  } else if (responseMode !== "ok") {
    const status = responseMode === "THING_FORBIDDEN" ? 403 : 409;
    res
      .writeHead(status)
      .end(JSON.stringify({ ok: false, error: { code: responseMode } }));
  } else {
    const data = body.dryRun
      ? {
          dryRun: true,
          userIds: [...body.userIds].sort(),
          recipientCount: body.userIds.length,
        }
      : {
          commandId: body.commandId,
          recipientCount: body.userIds.length,
          operationLogId: "log-a",
          sentAt: "2026-12-02T00:00:00Z",
          changed: true,
        };
    res.end(successfulReply(data));
  }
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const cli = (flags: string[]) =>
  new Promise<{ status: number; out: string; err: string }>((resolve) => {
    execFile(
      process.execPath,
      [
        "--import",
        "tsx",
        "src/index.ts",
        "--no-update-check",
        "--host",
        host,
        "--format",
        "json",
        "things",
        "remind",
        "--id",
        thing,
        "--agent-space-id",
        space,
        ...flags,
      ],
      {
        timeout: 20000,
        env: {
          ...process.env,
          HOME: root,
          SANDBOX_RUNTIME_ROOT: root,
          TE_AGENT_CONVERSATION_ID: "",
        },
      },
      (error, out, err) =>
        resolve({ status: error ? Number(error.code ?? 1) : 0, out, err }),
    );
  });
try {
  mkdirSync(join(root, ".ae-config"));
  writeFileSync(
    join(root, ".ae-config", "cli-token.json"),
    JSON.stringify({ url: host, token: "cli_remind_fixture" }),
  );
  const recipients = ["--user-id", "u2", "--user-id", "u1", "--user-id", "u2"];
  const invalid = await cli(["--dry-run"]);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.err + invalid.out, /user-id/);
  const bad = await cli(["--user-id", "../other", "--dry-run"]);
  assert.notEqual(bad.status, 0);
  assert.match(bad.err + bad.out, /valid recipient identifier/);
  assert.equal(requests.length, 0);

  const preview = await cli([
    ...recipients,
    "--dry-run",
    "--command-id",
    randomUUID(),
  ]);
  assert.equal(preview.status, 0, preview.err);
  assert.deepEqual(JSON.parse(preview.out).data, {
    dryRun: true,
    userIds: ["u1", "u2"],
    recipientCount: 2,
  });
  assert.deepEqual(requests[0], { dryRun: true, userIds: ["u2", "u1"] });

  responseMode = "disconnect";
  const lost = await cli(recipients);
  assert.notEqual(lost.status, 0);
  const commandId = String(requests[1].commandId);
  assert.match(commandId, /^[a-f0-9-]{36}$/i);
  assert.match(lost.err + lost.out, new RegExp(`--command-id ${commandId}`));
  responseMode = "ok";
  const retry = await cli([...recipients, "--command-id", commandId]);
  assert.equal(retry.status, 0, retry.err);
  assert.equal(JSON.parse(retry.out).data.recipientCount, 2);
  assert.deepEqual(requests[1], { commandId, userIds: ["u2", "u1"] });
  assert.deepEqual(requests[2], requests[1]);

  for (const [code, message] of [
    ["THING_REMINDER_RECIPIENT_CHANGED", /recipient list changed/],
    ["THING_FORBIDDEN", /cannot access/],
    ["THING_READ_ONLY", /read-only/],
    ["THING_COMMAND_CONFLICT", /already used/],
  ] as const) {
    responseMode = code;
    const refused = await cli([...recipients, "--command-id", commandId]);
    assert.notEqual(refused.status, 0);
    assert.match(refused.err + refused.out, new RegExp(code));
    assert.match(refused.err + refused.out, message);
  }
  responseMode = "ok";
  const invalidReplies: [
    string,
    boolean,
    (data: Record<string, unknown>) => string,
  ][] = [
    ["empty receipt", false, () => success({})],
    ["empty response", false, () => ""],
    ["HTML", false, () => "<html>unexpected private response</html>"],
    ["malformed JSON", false, () => '{"ok":true,"data":'],
    [
      "wrong command",
      false,
      (data) => success({ ...data, commandId: randomUUID() }),
    ],
    ["wrong count", false, (data) => success({ ...data, recipientCount: 1 })],
    ["no change", false, (data) => success({ ...data, changed: false })],
    [
      "missing operation log",
      false,
      (data) => success({ ...data, operationLogId: "" }),
    ],
    [
      "invalid sent time",
      false,
      (data) => success({ ...data, sentAt: "yesterday" }),
    ],
    [
      "invalid calendar date",
      false,
      (data) => success({ ...data, sentAt: "2026-02-31T10:11:12Z" }),
    ],
    ["empty preview", true, () => success({})],
    ["HTML preview", true, () => "<html>unexpected private response</html>"],
    [
      "no preview marker",
      true,
      (data) => success({ ...data, dryRun: undefined }),
    ],
    [
      "wrong preview count",
      true,
      (data) => success({ ...data, recipientCount: "2" }),
    ],
    [
      "different recipients",
      true,
      (data) => success({ ...data, userIds: ["u1", "u3"] }),
    ],
    [
      "duplicate recipients",
      true,
      (data) => success({ ...data, userIds: ["u1", "u1"] }),
    ],
  ];
  for (const [name, dryRun, reply] of invalidReplies) {
    successfulReply = reply;
    const res = await cli(dryRun ? [...recipients, "--dry-run"] : recipients);
    assert.notEqual(res.status, 0, name);
    const output = res.err + res.out;
    assert.doesNotMatch(output, /unexpected private response/);
    if (dryRun) {
      assert.match(output, /could not confirm.*preview/i, name);
      assert.doesNotMatch(output, /--command-id/);
    } else {
      const submittedId = requests.at(-1)!.commandId;
      assert.match(output, new RegExp(`--command-id ${submittedId}`), name);
    }
  }
  console.log(
    "PASS things remind CLI batch preview, submission, retry and errors",
  );
} finally {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(root, { recursive: true, force: true });
}
