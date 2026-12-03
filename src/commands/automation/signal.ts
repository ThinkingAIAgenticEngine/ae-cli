import { createReadStream } from "node:fs";
import { stdin } from "node:process";
import {
  fetchSigned,
  TeAgentApiError,
} from "../../core/te-agent-client.js";
import { readSignalResponse } from "./signal-errors.js";
import { CliValidationError } from "../../core/errors.js";
import type { RuntimeContext } from "../../framework/types.js";

export const eventSizeLimit = 256 * 1024;

export function signalSettings(ctx: RuntimeContext) {
  const queuePolicy = ctx.str("queuePolicy");
  const hmacEnabled = ctx.json("hmacEnabled");
  const ipAllowlist = ctx.json("ipAllowlist");
  if (queuePolicy && !["queue", "skip"].includes(queuePolicy))
    throw new CliValidationError("--queue-policy must be queue or skip.");
  if (hmacEnabled !== undefined && typeof hmacEnabled !== "boolean")
    throw new CliValidationError("--hmac-enabled must be true or false.");
  if (
    ipAllowlist !== undefined &&
    (!Array.isArray(ipAllowlist) ||
      !ipAllowlist.every((ip) => typeof ip === "string"))
  )
    throw new CliValidationError(
      "--ip-allowlist must be a JSON array of IP addresses or CIDRs.",
    );
  return {
    ...(queuePolicy ? { queuePolicy } : {}),
    ...(hmacEnabled !== undefined ? { hmacEnabled } : {}),
    ...(ipAllowlist !== undefined ? { ipAllowlist } : {}),
  };
}

export function usesEventInput(ctx: RuntimeContext): boolean {
  return Boolean(ctx.str("eventFile") || ctx.bool("stdin"));
}

export async function readEventBytes(
  file: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (file === "-" && stdin.isTTY)
    throw new CliValidationError(
      "Pipe an event into stdin or use --event-file PATH.",
    );
  const input = file === "-" ? stdin : createReadStream(file);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of input) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > eventSizeLimit)
        throw new CliValidationError("Webhook events must fit within 256 KiB.");
      chunks.push(bytes);
    }
  } catch (error) {
    if (error instanceof CliValidationError) throw error;
    throw new CliValidationError(
      "Could not read the event file or standard input.",
    );
  }
  if (!size)
    throw new CliValidationError(
      "An event with id, source and data is required.",
    );
  const bytes = new Uint8Array(Buffer.concat(chunks, size));
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new CliValidationError("The event must contain valid UTF-8.");
  }
  return bytes;
}

type EventRecord = {
  receiptId: string;
  eventId: string;
  status?: string;
  disposition?: string;
  eventState: string;
  taskState: string;
  runId?: string | null;
  reasonCode?: string | null;
  reason?: string | null;
};

type Receipt = EventRecord & { conversationUrl: string };

const withoutRun = new Set(["skipped", "cancelled", "failed"]);
const eventStates = new Set(["queued", "dispatched", ...withoutRun]);
const runTerminalStates = new Set([
  "success",
  "partial_success",
  "failed",
  "cancelled",
]);

function isEventRecord(value: unknown): value is EventRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<EventRecord>;
  return (
    typeof candidate.receiptId === "string" &&
    Boolean(candidate.receiptId) &&
    typeof candidate.eventId === "string" &&
    Boolean(candidate.eventId) &&
    typeof candidate.taskState === "string" &&
    Boolean(candidate.taskState) &&
    typeof candidate.eventState === "string" &&
    eventStates.has(candidate.eventState)
  );
}

function isTaskDetailPath(value: unknown, taskId: string, requestedSpace: string | null) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[#\\\s]/.test(value)
  )
    return false;
  const queryAt = value.indexOf("?");
  const taskSuffix = `/workspace/automations/${encodeURIComponent(taskId)}`;
  if (queryAt < 0 || !value.slice(0, queryAt).endsWith(taskSuffix))
    return false;
  const query = new URLSearchParams(value.slice(queryAt + 1));
  const scope = query.get("agentSpaceId");
  return query.size === 1 && Boolean(scope?.trim()) &&
    (requestedSpace === null || scope === requestedSpace);
}

function isAcceptedReceipt(
  value: unknown,
  taskId: string,
  requestedSpace: string | null,
): value is Receipt {
  return (
    isEventRecord(value) &&
    ["accepted", "duplicate"].includes(value.status ?? "") &&
    ["queued", "skipped"].includes(value.disposition ?? "") &&
    "conversationUrl" in value &&
    isTaskDetailPath(value.conversationUrl, taskId, requestedSpace)
  );
}

function host(ctx: RuntimeContext) {
  return ctx.hostOverride ? ctx.hostOverride() : ctx.host();
}

