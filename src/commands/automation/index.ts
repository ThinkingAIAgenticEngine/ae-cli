import { detectCliLocale } from "../../tracking/i18n/locale.js";
import { randomUUID } from "node:crypto";
import {
  signalSettings,
  usesEventInput,
  sendEvent,
  waitForSignal,
} from "./signal.js";
import { readSignalResponse } from "./signal-errors.js";
import { currentAgentSpaceId } from "../../core/agent-space-context.js";
import {
  CliApiError,
  CliValidationError,
  PermissionError,
} from "../../core/errors.js";
import { resolveWorkspaceTarget } from "../workspace/target.js";
import type { Command, Flag, RuntimeContext } from "../../framework/types.js";
import {
  fetchSigned,
  parseResponse,
  TeAgentApiError,
} from "../../core/te-agent-client.js";

const base = "/api/cli/automation/v1";
const flag = (
  name: string,
  desc: string,
  type: Flag["type"] = "string",
  required = false,
): Flag => ({ name, desc, type, required });
const idFlag = flag("id", "Automation ID from list or create", "string", true);
const typeFlag = flag(
  "target-type",
  "agent | team; identifies the existing target on update",
  "string",
  true,
);
const scopeFlag = flag(
  "agent-space-id",
  "Explicit space; otherwise current AgentSpace, then personal space",
);
const runFlag = flag(
  "run-id",
  "Execution ID from run or runs list",
  "string",
  true,
);
const pageFlags = [
  flag("limit", "Page size, 1-100 (default 20)", "number"),
  flag("cursor", "Opaque nextCursor from the previous page"),
];
const waitFlags = [
  flag(
    "wait",
    "Wait for the Run result; webhook sends also wait for dispatch under the same deadline",
    "boolean",
  ),
  flag("timeout", "Wait timeout in seconds, 1-86400 (default 300)", "number"),
];
const requestFlag = flag(
  "command-id",
  "Manual execution request ID; for a webhook send use the event ID and original content",
);
const signalFlags = [
  flag("queue-policy", "Webhook busy policy: queue or skip"),
  flag(
    "hmac-enabled",
    "Require an HMAC signature in addition to the bearer token: true or false",
    "json",
  ),
  {
    ...flag(
      "ip-allowlist",
      "Accepted sender IPs or CIDRs as a JSON array; [] clears the restriction",
      "json",
    ),
    sensitive: true,
  },
];
const revisionFlag = flag(
  "expected-auth-revision",
  "Auth revision from webhook get",
  "number",
  true,
);
const receiptFlag = flag(
  "receipt-id",
  "AE receipt ID from a previously accepted event",
  "string",
  true,
);
const configFlags = [
  typeFlag,
  flag("name", "Automation name"),
  {
    ...flag("message", "Task instructions; an empty string clears it"),
    sensitive: true,
  },
  flag("clear-message", "Clear task instructions explicitly", "boolean"),
  flag("trigger-type", "scheduled | manual | signal (Agent only)"),
  flag("status", "active | paused"),
  flag(
    "cron-expression",
    "Five-field hourly, daily, weekly or monthly schedule",
  ),
  flag("schedule-kind", "hourly | daily | weekly | monthly"),
  flag("time", "HH:mm in server timezone"),
  flag("minute", "Hourly minute, 0-59", "number"),
  flag("weekday", "Weekly day, 0=Sunday through 6=Saturday", "number"),
  flag(
    "weekdays",
    "Weekly days as JSON array, 0=Sunday through 6=Saturday",
    "json",
  ),
  flag(
    "day-of-month",
    "Monthly day, 1-31; missing dates are skipped",
    "number",
  ),
  flag(
    "days-of-month",
    'Monthly days as JSON array: integers 1-31 or "L" for last day; missing dates are skipped',
    "json",
  ),
  flag("model", "Agent model configuration ID; null clears the override"),
  flag(
    "effort",
    "Agent reasoning depth: adaptive (default on create), low, medium, high, max. Adaptive clears the override; Team ignores this flag.",
  ),
  flag("reuse-conversation", "Agent: true | false", "json"),
  flag("thing-id", "Thing ID in the same workspace to link to a single-Agent automation"),
  {
    ...flag("scope", "Team data scope JSON; null clears it", "json"),
    sensitive: true,
  },
  flag(
    "channels",
    "Agent or Team notification channel array; [] clears external notifications",
    "json",
  ),
  flag("feishu-chat-id", "Feishu destination; null clears it"),
  flag("lark-chat-id", "Lark destination; null clears it"),
  flag("slack-channel-id", "Slack destination; null clears it"),
  flag(
    "save-to-knowledge-base-id",
    "Team output knowledge base ID; null clears it",
  ),
];
function enumValue(value: string, values: string[], name: string) {
  if (value && !values.includes(value))
    throw new Error(`--${name} must be ${values.join(" | ")}`);
}
function range(value: number, min: number, max: number, name: string) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`--${name} must be an integer from ${min} to ${max}`);
  return value;
}
function key(ctx: RuntimeContext, name: string) {
  const value = ctx.str(name);
  if (!value || value.length > 191)
    throw new Error(`${name} must be a non-empty ID of at most 191 characters`);
  return encodeURIComponent(value);
}
export function configuration(
  ctx: RuntimeContext,
  create: boolean,
): Record<string, unknown> {
  const targetType = ctx.str("targetType");
  enumValue(targetType, ["agent", "team"], "target-type");
  if (!targetType) throw new Error("--target-type is required");
  const result: Record<string, unknown> = {};
  if (create) {
    result.targetType = targetType;
    result[targetType === "agent" ? "agentId" : "teamId"] = decodeURIComponent(
      key(ctx, targetType === "agent" ? "agentId" : "teamId"),
    );
  }
  for (const name of ["name", "message", "triggerType", "status"]) {
    if (ctx.str(name)) result[name] = ctx.str(name);
  }
  if (ctx.bool("clearMessage")) {
    if (ctx.str("message")) throw new Error("Use --message or --clear-message");
    result.message = "";
  }
  const thingId = ctx.str("thingId");
  const hasThingId = ctx.has?.("thingId") ?? Boolean(thingId);
  const clearThing = ctx.bool("clearThing");
  if (hasThingId || clearThing) {
    if (targetType !== "agent")
      throw new CliValidationError("Thing linking requires a single-Agent automation.");
    if (create && clearThing)
      throw new CliValidationError("--clear-thing is only available on update.");
    if (hasThingId && clearThing)
      throw new CliValidationError("Use --thing-id or --clear-thing, not both.");
    if (hasThingId && !/^[A-Za-z0-9_-]{1,191}$/.test(thingId))
      throw new CliValidationError("--thing-id must be a valid Thing ID.");
    result.primaryThingId = clearThing ? null : thingId;
  }
  if (create && ctx.str(targetType === "agent" ? "teamId" : "agentId"))
    throw new Error("Specify only the selected target ID");
  if (create && !ctx.str("name").trim()) throw new Error("--name is required");
  const name = ctx.str("name");
  if (name && !name.trim()) throw new Error("--name must not be blank");
  if (targetType === "team") {
    if (name.length > 191 || Array.from(name.replace(/\s/g, "")).length > 50)
      throw new Error(
        "--name must contain at most 50 non-whitespace characters (191 raw code units)",
      );
  } else if (name.trim().length > 100) {
    throw new Error("--name must contain at most 100 characters");
  }
  enumValue(
    ctx.str("triggerType"),
    ["scheduled", "manual", "signal"],
    "trigger-type",
  );
  if (ctx.str("triggerType") === "signal") {
    if (!create)
      throw new CliValidationError(
        "A webhook trigger cannot change. Use automation webhook update for its settings.",
      );
    if (targetType !== "agent")
      throw new CliValidationError(
        "Signal automations require a single Agent.",
      );
    if (!ctx.str("message").trim())
      throw new CliValidationError(
        "A webhook automation requires task instructions in --message.",
      );
    if (
      ctx.str("cronExpression") ||
      ctx.str("scheduleKind") ||
      ctx.bool("triggerImmediately")
    )
      throw new CliValidationError(
        "Signal automations run only when an event is received. Omit schedule and immediate-run flags.",
      );
    if (ctx.str("commandId"))
      throw new CliValidationError(
        "Use --idempotency-key for signal creation.",
      );
    Object.assign(result, signalSettings(ctx));
  } else if (
    Object.keys(signalSettings(ctx)).length ||
    ctx.str("idempotencyKey")
  ) {
    throw new CliValidationError(
      "Webhook settings and --idempotency-key require --trigger-type signal.",
    );
  }
  if (
    ctx.str("idempotencyKey") &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      ctx.str("idempotencyKey"),
    )
  )
    throw new CliValidationError("--idempotency-key must be a UUID.");
  enumValue(ctx.str("status"), ["active", "paused"], "status");
  const kind = ctx.str("scheduleKind"),
    cron = ctx.str("cronExpression");
  enumValue(kind, ["hourly", "daily", "weekly", "monthly"], "schedule-kind");
  if (kind && cron) throw new Error("Use --schedule-kind or --cron-expression");
  if (
    !kind &&
    (["time", "minute", "weekday", "dayOfMonth"].some((name) =>
      ctx.str(name),
    ) ||
      ctx.json("weekdays") !== undefined ||
      ctx.json("daysOfMonth") !== undefined)
  )
    throw new Error("Schedule details require --schedule-kind");
  if (
    (kind &&
      (ctx.str("weekday") || ctx.json("weekdays") !== undefined) &&
      kind !== "weekly") ||
    (kind &&
      (ctx.str("dayOfMonth") || ctx.json("daysOfMonth") !== undefined) &&
      kind !== "monthly") ||
    (kind && ctx.str("minute") && kind !== "hourly")
  )
    throw new Error("Schedule field is not applicable to this frequency");
  if (kind) {
    const dateSelection = (
      single: string,
      multiple: string,
      min: number,
      max: number,
      label: string,
      allowLastDay = false,
    ) => {
      const values = ctx.json(multiple);
      if (values === undefined)
        return {
          [single]: range(ctx.optionalNum(single) ?? NaN, min, max, label),
        };
      if (ctx.optionalNum(single) !== undefined)
        throw new Error(`Use --${label} or its plural array, not both`);
      if (
        !Array.isArray(values) ||
        !values.length ||
        values.length > max - min + 1 + Number(allowLastDay) ||
        values.some(
          (value) =>
            !(allowLastDay && value === "L") &&
            (!Number.isInteger(value) || value < min || value > max),
        )
      )
        throw new Error(
          `${multiple} must be a non-empty JSON array of integers from ${min} to ${max}${allowLastDay ? ' or "L" for last day' : ""}`,
        );
      return {
        [multiple]: [...new Set(values)].sort(
          (a, b) => (a === "L" ? 32 : a) - (b === "L" ? 32 : b),
        ),
      };
    };
    const schedule: Record<string, unknown> = { kind };
    if (kind === "hourly")
      schedule.minute = range(ctx.optionalNum("minute") ?? 0, 0, 59, "minute");
    else {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(ctx.str("time")))
        throw new Error("--time must use HH:mm");
      schedule.time = ctx.str("time");
      if (kind === "weekly")
        Object.assign(
          schedule,
          dateSelection("weekday", "weekdays", 0, 6, "weekday"),
        );
      if (kind === "monthly")
        Object.assign(
          schedule,
          dateSelection(
            "dayOfMonth",
            "daysOfMonth",
            1,
            31,
            "day-of-month",
            true,
          ),
        );
    }
    result.schedule = schedule;
  }
  if (cron) {
    const parts = cron.trim().split(/\s+/);
    const validNumber = (v: string, a: number, b: number) =>
      /^\d+$/.test(v) && Number(v) >= a && Number(v) <= b;
    const validDays = (v: string, a: number, b: number, allowLastDay = false) =>
      v.split(",").length <= b - a + 1 + Number(allowLastDay) &&
      v
        .split(",")
        .every(
          (day) => (allowLastDay && day === "L") || validNumber(day, a, b),
        );
    const [m, h, d, mo, w] = parts;
    if (
      parts.length !== 5 ||
      !validNumber(m, 0, 59) ||
      !(h === "*" || validNumber(h, 0, 23)) ||
      mo !== "*" ||
      !(d === "*" || validDays(d, 1, 31, true)) ||
      !(w === "*" || validDays(w, 0, 6)) ||
      (d !== "*" && w !== "*") ||
      (h === "*" && (d !== "*" || w !== "*"))
    )
      throw new Error(
        "--cron-expression must specify an hourly, daily, weekly or monthly schedule",
      );
    result.cronExpression = cron;
  }
  if (
    create &&
    (ctx.str("triggerType") || "scheduled") === "scheduled" &&
    !kind &&
    !cron
  )
    throw new Error("Scheduled automation requires a schedule");
  const effort = ctx.str("effort");
  const hasEffort = ctx.has?.("effort") ?? Boolean(effort);
  if (hasEffort && targetType === "agent") {
    if (!["adaptive", "low", "medium", "high", "max"].includes(effort))
      throw new CliValidationError(
        "--effort must be adaptive | low | medium | high | max",
      );
    result.effort = effort === "adaptive" ? null : effort;
  }
  const agentNames = ["model", "reuseConversation"];
  const teamNames = ["scope", "saveToKnowledgeBaseId"];
  const notificationNames = [
    "channels",
    "feishuChatId",
    "larkChatId",
    "slackChannelId",
  ];
  for (const name of [...agentNames, ...teamNames, ...notificationNames]) {
    const json = ["scope", "channels", "reuseConversation"].includes(name);
    const value = json ? ctx.json(name) : ctx.str(name) || undefined;
    if (value === undefined) continue;
    if (
      !notificationNames.includes(name) &&
      (agentNames.includes(name) ? "agent" : "team") !== targetType
    )
      throw new Error(`${name} is not applicable to ${targetType} automations`);
    if (name === "reuseConversation" && typeof value !== "boolean")
      throw new Error("--reuse-conversation must be true or false");
    if (
      name === "channels" &&
      (!Array.isArray(value) ||
        value.some(
          (v) =>
            ![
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
            ].includes(v),
        ))
    )
      throw new Error(
        "--channels must contain supported notification channels",
      );
    if (
      name === "scope" &&
      value !== null &&
      (typeof value !== "object" || Array.isArray(value))
    )
      throw new Error("--scope must be an object or null");
    result[name === "scope" ? "scopeJson" : name] =
      name === "scope"
        ? value === null
          ? null
          : JSON.stringify(value)
        : value === "null"
          ? null
          : value;
  }
  if (!create && !Object.keys(result).length) {
    const onlyTeamEffort =
      targetType === "team" &&
      hasEffort &&
      !configFlags.some(
        ({ name }) =>
          name !== "target-type" && name !== "effort" && ctx.has?.(name),
      );
    if (!onlyTeamEffort) throw new Error("No fields to update");
  }
  if (create) result.triggerImmediately = ctx.bool("triggerImmediately");
  return result;
}
async function query(ctx: RuntimeContext, list = false, typed = false) {
  const p = new URLSearchParams();
  let spaceId = ctx.str("agentSpaceId").trim() || currentAgentSpaceId();
  if (!spaceId && process.env.TE_AGENT_CONVERSATION_ID?.trim()) {
    spaceId = (await resolveWorkspaceTarget(ctx)).agentSpaceId;
  }
  if (spaceId) p.set("agentSpaceId", spaceId);
  if (typed && ctx.str("targetType"))
    p.set("targetType", ctx.str("targetType"));
  if (list)
    for (const k of [
      "limit",
      "cursor",
      "status",
      "q",
      "targetType",
      "triggerType",
    ])
      if (ctx.str(k)) p.set(k, ctx.str(k));
  return p.size ? `?${p}` : "";
}
async function request(
  ctx: RuntimeContext,
  method: Action["method"],
  path: string,
  body?: unknown,
): Promise<any> {
  const endpoint = path.slice(base.length).split("?")[0];
  const triggerType = ctx.str("triggerType");
  const signal =
    (!endpoint && triggerType === "signal") ||
    /^\/[^/]+\/(?:webhook|events)(?:\/|$)/.test(endpoint);
  const locale = signal
    ? "en"
    : method === "POST"
      ? detectCliLocale()
      : undefined;
  const response = await fetchSigned({
    method,
    path,
    body: body === undefined ? undefined : JSON.stringify(body),
    authMode: "cli-token",
    hostOverride: ctx.hostOverride ? ctx.hostOverride() : ctx.host(),
    headers: locale ? { "Accept-Language": locale } : undefined,
  });
  // An update carries the proposed trigger. Only the immutable target identifies a Team.
  if (!signal && ctx.str("targetType") === "team")
    return parseResponse(response, "Main app returned");
  return readSignalResponse(response, {
    shared: !signal,
    stopRun: method === "POST" && /\/runs\/[^/]+\/stop$/.test(endpoint),
    clearMessage: ctx.bool("clearMessage"),
    changingTrigger: method === "PATCH" && Boolean(triggerType),
    receiptId: ctx.str("receiptId"),
    runId: ctx.str("runId"),
  });
}

