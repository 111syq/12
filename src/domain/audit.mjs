export function appendAudit(state, { taskId, entityType, entityId, action, actor, before, after, evidenceId }) {
  const number = state.auditLogs.length + 1;
  const audit = {
    auditId: `AUD-${String(number).padStart(3, "0")}`,
    taskId: taskId || state.activeTaskId,
    entityType,
    entityId,
    action,
    actor: actor || "Demo User",
    before: before === undefined ? null : before,
    after: after === undefined ? null : after,
    evidenceId,
    createdAt: new Date().toISOString()
  };
  state.auditLogs.unshift(audit);
  return audit;
}
