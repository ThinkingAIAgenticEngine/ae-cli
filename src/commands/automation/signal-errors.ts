import {
  createTeAgentApiError,
  parseResponse,
  TeAgentApiError,
} from "../../core/te-agent-client.js";

type Explanation = readonly [message: string, hint: string];
const checkTask =
  "Run ae-cli automation get with the task ID and its workspace.";
const checkConfig =
  "Read the current settings with ae-cli automation webhook get.";
const checkReceipt =
  "Resume with ae-cli automation events get using the receipt ID.";
const checkFlags =
  "Check the command help and validate the request with --dry-run.";
const errors: Readonly<Record<string, Explanation>> = {
  INVALID_EVENT: [
    "The webhook event is invalid.",
    "Use a UTF-8 JSON object with unique keys, a stable id, a source, and an object in data.",
  ],
  UNSUPPORTED_MEDIA_TYPE: [
    "The receiver requires application/json.",
    "Send a UTF-8 JSON file or pipe the original JSON to --stdin.",
  ],
  EVENT_TOO_LARGE: [
    "The event exceeds 256 KiB.",
    "Reduce the unaccepted event to 256 KiB or less.",
  ],
  EVENT_ID_CONFLICT: [
    "This event ID was accepted with different content.",
    "Replay the original content. Give a distinct business event its own ID.",
  ],
  RATE_LIMITED: [
    "Webhook receipt limit reached.",
    "Retry later with the original event ID and content.",
  ],
  WEBHOOK_CREDENTIAL_INVALID: [
    "The webhook credential is invalid or has been rotated.",
    checkConfig,
  ],
  WEBHOOK_SIGNATURE_INVALID: [
    "The webhook signature is invalid or expired.",
    "Check the signing secret, timestamp, and original request bytes.",
  ],
  WEBHOOK_IP_FORBIDDEN: [
    "The sender's egress IP is outside the webhook allowlist.",
    "Check the allowlist for the actual sending environment.",
  ],
  CREDENTIAL_UNAVAILABLE: [
    "The task's webhook credential is unavailable.",
    checkConfig,
  ],
  CREDENTIAL_ENCRYPTION_UNAVAILABLE: [
    "Webhook credential encryption is unavailable.",
    "Ask the deployment administrator to check credential encryption.",
  ],
  CREDENTIAL_VERSION_CONFLICT: [
    "The credential version or authentication revision changed.",
    "Read the current versions with ae-cli automation webhook get before retrying.",
  ],
  AUTH_CONFIG_CHANGED: [
    "Webhook authentication settings changed during delivery.",
    "Read the current authentication settings before retrying.",
  ],
  WEBHOOK_UNAVAILABLE: [
    "The webhook service is temporarily unavailable.",
    "Retry when the service is available.",
  ],
  AUTOMATION_FORBIDDEN: [
    "You do not have permission to manage this automation.",
    "Ask the task creator or a workspace administrator to perform this action.",
  ],
  AUTOMATION_THING_BINDING_CONFLICT: [
    "The automation's linked Thing changed before the update was saved.",
    "Run ae-cli automation get to review the current binding before trying again.",
  ],
  AUTOMATION_TASK_THING_EDIT_FORBIDDEN: [
    "You do not have permission to change the task's linked Thing.",
    "Use an editable workspace and ask the automation creator to make this change.",
  ],
  AUTOMATION_TASK_THING_FORBIDDEN: [
    "You do not have permission to link the Thing or run this task with it.",
    "Only the task creator can change the binding. Check whether the acting user is a Thing assignee or collaborator.",
  ],
  AUTOMATION_TASK_THING_UNAVAILABLE: [
    "The selected or linked Thing is unavailable.",
    "Check that the Thing is accessible in the automation's workspace.",
  ],
  AUTOMATION_TASK_THING_ARCHIVED: [
    "The selected or linked Thing is archived.",
    "Choose an active Thing in the automation's workspace.",
  ],
  AUTOMATION_RUN_FORBIDDEN: [
    "You do not have permission to run this automation.",
    "Ask a workspace administrator to check your run permission.",
  ],
  AUTOMATION_INVALID_TASK_CONTEXT: [
    "The current execution context is invalid or has expired.",
    "Retry from an active authorized session.",
  ],
  CREATOR_PERMISSION_LOST: [
    "The task creator no longer has permission to execute the automation.",
    "Ask the creator to check their workspace and Agent access.",
  ],
  AUTOMATION_TARGET_UNAVAILABLE: [
    "The target Agent is unavailable.",
    "Check that the Agent exists, is enabled, and is accessible in this workspace.",
  ],
  AUTOMATION_AGENT_NOT_FOUND: [
    "The selected Agent is unavailable.",
    "Select an accessible Agent in this workspace.",
  ],
  AUTOMATION_CREDENTIAL_UNAVAILABLE: [
    "The task creator's CLI credential is unavailable.",
    "Ask the creator to check their CLI authorization.",
  ],
  AUTOMATION_MODEL_UNAVAILABLE: [
    "The task's model is unavailable.",
    "Choose a model the task creator can access.",
  ],
  AUTOMATION_NOT_FOUND: [
    "The automation was not found or is inaccessible.",
    checkTask,
  ],
  AUTOMATION_RUN_NOT_FOUND: [
    "The requested Run was not found or is inaccessible.",
    "Verify the task and Run IDs. Use ae-cli automation events get with the receipt ID to look up the linked Run.",
  ],
  AUTOMATION_NOTIFICATION_UNAVAILABLE: [
    "The requested notification channel is unavailable.",
    "Check the task owner's channel connection and selected destination.",
  ],
  AUTOMATION_RUN_NOT_ACTIVE: [
    "This Run is no longer running.",
    "Check the Run status with ae-cli automation runs get.",
  ],
  AUTOMATION_SCHEDULE_PAUSED: [
    "The automation is paused.",
    "Resume the automation before starting a Run.",
  ],
  AUTOMATION_PAUSED: [
    "The automation is paused.",
    "Resume the task before sending a new event.",
  ],
  EVENT_NOT_FOUND: [
    "The event receipt was not found or is inaccessible.",
    "Check the task, workspace, and receipt ID.",
  ],
  EVENT_NOT_QUEUED: [
    "This event is no longer waiting for a Run.",
    checkReceipt,
  ],
  ALREADY_DISPATCHED: [
    "The event already has a Run.",
    "Inspect the linked Run with ae-cli automation runs get.",
  ],
  SIGNAL_EVENT_REQUIRED: [
    "This automation requires a webhook event.",
    "Use ae-cli automation run with --event-file or --stdin.",
  ],
  SIGNAL_RETRY_UNSUPPORTED: [
    "A webhook Run cannot be retried manually.",
    "Use the receipt ID to inspect its Run. For delivery retries, replay the original event.",
  ],
  CREATE_REQUEST_REQUIRED: [
    "Signal creation requires a request UUID.",
    "Use --idempotency-key with the UUID for this confirmed creation.",
  ],
  CREATE_REQUEST_CONFLICT: [
    "This creation UUID was already used for different settings.",
    "Replay the original settings or approve a new configuration with its own UUID.",
  ],
  INVALID_SIGNAL_CONFIG: ["The webhook configuration is invalid.", checkFlags],
  INVALID_SIGNAL_MESSAGE: [
    "Webhook automation instructions are required.",
    "Supply the instructions in --message.",
  ],
  INVALID_SIGNAL_SCHEDULE: [
    "Webhook automations do not use a schedule.",
    "Omit schedule, cron, and immediate-run options.",
  ],
  BAD_REQUEST: ["The automation request contains invalid fields.", checkFlags],
  INVALID_QUERY: ["The event query is invalid.", checkFlags],
  INVALID_CURSOR: [
    "The event cursor is invalid.",
    "Read the first page again and use its returned cursor.",
  ],
  AGENT_SPACE_REQUIRED: [
    "A workspace is required.",
    "Pass --agent-space-id with the workspace ID.",
  ],
  AGENT_SPACE_PERMISSION_DENIED: [
    "You do not have the required workspace permission.",
    "Ask a workspace administrator to check your access.",
  ],
  AGENT_SPACE_NOT_FOUND: [
    "The workspace was not found or is inaccessible.",
    checkTask,
  ],
  AGENT_SPACE_READ_ONLY: [
    "The workspace is read-only.",
    "Use an editable workspace or ask an administrator to restore it.",
  ],
  AGENT_SPACE_NOT_READY: [
    "The workspace is not ready.",
    "Wait for the workspace to become available.",
  ],
};

