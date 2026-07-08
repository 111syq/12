import { resetState } from "../src/domain/state-store.mjs";

const state = await resetState();
console.log(`Seeded ${state.regulatoryObligations.length} obligations, ${state.internalPolicyClauses.length} clauses, ${state.mappingLinks.length} mappings.`);
