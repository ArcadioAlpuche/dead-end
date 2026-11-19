import type { WorldSetting } from '../core/model.ts';

// Approved setting only. The opening date and the fictional city's location
// remain undecided; neither is inferred from the player's device clock.
export const worldSetting: WorldSetting = Object.freeze({
    year: 1947,
    season: 'autumn',
    exactDate: null,
    city: null,
    region: null,
    historicalContext: Object.freeze(['Postwar America', 'early Cold War']),
});
