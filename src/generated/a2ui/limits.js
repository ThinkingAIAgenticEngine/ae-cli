import {
  DEFAULT_INTERACTIVE_VIEW_ROWS,
  DEFAULT_INTERACTIVE_FILTER_OPTIONS,
  DEFAULT_INTERACTIVE_VIEW_BYTES,
} from "./constants.js";

function readLimit(value                    , fallback        ) {
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit > 0 ? limit : fallback;
}

export function getInteractiveViewMaxRows() {
  const value =
    typeof document === "undefined"
      ? process.env.AGENT_INTERACTIVE_UI_MAX_ROWS
      : document.documentElement.dataset.interactiveViewMaxRows;
  return readLimit(value, DEFAULT_INTERACTIVE_VIEW_ROWS);
}

export function getInteractiveFilterMaxOptions() {
  const value =
    typeof document === "undefined"
      ? process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS
      : document.documentElement.dataset.interactiveFilterMaxOptions;
  return readLimit(value, DEFAULT_INTERACTIVE_FILTER_OPTIONS);
}

export function getInteractiveViewMaxBytes() {
  const value =
    typeof document === "undefined"
      ? process.env.AGENT_INTERACTIVE_UI_MAX_BYTES
      : document.documentElement.dataset.interactiveViewMaxBytes;
  return readLimit(value, DEFAULT_INTERACTIVE_VIEW_BYTES);
}
