import { writeFile } from "node:fs/promises";
import { generateArtifacts, getSnapshot } from "../src/agent-core/orchestrator.mjs";
import { BUILD_REPORT_PATH, ensureWorkspaceDirs } from "../src/domain/paths.mjs";

await ensureWorkspaceDirs();
const snapshot = await getSnapshot();
const taskId = snapshot.activeTaskId;
let artifactResult;
let artifactMode = "formal";
try {
  artifactResult = await generateArtifacts(taskId);
} catch (error) {
  artifactMode = "draft";
  artifactResult = await generateArtifacts(taskId, { reportType: "draft" });
}
const report = {
  builtAt: new Date().toISOString(),
  taskId,
  artifactMode,
  sourceFiles: {
    agentCore: 4,
    domain: 7,
    web: 3,
    tests: 3
  },
  persistedEntities: {
    tasks: snapshot.tasks.length,
    obligations: snapshot.regulatoryObligations.length,
    internalClauses: snapshot.internalPolicyClauses.length,
    mappings: snapshot.mappingLinks.length,
    gaps: snapshot.gapItems.length,
    remediationActions: snapshot.remediationActions.length,
    auditLogs: snapshot.auditLogs.length
  },
  artifacts: artifactResult.artifacts.map((artifact) => ({
    fileName: artifact.fileName,
    version: artifact.version,
    relativePath: artifact.relativePath
  }))
};
await writeFile(BUILD_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
console.log(`Build completed. Report: ${BUILD_REPORT_PATH}`);
