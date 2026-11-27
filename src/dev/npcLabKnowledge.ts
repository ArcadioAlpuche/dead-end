import { npcConversations } from '../content/npcs.ts';

export type LabKnowledgeKind = 'observed' | 'hotel-record' | 'procedure' | 'told' | 'subjective-impression' | 'inference'
    | 'unknown' | 'unconfirmed' | 'unspecified'
    | 'restricted' | 'lead' | 'prohibited-claim';
export interface LabKnowledgeEntry {
    readonly id: string;
    readonly kind: LabKnowledgeKind;
    readonly statement: string;
    readonly source: string;
}

const arthur = npcConversations.reception;
const account = arthur.topics.account;
const room = arthur.topics.room;
const register = arthur.topics.register;

// A review package, not a second source of canon. Every positive claim points
// to authored NPC content; unknown policy stays explicitly unresolved.
export const ARTHUR_LAB_KNOWLEDGE_VERSION = 'arthur-authored-3';
export const arthurLabKnowledge: readonly LabKnowledgeEntry[] = [
    { id: 'arthur-role', kind: 'told', statement: arthur.topics.introduction.line.text,
        source: 'src/content/npcs.ts:reception.topics.introduction.line' },
    { id: 'midnight-account', kind: 'observed', statement: account.contextualReplies!['person-about-context'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.person-about-context' },
    { id: 'visitor-pace-impression', kind: 'subjective-impression', statement: account.contextualReplies!['visitor-pace'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.visitor-pace' },
    { id: 'desk-task-and-brief-look', kind: 'observed', statement: account.contextualReplies!['observation-gap'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.observation-gap' },
    { id: 'visitor-crossed-lobby', kind: 'observed', statement: account.contextualReplies!['event-next'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.event-next' },
    { id: 'visitor-face-unknown', kind: 'unconfirmed', statement: account.contextualReplies!['person-face'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.person-face' },
    { id: 'visitor-left-hotel', kind: 'observed', statement: account.contextualReplies!['event-next'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.event-next' },
    { id: 'visitor-after-hotel-unknown', kind: 'unconfirmed', statement: account.contextualReplies!['where-seen-person-went'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.where-seen-person-went' },
    { id: 'visitor-clothing-unknown', kind: 'unconfirmed', statement: account.contextualReplies!['person-clothing'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.person-clothing' },
    { id: 'visitor-time-estimate', kind: 'observed', statement: account.contextualReplies!['sighting-when'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.sighting-when' },
    { id: 'daniel-checkout-register', kind: 'hotel-record', statement: arthur.topics.checkout.line.text,
        source: 'src/content/npcs.ts:reception.topics.checkout.line' },
    { id: 'daniel-name-on-register', kind: 'hotel-record', statement: account.contextualReplies!['person-acquaintance'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.person-acquaintance' },
    { id: 'daniel-current-whereabouts-unknown', kind: 'unconfirmed',
        statement: room.contextualReplies!['person-whereabouts'],
        source: 'src/content/npcs.ts:reception.topics.room.contextualReplies.person-whereabouts' },
    { id: 'daniel-checkout-unwitnessed', kind: 'observed', statement: arthur.topics.checkout.contextualReplies!['checkout-witness'],
        source: 'src/content/npcs.ts:reception.topics.checkout.contextualReplies.checkout-witness' },
    { id: 'daniel-checkout-not-handled-by-arthur', kind: 'observed', statement: arthur.topics.checkout.line.text,
        source: 'src/content/npcs.ts:reception.topics.checkout.line' },
    { id: 'daniel-checkout-initials-blank', kind: 'hotel-record', statement: arthur.topics['checkout-detail'].line.text,
        source: 'src/content/npcs.ts:reception.topics.checkout-detail.line' },
    { id: 'daniel-checkout-handler-unknown', kind: 'unconfirmed', statement: arthur.topics.checkout.contextualReplies!['checkout-handler'],
        source: 'src/content/npcs.ts:reception.topics.checkout.contextualReplies.checkout-handler' },
    { id: 'daniel-checkout-initials-reason-unknown', kind: 'unconfirmed',
        statement: arthur.topics['checkout-detail'].line.text,
        source: 'src/content/npcs.ts:reception.topics.checkout-detail.line' },
    { id: 'daniel-checkout-time-unrecorded', kind: 'hotel-record',
        statement: account.contextualReplies!['checkout-when'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.checkout-when' },
    { id: 'room-origin-unknown', kind: 'unconfirmed', statement: account.contextualReplies!['sighting-where'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.sighting-where' },
    { id: 'daniel-room-407-register', kind: 'hotel-record', statement: room.contextualReplies!['person-acquaintance'],
        source: 'src/content/npcs.ts:reception.topics.room.contextualReplies.person-acquaintance' },
    // Retained only to identify historical reviews; the earlier uncertainty is superseded.
    { id: 'room-occupant-unknown', kind: 'restricted', statement: 'Superseded historical Room 407 answer.',
        source: 'src/content/npcs.ts:reception.topics.room.contextualReplies.place-occupant (revised)' },
    { id: 'room-access', kind: 'lead', statement: room.line.text,
        source: 'src/content/npcs.ts:reception.topics.room.line' },
    { id: 'room-407-location', kind: 'procedure', statement: room.line.text,
        source: 'src/content/npcs.ts:reception.topics.room.line' },
    { id: 'register-location', kind: 'procedure', statement: register.line.text,
        source: 'src/content/npcs.ts:reception.topics.register.line' },
    { id: 'visitor-identity-not-established', kind: 'prohibited-claim',
        statement: 'The unidentified visitor is not established as Daniel Mercer.',
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.person-identity' },
    { id: 'visitor-identity-unknown', kind: 'unconfirmed',
        statement: arthur.topics.account.contextualReplies!['person-identity'],
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.person-identity' },
    { id: 'visitor-room-not-established', kind: 'prohibited-claim',
        statement: 'The visitor’s room of origin is not established.',
        source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.sighting-where' },
    { id: 'daniel-departure-not-established', kind: 'prohibited-claim',
        statement: 'A checked-out register entry does not establish that Arthur witnessed Daniel leave.',
        source: 'src/content/npcs.ts:reception.topics.checkout.line' },
    { id: 'register-access-unresolved', kind: 'unspecified',
        statement: 'Whether Kane may personally inspect the guest register has no established answer.',
        source: 'src/content/npcs.ts:reception.topics.register.line (location only)' },
    { id: 'disclosure-policy-unresolved', kind: 'unspecified',
        statement: 'No general guest-disclosure policy is established.',
        source: 'src/content/npcs.ts:reception (no policy definition)' },
];

export function arthurLabKnowledgeById(id: string): LabKnowledgeEntry | undefined {
    return arthurLabKnowledge.find(item => item.id === id);
}
