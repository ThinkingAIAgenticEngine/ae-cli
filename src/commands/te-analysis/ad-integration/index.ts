import type { Command } from "../../../framework/types.js";
import { analysisAdIntegrationList } from "./list.js";
import { analysisAdIntegrationDetail } from "./detail.js";
import { analysisAdIntegrationPull } from "./pull.js";
import { analysisAdIntegrationResult } from "./result.js";
import { analysisAdIntegrationHistory } from "./history.js";
import { analysisAdIntegrationExport } from "./export.js";
import { analysisAdIntegrationImport } from "./import.js";

const commands: Command[] = [
  analysisAdIntegrationList,
  analysisAdIntegrationDetail,
  analysisAdIntegrationPull,
  analysisAdIntegrationResult,
  analysisAdIntegrationHistory,
  analysisAdIntegrationExport,
  analysisAdIntegrationImport,
];

export default commands;
export {
  analysisAdIntegrationList,
  analysisAdIntegrationDetail,
  analysisAdIntegrationPull,
  analysisAdIntegrationResult,
  analysisAdIntegrationHistory,
  analysisAdIntegrationExport,
  analysisAdIntegrationImport,
};
