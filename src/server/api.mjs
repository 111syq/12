import {
  bulkApproveReviews,
  createTask,
  createAgentSession,
  generateArtifacts,
  getAgentSession,
  getLLMProviderHealth,
  listAgentMessages,
  getEvidence,
  getInternalizationTask,
  getPolicy,
  getRegulation,
  getSnapshot,
  listInternalizationTasks,
  listPolicies,
  listRegulations,
  recalculateGaps,
  retryStep,
  retryAgentMessage,
  runTask,
  runTaskStep,
  scanRegulations,
  sendAgentMessage,
  simulateStepFailure,
  stopAgentSession,
  submitReview,
  updateMapping,
  updateSkillDefinition,
  uploadPolicy,
  uploadPolicyLibrary,
  uploadRegulation
} from "../agent-core/orchestrator.mjs";
import { resetState } from "../domain/state-store.mjs";

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf-8");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("Invalid JSON body");
    error.statusCode = 400;
    throw error;
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(payload, null, 2));
}

function routeKey(method, pathname) {
  return `${method.toUpperCase()} ${pathname}`;
}

function errorStatus(error) {
  if (error?.statusCode) return error.statusCode;
  const message = String(error?.message || "");
  if (/not found/i.test(message)) return 404;
  if (/required|invalid|unsupported|duplicate|exceeds|missing/i.test(message)) return 400;
  return 500;
}