const statusErrors: Readonly<Record<number, Explanation>> = {
  400: ["The automation request is invalid.", checkFlags],
  401: [
    "The CLI session is unauthorized.",
    "Run ae-cli auth login for the selected host.",
  ],
  403: [
    "You do not have permission for this webhook operation.",
    "Ask a workspace administrator to check your access.",
  ],
  404: ["The requested automation resource was not found.", checkTask],
  409: [
    "The request conflicts with the current state.",
    "Refresh the task or event and check its current state.",
  ],
  413: errors.EVENT_TOO_LARGE,
  415: errors.UNSUPPORTED_MEDIA_TYPE,
  429: errors.RATE_LIMITED,
  503: errors.WEBHOOK_UNAVAILABLE,
};

type SignalErrorOptions = {
  shared?: boolean;
  stopRun?: boolean;
  clearMessage?: boolean;
  changingTrigger?: boolean;
  receiptId?: string;
  runId?: string;
};

function englishSignalError(
  error: TeAgentApiError,
  retryAfter: string | null,
  options: SignalErrorOptions,
): TeAgentApiError {
  const code =
    error.code ??
    (error.status === 429
      ? "RATE_LIMITED"
      : error.status === 401
        ? "auth_expired"
        : undefined);
  let known = code && Object.hasOwn(errors, code) ? errors[code] : undefined;
  if (code === "AUTOMATION_FORBIDDEN" && options.stopRun)
    known = [
      "Only the task creator can stop this Run.",
      "Ask the task creator to stop the Run.",
    ];
  if (code === "INVALID_SIGNAL_CONFIG" && options.clearMessage)
    known = [
      "A webhook automation requires non-empty task instructions.",
      "Use --message to set the task instructions.",
    ];
  if (code === "BAD_REQUEST" && options.changingTrigger)
    known = [
      "The service rejected the requested trigger settings.",
      "Use ae-cli automation get to check the current trigger. Webhook automations keep their original trigger type.",
    ];
  const [message, defaultHint] = known ??
    statusErrors[error.status] ?? [
      "The automation service could not complete the request.",
      "Check the error code and retry when the service is available.",
    ];
  const details: Record<string, unknown> = { httpStatus: error.status };
  if (options.receiptId) details.receiptId = options.receiptId;
  if (options.runId) details.runId = options.runId;
  // Preserve recovery identifiers without forwarding raw server diagnostics or event data.
  for (const value of [error.body, error.details]) {
    if (value && typeof value === "object") {
      if ("retryable" in value && typeof value.retryable === "boolean")
        details.retryable = value.retryable;
      for (const field of ["receiptId", "eventId", "runId"] as const) {
        if (Object.hasOwn(value, field)) {
          const id = (value as Record<string, unknown>)[field];
          if (typeof id === "string") details[field] = id;
        }
      }
    }
  }
  let hint = defaultHint;
  if (retryAfter && (error.status === 429 || error.status === 503)) {
    if (/^\d+$/.test(retryAfter)) {
      details.retryAfter = retryAfter;
      hint =
        error.status === 429
          ? `Retry in ${retryAfter} seconds with the original event ID and content.`
          : `${defaultHint} Retry after ${retryAfter} seconds.`;
    } else if (Number.isFinite(Date.parse(retryAfter))) {
      const next = new Date(retryAfter).toUTCString();
      details.retryAfter = next;
      hint =
        error.status === 429
          ? `Retry after ${next} with the original event ID and content.`
          : `${defaultHint} Retry after ${next}.`;
    }
  }
  return new TeAgentApiError(
    message,
    error.status,
    code,
    undefined,
    error.errorType,
    hint,
    details,
  );
}

/** Translate only transport errors. A successful result may contain user-authored text in any language. */
export async function readSignalResponse<T>(
  response: Response,
  options: SignalErrorOptions = {},
): Promise<T> {
  if (response.ok) return parseResponse<T>(response, "Webhook request failed");
  const body = await (options.shared ? response.clone() : response)
    .json()
    .catch(() => undefined);
  const error = createTeAgentApiError(body, response.status);
  // Shared operations keep existing English diagnostics. Localize service errors, including
  // future codes, without fetching task details or forwarding private diagnostic text.
  if (
    options.shared &&
    !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
      error.message + (error.hint ?? ""),
    )
  )
    return parseResponse<T>(response, "Main app returned");
  throw englishSignalError(error, response.headers.get("retry-after"), options);
}