type SignalPreflight = { dryRun: true; valid: true };
export function sendEvent(
  ctx: RuntimeContext,
  path: string,
  dryRun: true,
): Promise<SignalPreflight>;
export function sendEvent(
  ctx: RuntimeContext,
  path: string,
  dryRun: false,
): Promise<Receipt>;
export async function sendEvent(
  ctx: RuntimeContext,
  path: string,
  dryRun: boolean,
): Promise<Receipt | SignalPreflight> {
  const body = await readEventBytes(ctx.str("eventFile") || "-");
  try {
    const response = await fetchSigned({
      method: "POST",
      authMode: "cli-token",
      hostOverride: host(ctx),
      path,
      body,
    });
    const result = await readSignalResponse<unknown>(response);
    if (dryRun) {
      if (
        response.status !== 200 ||
        typeof result !== "object" ||
        !result ||
        !("dryRun" in result) ||
        result.dryRun !== true ||
        !("valid" in result) ||
        result.valid !== true
      )
        throw new TeAgentApiError(
          "The service did not confirm webhook preflight.",
          response.status,
          "INVALID_SIGNAL_PREFLIGHT",
        );
      return { dryRun: true, valid: true };
    }
    const requestedSpace = new URLSearchParams(path.split("?")[1]).get("agentSpaceId");
    if (response.status !== 202 || !isAcceptedReceipt(result, ctx.str("id"), requestedSpace))
      throw new TeAgentApiError(
        "The service did not return an event receipt.",
        response.status,
        "INVALID_RECEIPT",
      );
    return result;
  } catch (error) {
    if (
      !dryRun &&
      error instanceof TeAgentApiError &&
      (error.status === 0 ||
        error.status >= 500 ||
        error.code === "INVALID_RECEIPT")
    )
      throw new TeAgentApiError(
        error.message,
        error.status,
        error.code,
        undefined,
        error.errorType,
        [
          error.hint,
          "Receipt unknown. Retry with the original event ID and identical content.",
        ]
          .filter(Boolean)
          .join(" "),
        error.details,
      );
    throw error;
  }
}

type RunResult = { status: string; taskState?: string; [key: string]: unknown };

/** One observation deadline covers both the durable event queue and the associated run. */
export async function waitForSignal(
  ctx: RuntimeContext,
  initial: Receipt,
  basePath: string,
  search: string,
) {
  const timeoutMs = (ctx.optionalNum("timeout") ?? 300) * 1000;
  const deadline = Date.now() + timeoutMs;
  let observedReceipt = false;
  let receipt: EventRecord = initial;
  let runId = receipt.runId;
  const current = () => ({
    ...initial,
    eventState: receipt.eventState,
    taskState: receipt.taskState,
    ...(receipt.reasonCode ? { reasonCode: receipt.reasonCode } : {}),
    ...(receipt.reason ? { reason: receipt.reason } : {}),
    ...(runId ? { runId } : {}),
  });
  try {
    while (true) {
      if (!runId && withoutRun.has(receipt.eventState))
        return { ...current(), executionCompleted: false, timedOut: false };
      if (
        receipt.taskState === "paused" &&
        (observedReceipt || runId || receipt.eventState !== "dispatched")
      )
        return {
          ...current(),
          executionCompleted: false,
          timedOut: false,
          observation: { status: "paused" },
        };
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const path = runId
        ? `${basePath}/runs/${encodeURIComponent(runId)}/result${search}`
        : `${basePath}/events/${encodeURIComponent(initial.receiptId)}${search}`;
      const response = await fetchSigned({
        method: "GET",
        path,
        authMode: "cli-token",
        hostOverride: host(ctx),
        signal: AbortSignal.timeout(Math.min(30000, remaining)),
        timeoutMs: Math.min(30000, remaining),
      });
      if (runId) {
        const result = await readSignalResponse<RunResult>(response);
        if (result?.taskState) receipt = { ...receipt, taskState: result.taskState };
        if (runTerminalStates.has(result?.status))
          return {
            ...current(),
            result,
            executionCompleted: true,
            timedOut: false,
          };
        if (result?.status !== "running") throw new Error("Invalid run status");
        if (receipt.taskState === "paused")
          return { ...current(), executionCompleted: false, timedOut: false, observation: { status: "paused" } };
      } else {
        const observed = await readSignalResponse<unknown>(response);
        if (
          !isEventRecord(observed) ||
          observed.receiptId !== initial.receiptId ||
          observed.eventId !== initial.eventId
        )
          throw new Error("Invalid receipt observation");
        observedReceipt = true;
        receipt = observed;
        runId = receipt.runId;
        if (
          runId ||
          withoutRun.has(receipt.eventState) ||
          receipt.taskState === "paused"
        )
          continue;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, Math.min(1000, deadline - Date.now()))),
      );
    }
  } catch (error) {
    if (Date.now() < deadline) {
      const problem = error instanceof TeAgentApiError ? error : undefined;
      return {
        ...current(),
        executionCompleted: false,
        timedOut: false,
        observation: {
          status: "failed",
          code: problem?.code ?? "OBSERVATION_FAILED",
          message: problem?.message ?? "Could not observe the accepted event.",
          hint: [
            problem?.hint,
            "Delivery was accepted. Resume with ae-cli automation events get using this receipt ID.",
          ]
            .filter(Boolean)
            .join(" "),
          ...(problem ? { type: problem.errorType, details: problem.details } : {}),
        },
      };
    }
  }
  return { ...current(), executionCompleted: false, timedOut: true };
}