export async function handleApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const key = routeKey(req.method, url.pathname);

  try {
    if (key === "GET /api/snapshot") {
      sendJson(res, 200, await getSnapshot());
      return;
    }
    if (key === "GET /api/regulations") {
      sendJson(res, 200, await listRegulations());
      return;
    }
    const evidenceMatch = url.pathname.match(/^\/api\/evidence\/([^/]+)$/);
    if (req.method === "GET" && evidenceMatch) {
      sendJson(res, 200, await getEvidence(decodeURIComponent(evidenceMatch[1])));
      return;
    }
    if (key === "POST /api/regulations") {
      sendJson(res, 201, await uploadRegulation(await readBody(req)));
      return;
    }
    if (key === "POST /api/regulations/upload") {
      sendJson(res, 201, await uploadRegulation(await readBody(req)));
      return;
    }
    if (key === "POST /api/regulations/scan") {
      sendJson(res, 200, await scanRegulations(await readBody(req)));
      return;
    }
    const regulationMatch = url.pathname.match(/^\/api\/regulations\/([^/]+)$/);
    if (req.method === "GET" && regulationMatch) {
      sendJson(res, 200, await getRegulation(decodeURIComponent(regulationMatch[1])));
      return;
    }
    if (key === "GET /api/policies") {
      sendJson(res, 200, await listPolicies());
      return;
    }
    if (key === "POST /api/policies") {
      sendJson(res, 201, await uploadPolicy(await readBody(req)));
      return;
    }
    if (key === "POST /api/policies/upload") {
      sendJson(res, 201, await uploadPolicy(await readBody(req)));
      return;
    }
    const policyMatch = url.pathname.match(/^\/api\/policies\/([^/]+)$/);
    if (req.method === "GET" && policyMatch) {
      sendJson(res, 200, await getPolicy(decodeURIComponent(policyMatch[1])));
      return;
    }
    if (key === "GET /api/internalization/tasks") {
      sendJson(res, 200, await listInternalizationTasks());
      return;
    }
    if (key === "POST /api/internalization/tasks") {
      const body = await readBody(req);
      sendJson(res, 201, await createTask(body.command || body.goal || "", body));
      return;
    }
    const internalTaskMatch = url.pathname.match(/^\/api\/internalization\/tasks\/([^/]+)$/);
    if (req.method === "GET" && internalTaskMatch) {
      sendJson(res, 200, await getInternalizationTask(decodeURIComponent(internalTaskMatch[1])));
      return;
    }
    const internalRunMatch = url.pathname.match(/^\/api\/internalization\/tasks\/([^/]+)\/run$/);
    if (req.method === "POST" && internalRunMatch) {
      sendJson(res, 200, await runTask(decodeURIComponent(internalRunMatch[1])));
      return;
    }
    const stepRunMatch = url.pathname.match(/^\/api\/internalization\/tasks\/([^/]+)\/steps\/([^/]+)\/run$/);
    if (req.method === "POST" && stepRunMatch) {
      sendJson(res, 200, await runTaskStep(decodeURIComponent(stepRunMatch[1]), decodeURIComponent(stepRunMatch[2])));
      return;
    }
    const stepRetryMatch = url.pathname.match(/^\/api\/internalization\/tasks\/([^/]+)\/steps\/([^/]+)\/retry$/);
    if (req.method === "POST" && stepRetryMatch) {
      sendJson(res, 200, await retryStep(decodeURIComponent(stepRetryMatch[1]), decodeURIComponent(stepRetryMatch[2])));
      return;
    }
    if (key === "GET /api/skills") {
      const snapshot = await getSnapshot();
      sendJson(res, 200, { skills: snapshot.skillManifests });
      return;
    }
    const skillMatch = url.pathname.match(/^\/api\/skills\/([^/]+)$/);
    if (req.method === "PATCH" && skillMatch) {
      sendJson(res, 200, await updateSkillDefinition(decodeURIComponent(skillMatch[1]), await readBody(req)));
      return;
    }
    if (key === "POST /api/agent/sessions") {
      sendJson(res, 201, await createAgentSession(await readBody(req)));
      return;
    }
    if (key === "GET /api/agent/provider/health" || key === "POST /api/agent/provider/health") {
      sendJson(res, 200, await getLLMProviderHealth());
      return;
    }
    const agentSessionMatch = url.pathname.match(/^\/api\/agent\/sessions\/([^/]+)$/);
    if (req.method === "GET" && agentSessionMatch) {
      sendJson(res, 200, await getAgentSession(decodeURIComponent(agentSessionMatch[1])));
      return;
    }
    const agentMessageMatch = url.pathname.match(/^\/api\/agent\/sessions\/([^/]+)\/messages$/);
    if (req.method === "GET" && agentMessageMatch) {
      sendJson(res, 200, await listAgentMessages(decodeURIComponent(agentMessageMatch[1])));
      return;
    }
    if (req.method === "POST" && agentMessageMatch) {
      sendJson(res, 201, await sendAgentMessage(decodeURIComponent(agentMessageMatch[1]), await readBody(req)));
      return;
    }
    const agentRetryMatch = url.pathname.match(/^\/api\/agent\/messages\/([^/]+)\/retry$/);
    if (req.method === "POST" && agentRetryMatch) {
      sendJson(res, 200, await retryAgentMessage(decodeURIComponent(agentRetryMatch[1])));
      return;
    }
    const agentStopMatch = url.pathname.match(/^\/api\/agent\/sessions\/([^/]+)\/stop$/);
    if (req.method === "POST" && agentStopMatch) {
      sendJson(res, 200, await stopAgentSession(decodeURIComponent(agentStopMatch[1])));
      return;
    }
    const artifactDownloadMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/download$/);
    if (req.method === "GET" && artifactDownloadMatch) {
      const snapshot = await getSnapshot();
      const artifact = snapshot.artifacts.find((item) => item.artifactId === artifactDownloadMatch[1] || item.fileName === artifactDownloadMatch[1]);
      if (!artifact) {
        sendJson(res, 404, { error: "Artifact not found" });
        return;
      }
      res.writeHead(302, { location: artifact.url });
      res.end();
      return;
    }
    if (key === "POST /api/dev/reset") {
      sendJson(res, 200, await resetState());
      return;
    }
    if (key === "POST /api/tasks") {
      const body = await readBody(req);
      sendJson(res, 201, await createTask(body.command || "", body));
      return;
    }
    const runMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)\/run$/);
    if (req.method === "POST" && runMatch) {
      sendJson(res, 200, await runTask(runMatch[1]));
      return;
    }
    const uploadMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)\/upload-policy$/);
    if (req.method === "POST" && uploadMatch) {
      sendJson(res, 200, await uploadPolicyLibrary(uploadMatch[1]));
      return;
    }
    const failMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)\/fail-step$/);
    if (req.method === "POST" && failMatch) {
      const body = await readBody(req);
      sendJson(res, 200, await simulateStepFailure(failMatch[1], body.stepId || "regulatory-mapping"));
      return;
    }
    const retryMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)\/retry-step$/);
    if (req.method === "POST" && retryMatch) {
      const body = await readBody(req);
      sendJson(res, 200, await retryStep(retryMatch[1], body.stepId || "regulatory-mapping"));
      return;
    }
    if (key === "POST /api/reviews/bulk-approve") {
      const body = await readBody(req);
      sendJson(res, 200, await bulkApproveReviews(body.actor || "合规复核员"));
      return;
    }
    const reviewMatch = url.pathname.match(/^\/api\/reviews\/([^/]+)$/);
    if (req.method === "POST" && reviewMatch) {
      const body = await readBody(req);
      sendJson(res, 200, await submitReview(reviewMatch[1], body.decision || "confirmed", body.comment || "", body.actor || "合规复核员"));
      return;
    }
    const mappingMatch = url.pathname.match(/^\/api\/mappings\/([^/]+)$/);
    if (req.method === "PATCH" && mappingMatch) {
      const body = await readBody(req);
      sendJson(res, 200, await updateMapping(mappingMatch[1], body));
      return;
    }
    if (key === "POST /api/gaps/recalculate") {
      sendJson(res, 200, await recalculateGaps());
      return;
    }
    if (key === "POST /api/artifacts/generate") {
      const body = await readBody(req);
      sendJson(res, 200, await generateArtifacts(body.taskId, body));
      return;
    }
    sendJson(res, 404, { error: "API route not found" });
  } catch (error) {
    sendJson(res, errorStatus(error), {
      error: "API error",
      detail: error instanceof Error ? error.message : String(error)
    });
  }
}
