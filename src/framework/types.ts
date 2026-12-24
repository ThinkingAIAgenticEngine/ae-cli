export type FlagType = 'string' | 'number' | 'int64' | 'boolean' | 'json';
export type RiskLevel = 'read' | 'write' | 'high-risk-write';
export type OutputFormat = 'json' | 'table';

export interface Flag {
  name: string;
  type: FlagType;
  required?: boolean;
  /** Accept only explicit lowercase true or false for this boolean flag. */
  strictBoolean?: boolean;
  default?: any;
  desc: string;
  /** Always redact this flag's value from command logs. */
  sensitive?: boolean;
  /** Collect repeated occurrences into an array (string-typed flags only). */
  variadic?: boolean;
  /** Shown in validation errors when this required flag is missing. */
  hint?: string;
  alias?: string;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

export interface Command {
  service: string;
  /** Optional space-separated resource path before the command. */
  resource?: string;
  command: string;
  /** Keep compatibility or administrator-only commands callable without listing them in help. */
  hidden?: boolean;
  /** Set false for commands whose transport is intentionally unrelated to the active AE host. */
  usesAeHost?: boolean;
  /** Suppress output-projection error details that could echo sensitive business content. */
  sensitiveOutput?: boolean;
  /** Canonical gateway capability ID for machine-readable registry verification. */
  capabilityId?: string;
  description: string;
  /** Optional command-specific text appended to the leaf command's --help output. */
  helpText?: string;
  flags: Flag[];
  risk: RiskLevel;
  /** Local flag / pre-flight checks before validateInput / dryRun / execute. */
  validate?: (ctx: RuntimeContext) => void;
  /**
   * Force early input parsing (e.g. JSON flags) before the high-risk-write confirmation gate,
   * so invalid parameters surface as validation errors instead of being hidden behind the prompt.
   * Only invoked on the execute path; pure/local — must not perform network calls.
   */
  preflight?: (ctx: RuntimeContext) => void;
  /**
   * Parameter-focused server check (capability gateway `/validate`).
   * Use to iterate complex input; prefer this over dryRun while still shaping qp/payload.
   */
  validateInput?: (ctx: RuntimeContext) => Promise<any>;
  /** Local request preview (`DryRunResult`) or server dry-run payload (capability gateway `/dry-run`). */
  dryRun?: (ctx: RuntimeContext) => DryRunResult | Promise<DryRunResult | any>;
  execute: (ctx: RuntimeContext) => Promise<any>;
}

export interface RuntimeContext {
  /** Global execution mode for commands with state-dependent confirmation. */
  readonly executionMode?: 'preview' | 'confirmed' | 'interactive';
  onboarding?(action: import('../core/onboarding/contracts.js').OnboardingAction, input: import('../core/onboarding/contracts.js').OnboardingInput): Promise<Record<string, unknown>>;
  /** Whether the caller explicitly provided a flag, including an empty string value. */
  has?(name: string): boolean;
  str(name: string): string;
  num(name: string): number;
  optionalNum(name: string): number | undefined;
  int64(name: string): bigint;
  optionalInt64(name: string): bigint | undefined;
  bool(name: string): boolean;
  optionalBool(name: string): boolean | undefined;
  json(name: string): any;
  /** Repeated flag values in order. Empty array when absent. */
  list(name: string): string[];

  communityReport(endpoint: string, rawBody: string): Promise<any>;
  localDataUpload(endpoint: string, rawBody: string, options?: Record<string, any>): Promise<any>;
  host(): string;
  /** Explicit host only; absence allows trusted sandbox authentication. */
  hostOverride?(): string | undefined;
  mcpUrl(): string | undefined;
  service(): string;

  out(data: any): Promise<void>;
}

export interface DryRunResult {
  method: string;
  url: string;
  params?: any;
  body?: any;
}

export interface GlobalOptions {
  host?: string;
  mcpUrl?: string;
  format: OutputFormat;
  jq?: string;
  /** Capability gateway `/validate` (fix params). Mutually exclusive with dryRun. */
  validate: boolean;
  /** Capability gateway `/dry-run` or local transport preview. Mutually exclusive with validate. */
  dryRun: boolean;
  yes: boolean;
}

export interface OutputEnvelope {
  ok: boolean;
  data?: any;
  meta?: Record<string, unknown>;
  /** Soft notices for Agents / non-interactive consumers (e.g. host version compat). */
  _notice?: Record<string, unknown>;
  error?: {
    type: import('../core/errors.js').CliErrorType;
    code?: string | number;
    message: string;
    hint?: string;
    details?: unknown;
  };
}
