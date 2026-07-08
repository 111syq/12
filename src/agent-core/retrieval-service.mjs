function includesAny(text, terms = []) {
  const haystack = String(text || "").toLowerCase();
  return terms.some((term) => haystack.includes(String(term || "").toLowerCase()));
}

function scoreRecord(record, terms, fields) {
  const text = fields.map((field) => record?.[field]).filter(Boolean).join(" ");
  return terms.reduce((score, term) => score + (includesAny(text, [term]) ? 1 : 0), 0);
}

function topByScore(records, terms, fields, limit = 8) {
  return records
    .map((record) => ({ record, score: scoreRecord(record, terms, fields) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.record);
}

function evidenceIdsFrom(records = []) {
  return [
    ...new Set(
      records.flatMap((record) => [
        ...(record?.sourceEvidence || []).map((item) => item.evidenceId),
        ...(record?.evidence || []).map((item) => item.evidenceId),
        ...(record?.sourceEvidenceIds || [])
      ]).filter(Boolean)
    )
  ];
}

function normalizeCitation(record, index) {
  if (!record) return null;
  const sourceTitle = record.sourceTitle || record.sourceName || record.title || record.policyTitle || record.evidenceId || record.mappingId || record.gapId;
  const locator = record.sourceLocator || record.clauseNumber || record.section || record.mappingId || record.gapId || "";
  return {
    index,
    evidenceId: record.evidenceId,
    label: locator ? `《${sourceTitle}》${locator}` : String(sourceTitle),
    sourceTitle,
    locator,
    quotedText: record.quotedText || record.excerpt || record.originalText || record.clauseText || "",
    isAuthoritative: record.isAuthoritative ?? Boolean(record.sourceUrl),
    linkStatus: record.linkStatus || "",
    capturedAt: record.capturedAt || "",
    contentCompleteness: record.contentCompleteness || ""
  };
}

export function searchRegulations(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const current = state.regulatoryDocuments.find((item) => item.documentId === context.regulationId);
  const searched = topByScore(state.regulatoryDocuments || [], terms, ["title", "documentNumber", "regulator", "summary", "businessCategory"], 6);
  return [...new Set([current, ...searched, ...(state.regulatoryDocuments || []).slice(0, 3)].filter(Boolean))];
}

export function searchRegulationClauses(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const current = state.regulationClauses.find((item) => item.clauseId === context.clauseId);
  const scoped = (state.regulationClauses || []).filter((item) => !context.regulationId || item.documentId === context.regulationId);
  const searched = topByScore(scoped, terms, ["clauseNumber", "title", "originalText", "chapterTitle"], 10);
  return [...new Set([current, ...searched, ...scoped.slice(0, 8)].filter(Boolean))].slice(0, 10);
}

export function searchRegulatoryObligations(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const scoped = (state.regulatoryObligations || []).filter((item) => !context.regulationId || item.documentId === context.regulationId);
  const searched = topByScore(scoped, terms, ["clauseNumber", "originalText", "object", "action", "condition"], 10);
  return [...new Set([...searched, ...scoped.slice(0, 8)].filter(Boolean))].slice(0, 10);
}

export function searchPolicies(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const current = state.internalPolicies.find((item) => item.policyId === context.policyId);
  const searched = topByScore(state.internalPolicies || [], terms, ["policyTitle", "policyCode", "businessDomain", "responsibleDepartment"], 6);
  return [...new Set([current, ...searched, ...(state.internalPolicies || []).slice(0, 4)].filter(Boolean))];
}

export function searchPolicyClauses(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const scoped = (state.internalPolicyClauses || []).filter((item) => !context.policyId || item.policyId === context.policyId);
  const searched = topByScore(scoped, terms, ["clauseNumber", "clauseTitle", "clauseText", "policyTitle"], 10);
  return [...new Set([...searched, ...scoped.slice(0, 8)].filter(Boolean))].slice(0, 10);
}

export function searchMappings(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const current = state.mappingLinks.find((item) => item.mappingId === context.mappingId);
  const policyClauses = searchPolicyClauses(state, query, context);
  const clauseIds = new Set(policyClauses.map((item) => item.internalClauseId));
  const related = (state.mappingLinks || []).filter((item) => clauseIds.has(item.internalClauseId) || item.regulationId === context.regulationId);
  const searched = topByScore(state.mappingLinks || [], terms, ["mappingId", "obligationId", "internalClauseId", "decisionReason", "confidence"], 8);
  return [...new Set([current, ...searched, ...related].filter(Boolean))].slice(0, 10);
}

export function searchGapItems(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const current = state.gapItems.find((item) => item.gapId === context.gapId);
  const searched = topByScore(state.gapItems || [], terms, ["gapId", "gapType", "businessArea", "decisionReason", "remediationSuggestion", "riskLevel"], 10);
  const related = (state.gapItems || []).filter((item) => item.mappingId === context.mappingId || item.obligationId === context.obligationId);
  return [...new Set([current, ...searched, ...related, ...(state.gapItems || []).filter((item) => item.riskLevel === "高").slice(0, 5)].filter(Boolean))].slice(0, 10);
}

export function searchRemediationActions(state, query = "", context = {}) {
  const terms = query.split(/\s+/).filter(Boolean);
  const related = (state.remediationActions || []).filter((item) => item.gapId === context.gapId || item.mappingId === context.mappingId);
  const searched = topByScore(state.remediationActions || [], terms, ["title", "description", "dimension", "ownerDepartment", "proposedClause"], 10);
  return [...new Set([...related, ...searched].filter(Boolean))].slice(0, 10);
}

export function searchEvidence(state, evidenceIds = []) {
  const wanted = new Set(evidenceIds.filter(Boolean));
  const source = state.evidenceChain?.length ? state.evidenceChain : state.evidence || [];
  return source.filter((item) => wanted.has(item.evidenceId));
}

export function searchTaskResults(state, context = {}) {
  const task = (state.tasks || []).find((item) => item.taskId === context.taskId) || (state.tasks || []).find((item) => item.taskId === state.activeTaskId);
  return task ? [task] : [];
}

export function searchConversationHistory(messages = []) {
  return messages.slice(-20).map((message) => ({
    messageId: message.messageId,
    role: message.role,
    content: message.content,
    structuredContent: message.structuredContent || message.structuredResult || null,
    citations: message.citations || []
  }));
}

export function buildRetrievalContext(state, { query = "", context = {}, messages = [] }) {
  const regulations = searchRegulations(state, query, context);
  const clauses = searchRegulationClauses(state, query, { ...context, regulationId: context.regulationId || regulations[0]?.documentId });
  const obligations = searchRegulatoryObligations(state, query, { ...context, regulationId: context.regulationId || regulations[0]?.documentId });
  const policies = searchPolicies(state, query, context);
  const policyClauses = searchPolicyClauses(state, query, { ...context, policyId: context.policyId || policies[0]?.policyId });
  const mappings = searchMappings(state, query, { ...context, policyId: context.policyId || policies[0]?.policyId, regulationId: context.regulationId || regulations[0]?.documentId });
  const gaps = searchGapItems(state, query, { ...context, mappingId: context.mappingId || mappings[0]?.mappingId });
  const remediations = searchRemediationActions(state, query, { ...context, gapId: context.gapId || gaps[0]?.gapId, mappingId: context.mappingId || mappings[0]?.mappingId });
  const evidenceIds = [
    ...new Set([
      ...evidenceIdsFrom(regulations),
      ...evidenceIdsFrom(clauses),
      ...evidenceIdsFrom(obligations),
      ...evidenceIdsFrom(mappings),
      ...evidenceIdsFrom(gaps),
      ...evidenceIdsFrom(remediations)
    ])
  ].slice(0, 10);
  const evidence = searchEvidence(state, evidenceIds);
  const citations = evidence.map((record, index) => normalizeCitation(record, index + 1)).filter(Boolean);
  return {
    query,
    context,
    regulations,
    clauses,
    obligations,
    policies,
    policyClauses,
    mappings,
    gaps,
    remediations,
    evidence,
    evidenceIds,
    citations,
    taskResults: searchTaskResults(state, context),
    conversationHistory: searchConversationHistory(messages)
  };
}
