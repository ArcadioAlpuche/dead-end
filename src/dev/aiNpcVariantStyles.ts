export const INVESTIGATIVE_VARIANT_STYLES = [
    { id: 'conversational', label: 'Conversational', direction: 'Approachable and helpful; natural sentence rhythm.' },
    { id: 'period-professional', label: 'Period-appropriate professional',
        direction: 'Courteous 1947 hotel receptionist; restrained period voice without caricature.' },
    { id: 'brief-direct', label: 'Brief and direct', direction: 'Concise, cooperative, and matter-of-fact.' },
] as const;

export type InvestigativeVariantStyle = typeof INVESTIGATIVE_VARIANT_STYLES[number]['id'];

export function variantStyleLabel(style: InvestigativeVariantStyle): string {
    return INVESTIGATIVE_VARIANT_STYLES.find(item => item.id === style)?.label ?? style;
}
