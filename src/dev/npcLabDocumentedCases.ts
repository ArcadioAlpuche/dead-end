import type { LabNaturalPlan } from './npcLabNatural.ts';

// Offline reproduction from the Phase 8O.1 user report, not the original
// provider output or evaluation export. Only C's quoted response, proposed
// kind, selected ID, and question are supplied; other plan fields are test
// scaffolding and must never be presented as recovered model metadata.
export const documentedGuestInquiry = {
    source: 'Phase 8O.1 user-described offline reproduction; not original model output',
    question: "I'm looking for someone named Daniel. Is he still staying here?",
    arm: 'C' as const,
    plan: { meaning: 'Reconstructed guest-status question for local review',
        questionKind: 'guest-record-check', contextReferences: [],
        knowledgeIds: ['daniel-checkout-register'],
        disclosedFactIds: ['daniel-checkout-register'], uncertaintyIds: [], leadIds: [],
        purpose: 'answer', response: 'The register shows Daniel Mercer has checked out.' } satisfies LabNaturalPlan,
};

// Deliberately incompatible interpretation for request-free review-flow tests.
// This is not a recovered provider proposal or a story assertion.
export const incompatibleGuestInquiry = {
    ...documentedGuestInquiry,
    source: 'Synthetic incompatible review fixture; not original model output',
    plan: { ...documentedGuestInquiry.plan, questionKind: 'room-occupancy' as const },
};