function withDryRun(path: string) {
  return `${path}${path.includes("?") ? "&" : "?"}dryRun=true`;
}

async function withExpectedThingBinding(
  ctx: RuntimeContext,
  path: string,
  body: Record<string, unknown>,
) {
  const task = await request(ctx, "GET", path);
  if (!task.thingBinding)
    throw new CliApiError("This server does not expose automation Thing bindings.", {
      code: "AUTOMATION_THING_BINDING_UNSUPPORTED",
      hint: "Select a host that supports automation Thing binding.",
    });
  const token = task.thingBinding.editToken;
  if (typeof token !== "string" || !token)
    throw new PermissionError(
      "You do not have permission to change the task's linked Thing.",
      "AUTOMATION_TASK_THING_EDIT_FORBIDDEN",
      "Use an editable workspace and ask the automation creator to make this change.",
    );
  return { ...body, expectedThingBinding: token };
}

function redactedPreview(method: string, path: string, body?: unknown) {
  return {
    method,
    url: path,
    ...(body === undefined ? {} : { body: { payload: "[REDACTED]" } }),
  };
}
export async function waitForRun(
  ctx: RuntimeContext,
  id: string,
  runId: string,
) {
  const deadline = Date.now() + (ctx.optionalNum("timeout") ?? 300) * 1000;
  do {
    const result = await request(
      ctx,
      "GET",
      `${base}/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/result${await query(ctx)}`,
    );
    if (result.status !== "running")
      return { ...result, executionCompleted: true, timedOut: false };
    if (Date.now() >= deadline)
      return { ...result, executionCompleted: false, timedOut: true };
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(1000, deadline - Date.now())),
    );
  } while (true);
}
type Action = {
  command: string;
  resource?: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  suffix: (ctx: RuntimeContext) => string;
  flags?: Flag[];
  body?: (ctx: RuntimeContext) => Record<string, unknown>;
  highRisk?: boolean;
  sensitiveOutput?: boolean;
  description?: string;
  list?: boolean;
  typed?: boolean;
  wait?: boolean;
};

