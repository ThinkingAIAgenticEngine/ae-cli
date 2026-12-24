import type { Command } from "../../framework/types.js";
import { requestThings, thingsUrl } from "./client.js";

export const thingRunBinding: Command = {
  service: "things",
  resource: "run",
  command: "binding",
  description:
    "Verify this sandbox Run's frozen Thread binding using its signed task credentials (Transitional TE REST)",
  risk: "read",
  flags: [],
  dryRun: (ctx) => ({ method: "GET", url: thingsUrl(ctx, "current-run") }),
  execute: (ctx) => requestThings(ctx, "GET", "current-run"),
};
