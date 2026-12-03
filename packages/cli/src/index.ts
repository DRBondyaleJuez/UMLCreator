export { CLI_VERSION, createProgram, defaultOutPath, EXIT, formatIssue, runCli } from './cli.js';
export type { CliIo } from './cli.js';
export { fontFiles, svgToPng } from './png.js';
export type { PngResult } from './png.js';
export {
  AgentError,
  applyOpsToFile,
  createDiagram,
  describeDiagram,
  listTypes,
  loadDiagram,
  parseOpsJson,
  schemaFor,
  schemaReference,
} from './agent.js';
export type {
  DiagramSummary,
  LoadedDiagram,
  NewDiagramOptions,
  OpsResult,
  TypeSummary,
} from './agent.js';
export { dstudioCommand, installSkill, SKILL_NAME, skillSourcePath } from './skill.js';
export type { InstallResult } from './skill.js';
export { startStudioServer, STUDIO_DIST } from './studioServer.js';
export type { StudioServer, StudioServerOptions, WorkspaceEvent } from './studioServer.js';