// configuration rejects empty updates except when Team ignored the only supplied field.
function isUnchangedTeamUpdate(action: Action, body?: Record<string, unknown>) {
  return (
    action.command === "update" &&
    body !== undefined &&
    Object.keys(body).length === 0
  );
}

function ignoredEffortReceipt(ctx: RuntimeContext) {
  return ctx.str("targetType") === "team" &&
    (ctx.has?.("effort") ?? Boolean(ctx.str("effort")))
    ? { ignoredFields: ["effort"] }
    : {};
}

async function checkUnchangedTeamUpdate(ctx: RuntimeContext, path: string) {
  const detail = await request(ctx, "GET", path);
  const update = detail?.actions?.update;
  if (detail?.targetType !== "team" || typeof update?.allowed !== "boolean")
    throw new CliApiError("Unable to verify Team update permission.");
  if (!update.allowed) {
    const reason = update.reason;
    if (
      reason === "AUTOMATION_FORBIDDEN" ||
      reason === "AGENT_SPACE_PERMISSION_DENIED"
    )
      throw new PermissionError(
        "No permission to update this Team automation.",
        reason,
      );
    throw new CliApiError("This Team automation cannot be updated.", {
      code: reason,
    });
  }
  return {
    id: detail.id,
    agentSpaceId: detail.agentSpaceId,
    targetType: "team",
    unchanged: true,
    ignoredFields: ["effort"],
  };
}
const actions: Action[] = [
  {
    command: "list",
    method: "GET",
    suffix: () => "",
    flags: [
      ...pageFlags,
      flag("target-type", "Filter agent | team"),
      flag("trigger-type", "Filter scheduled | manual | signal"),
      flag("status", "Filter active | paused"),
      flag("q", "Search automation name"),
    ],
    list: true,
  },
  {
    command: "get",
    method: "GET",
    suffix: (c) => `/${key(c, "id")}`,
    flags: [idFlag],
  },
  {
    command: "create",
    method: "POST",
    suffix: () => "",
    flags: [
      ...configFlags,
      ...signalFlags,
      flag(
        "idempotency-key",
        "Creation request UUID for signal tasks; reuse the same UUID and fields after a lost response",
      ),
      flag(
        "form-link",
        "Include an editable Webhook creation form link with --dry-run; does not create the task",
        "boolean",
      ),
      flag("agent-id", "Agent target ID"),
      flag("team-id", "Team target ID"),
      flag(
        "trigger-immediately",
        "Execute once after successful creation",
        "boolean",
      ),
      requestFlag,
      ...waitFlags,
    ],
    body: (c) => configuration(c, true),
    wait: true,
  },
  {
    command: "update",
    method: "PATCH",
    suffix: (c) => `/${key(c, "id")}`,
    flags: [
      idFlag,
      ...configFlags,
      flag("clear-thing", "Remove the linked Thing from a single-Agent automation", "boolean"),
    ],
    body: (c) => configuration(c, false),
    typed: true,
  },
  ...["enable", "disable"].map((command): Action => ({
    command,
    method: "PATCH",
    suffix: (c) => `/${key(c, "id")}`,
    flags: [idFlag],
    body: () => ({ status: command === "enable" ? "active" : "paused" }),
  })),
  {
    command: "delete",
    method: "DELETE",
    suffix: (c) => `/${key(c, "id")}`,
    flags: [idFlag],
    highRisk: true,
  },
  {
    command: "run",
    method: "POST",
    suffix: (c) => `/${key(c, "id")}/run`,
    description:
      "Run a manual task or send a webhook event from a file or stdin. Each accepted event returns the automation detail path in conversationUrl and its own receiptId. Use --wait or events get to track that event.",
    flags: [
      idFlag,
      flag(
        "event-file",
        "Path to the original UTF-8 JSON event; use - for stdin",
      ),
      flag("stdin", "Read the original UTF-8 JSON event from stdin", "boolean"),
      requestFlag,
      ...waitFlags,
    ],
    body: () => ({}),
    wait: true,
  },
  {
    command: "get",
    resource: "webhook",
    method: "GET",
    suffix: (c) => `/${key(c, "id")}/webhook`,
    description:
      "Read the webhook URL, credential mask, versions, busy policy and allowed actions.",
    flags: [idFlag],
  },
  {
    command: "credential",
    resource: "webhook",
    method: "GET",
    suffix: (c) => `/${key(c, "id")}/webhook/credential`,
    description:
      "Explicitly read the current webhook secret as a task manager. Chat returns its management link.",
    flags: [idFlag],
    sensitiveOutput: true,
  },
  {
    command: "update",
    resource: "webhook",
    method: "PATCH",
    suffix: (c) => `/${key(c, "id")}/webhook`,
    description: "Update webhook settings using the revision from webhook get.",
    highRisk: true,
    flags: [idFlag, revisionFlag, ...signalFlags],
    body: (c) => {
      const changes = signalSettings(c);
      if (!Object.keys(changes).length)
        throw new CliValidationError("Specify a webhook setting to update.");
      return {
        ...changes,
        expectedAuthRevision: range(
          c.num("expectedAuthRevision"),
          1,
          Number.MAX_SAFE_INTEGER,
          "expected-auth-revision",
        ),
      };
    },
  },
  {
    command: "rotate",
    resource: "webhook",
    method: "POST",
    suffix: (c) => `/${key(c, "id")}/webhook/rotate`,
    description:
      "Rotate webhook credentials once at the observed versions. After an uncertain response, read the current versions first.",
    flags: [
      idFlag,
      revisionFlag,
      flag(
        "expected-version",
        "Credential version from webhook get",
        "number",
        true,
      ),
    ],
    highRisk: true,
    sensitiveOutput: true,
    body: (c) => ({
      expectedVersion: range(
        c.num("expectedVersion"),
        1,
        Number.MAX_SAFE_INTEGER,
        "expected-version",
      ),
      expectedAuthRevision: range(
        c.num("expectedAuthRevision"),
        1,
        Number.MAX_SAFE_INTEGER,
        "expected-auth-revision",
      ),
    }),
  },
  {
    command: "get",
    resource: "events",
    method: "GET",
    suffix: (c) => `/${key(c, "id")}/events/${key(c, "receiptId")}`,
    description:
      "Read an accepted event by receipt ID, including its current state and associated run ID.",
    flags: [idFlag, receiptFlag],
  },
  {
    command: "cancel",
    resource: "events",
    method: "POST",
    suffix: (c) => `/${key(c, "id")}/events/${key(c, "receiptId")}/cancel`,
    description: "Cancel one waiting webhook event before a run is created.",
    flags: [idFlag, receiptFlag],
    highRisk: true,
    body: () => ({}),
  },
  {
    command: "list",
    resource: "runs",
    method: "GET",
    suffix: (c) => `/${key(c, "id")}/runs`,
    flags: [idFlag, ...pageFlags],
    list: true,
  },
  ...["get", "result", "stop", "retry"].map((command): Action => ({
    command,
    resource: "runs",
    method: ["stop", "retry"].includes(command) ? "POST" : "GET",
    suffix: (c) =>
      `/${key(c, "id")}/runs/${key(c, "runId")}${command === "get" ? "" : `/${command}`}`,
    flags: [
      idFlag,
      runFlag,
      ...(command === "retry" ? [requestFlag, ...waitFlags] : []),
    ],
    body: ["stop", "retry"].includes(command) ? () => ({}) : undefined,
    highRisk: command === "stop",
    wait: command === "retry",
  })),
];
export const automationCommands: Command[] = actions.map((a) => ({
  service: "automation",
  resource: a.resource,
  command: a.command,
  sensitiveOutput: a.sensitiveOutput,
  description:
    a.description ??
    `${a.command} ${a.resource ? "an automation execution" : "Agent or team automations"} (Transitional TE REST)`,
  risk: a.highRisk ? "high-risk-write" : a.method === "GET" ? "read" : "write",
  flags: [scopeFlag, ...(a.flags ?? [])],
  validate: (ctx) => {
    a.suffix(ctx);
    a.body?.(ctx);
    if (a.command === "run" && usesEventInput(ctx)) {
      if (ctx.str("eventFile") && ctx.bool("stdin"))
        throw new CliValidationError("Use --event-file or --stdin, not both.");
      if (ctx.str("commandId"))
        throw new CliValidationError(
          "A webhook send is identified by event.id. Omit --command-id.",
        );
    }
    if (ctx.str("commandId").length > 191)
      throw new Error("--command-id must contain at most 191 characters");
    if (ctx.optionalNum("limit") !== undefined)
      range(ctx.num("limit"), 1, 100, "limit");
    if (ctx.optionalNum("timeout") !== undefined)
      range(ctx.num("timeout"), 1, 86400, "timeout");
    enumValue(ctx.str("targetType"), ["agent", "team"], "target-type");
    enumValue(ctx.str("status"), ["active", "paused"], "status");
    enumValue(
      ctx.str("triggerType"),
      ["scheduled", "manual", "signal"],
      "trigger-type",
    );
    if (
      a.command === "create" &&
      ctx.bool("wait") &&
      !ctx.bool("triggerImmediately")
    )
      throw new Error("--wait on create requires --trigger-immediately");
  },
  dryRun: async (ctx) => {
    const body = a.body?.(ctx);
    if (a.command === "run" && usesEventInput(ctx)) {
      const path = `${base}/${key(ctx, "id")}/webhook/send${await query(ctx)}`;
      return {
        request: redactedPreview("POST", path, {}),
        validation: await sendEvent(ctx, withDryRun(path), true),
      };
    }
    const signalCreate =
      a.command === "create" && body?.triggerType === "signal";
    const formLink = a.command === "create" && ctx.bool("formLink");
    if (formLink && !signalCreate)
      throw new CliValidationError(
        "--form-link requires --trigger-type signal and --dry-run.",
      );
    const requestBody: Record<string, unknown> | undefined = body && {
      ...body,
      ...(signalCreate
        ? ctx.str("idempotencyKey")
          ? { idempotencyKey: ctx.str("idempotencyKey") }
          : {}
        : a.wait
          ? { commandId: ctx.str("commandId") || randomUUID() }
          : {}),
    };
    const path = base + a.suffix(ctx) + (await query(ctx, a.list, a.typed));
    if (isUnchangedTeamUpdate(a, body)) {
      const { id, ...result } = await checkUnchangedTeamUpdate(ctx, path);
      return {
        request: redactedPreview("GET", path),
        validation: {
          dryRun: true,
          valid: true,
          operation: "update",
          automationId: id,
          ...result,
        },
      };
    }
    return {
      request: redactedPreview(a.method, path, requestBody),
      validation: {
        ...(await request(
          ctx,
          a.method,
          withDryRun(path) + (formLink ? "&formLink=true" : ""),
          a.command === "update" && requestBody?.primaryThingId !== undefined
            ? await withExpectedThingBinding(ctx, path, requestBody)
            : requestBody,
        )),
        ...ignoredEffortReceipt(ctx),
      },
    };
  },
  execute: async (ctx) => {
    if (a.command === "create" && ctx.bool("formLink"))
      throw new CliValidationError(
        "--form-link requires --dry-run. The task was not created.",
      );
    if (a.command === "run" && usesEventInput(ctx)) {
      const search = await query(ctx);
      const target = `${base}/${key(ctx, "id")}`;
      const receipt = await sendEvent(
        ctx,
        `${target}/webhook/send${search}`,
        false,
      );
      return ctx.bool("wait")
        ? waitForSignal(ctx, receipt, target, search)
        : receipt;
    }
    const body = a.body?.(ctx);
    const signalCreate =
      a.command === "create" && body?.triggerType === "signal";
    const creationKey = signalCreate
      ? ctx.str("idempotencyKey") || randomUUID()
      : undefined;
    const commandId =
      a.wait && !signalCreate
        ? ctx.str("commandId") || randomUUID()
        : undefined;
    let output;
    try {
      const path = base + a.suffix(ctx) + (await query(ctx, a.list, a.typed));
      if (isUnchangedTeamUpdate(a, body))
        return await checkUnchangedTeamUpdate(ctx, path);
      output = await request(
        ctx,
        a.method,
        path,
        a.command === "update" && body?.primaryThingId !== undefined
          ? await withExpectedThingBinding(ctx, path, body)
          : body && {
              ...body,
              ...(creationKey ? { idempotencyKey: creationKey } : {}),
              ...(commandId ? { commandId } : {}),
            },
      );
    } catch (error) {
      if (creationKey && error instanceof TeAgentApiError)
        throw new TeAgentApiError(
          error.message,
          error.status,
          error.code,
          error.body,
          error.errorType,
          [
            error.hint,
            error.status === 0 || error.status >= 500
              ? `Retry this creation with --idempotency-key ${creationKey} and the same fields.`
              : `Creation request UUID: ${creationKey}.`,
          ]
            .filter(Boolean)
            .join(" "),
          error.details,
        );
      if (
        commandId &&
        a.command !== "create" &&
        error instanceof TeAgentApiError &&
        !["SIGNAL_EVENT_REQUIRED", "SIGNAL_RETRY_UNSUPPORTED"].includes(
          error.code ?? "",
        )
      )
        throw new TeAgentApiError(
          error.message,
          error.status,
          error.code,
          error.body,
          error.errorType,
          [
            error.hint,
            `Keep command ID ${commandId}. Reuse it when checking or retrying this execution request.`,
          ]
            .filter(Boolean)
            .join(" "),
          error.details,
        );
      throw error;
    }
    if (a.command === "update" || a.command === "create")
      output = { ...output, ...ignoredEffortReceipt(ctx) };
    if (signalCreate) return { ...output, idempotencyKey: creationKey };
    if (a.resource === "webhook" && a.command === "get" && typeof output.url === "string") {
      const portal = ctx.host();
      if (portal.startsWith("https://")) {
        return { ...output, url: new URL(portal).origin + output.url };
      }
    }
    if (!a.wait) return output;
    const runId =
      a.command === "create" ? output.execution?.runId : output.runId;
    const id = a.command === "create" ? output.automation.id : ctx.str("id");
    const accepted = { ...output, commandId };
    if (!ctx.bool("wait") || !runId) return accepted;
    try {
      return { ...accepted, result: await waitForRun(ctx, id, runId) };
    } catch (error) {
      return {
        ...accepted,
        observation: {
          status: "failed",
          code:
            error instanceof TeAgentApiError
              ? error.code
              : "OBSERVATION_FAILED",
          message:
            "Execution was accepted, but result polling failed. Read the existing run; do not create or trigger again.",
          automationId: id,
          runId,
        },
      };
    }
  },
}));
export default automationCommands;
