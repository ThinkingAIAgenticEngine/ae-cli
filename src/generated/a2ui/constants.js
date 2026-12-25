export const DEFAULT_INTERACTIVE_VIEW_ROWS = 10_000;
export const DEFAULT_INTERACTIVE_FILTER_OPTIONS = 1000;
export const DEFAULT_INTERACTIVE_VIEW_BYTES = 10 * 1024 * 1024;
export const MAX_PROJECTS_PER_SESSION = 10;
export const DEFAULT_MAX_GLOBAL_CONCURRENT_AGENT_RUNS = 20;

export const DEFAULT_MODEL_CONTEXT_LENGTH = 1_000_000;

export const USE_GLOBAL_DEFAULT = "--use-global-default";

export const USE_PERSONAL_DEFAULT = "--use-personal-default";

export function isDynamicDefaultModelReference(
  value                           ,
)                                                                   {
  return value === USE_GLOBAL_DEFAULT || value === USE_PERSONAL_DEFAULT;
}

export const AGENT_MODEL_RESOLVE_ERROR_MESSAGE = "__AGENT_MODEL_RESOLVE_FAILED__";

/**
 * 多集群分析 Skill 的 name：仅当全局多集群查询开启（sw_cfg_enable_global_query=on）时，
 * 该 Skill 才会被默认 Agent 自动勾选并在选择器中展示；关闭时隐藏且不默认勾选。
 */
export const GLOBAL_QUERY_SKILL_NAME = "ae-analysis-global";

/**
 * 平台运行时内置 Skill：不依赖用户勾选、Agent 绑定或 Workspace 配置，
 * 由后端在普通聊天与 Team Agent 执行时强制物化。
 */
export const BUILTIN_RUNTIME_SKILL_NAMES = [
  "ae-agent",
  "ae-capability",
  "ae-workspace",
  "ae-kb-discovery",
  "ae-kb",
]         ;

export function isBuiltinRuntimeSkillName(name        )          {
  return (BUILTIN_RUNTIME_SKILL_NAMES                     ).includes(name);
}
