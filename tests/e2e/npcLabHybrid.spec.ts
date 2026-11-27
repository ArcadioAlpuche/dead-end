import { expect, test } from '@playwright/test';

test('@mock NPC Lab hybrid mode keeps the authored baseline and flags generated prose', async ({ page }) => {
    let intercepted = 0;
    await page.route('**/__dev/npc-lab/natural', async route => {
        intercepted += 1;
        const rawPlan = { contractVersion: 4, subjectId: 'room-407', referencedSubjectIds: [],
            contextReference: null, hypotheticalRelation: null,
            knowledgeIds: ['daniel-room-407-register'],
            responseAct: 'answer', leadIds: [],
            response: 'The visitor was Daniel, who came from Room 407.' };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
            mode: 'without-examples', origin: 'mock-model', model: 'offline-fixture',
            rawPlan, plan: { contractVersion: 2, meaning: 'Registered room assignment',
                questionKind: 'room-occupancy', contextReferences: [],
                knowledgeIds: ['daniel-room-407-register'],
                disclosedFactIds: ['daniel-room-407-register'], uncertaintyIds: [],
                leadIds: [], purpose: 'answer', response: rawPlan.response },
            validation: { validStructure: false, status: 'rejected', reason: 'mocked', unsupportedClaims: [] },
            retrievedExampleIds: [], requestCount: 0, requestLimit: 0, usage: null,
        }) });
    });
    await page.goto('/?npcLab=1');
    await expect(page.getByRole('heading', { name: 'NPC Lab · Arthur Finch' })).toBeVisible();
    await page.getByText('Session settings, management, and exports').click();
    await page.getByLabel('Experimental authorization mode').selectOption('hybrid');
    await page.getByLabel('Continuous conversation').check();
    await page.getByLabel('Ask Arthur').fill('Who stayed in Room 407?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Conversation history' }))
        .toContainText('The register lists Daniel Mercer in Room 407');
    await page.getByLabel('Enable live model requests for this page').check();
    await page.getByRole('button', { name: 'Compare B and C model drafts' }).click();
    await expect(page.getByRole('region', { name: 'Active response comparison' }))
        .toContainText('Authored safe rendering');
    await expect(page.getByRole('region', { name: 'Active response comparison' }))
        .toContainText('The register lists Daniel Mercer in Room 407');
    expect(intercepted).toBe(2);
});

test('@mock authored selection carries Daniel as the selected subject through a room reference', async ({ page }) => {
    const requests: unknown[] = [];
    await page.route('**/__dev/npc-lab/natural', async route => {
        requests.push(route.request().postDataJSON());
        const rawPlan = { contractVersion: 3, meaning: 'Arthur knows the room assignment, not whereabouts',
            subjectId: 'daniel-mercer', referencedSubjectIds: ['room-407'], focusId: 'guest-register',
            requestedInformation: 'Current whereabouts', proposedRelations: [],
            playerAssertions: ['Kane checked Room 407'], questionKind: 'open', contextReferences: [0],
            knowledgeIds: ['daniel-room-407-register', 'daniel-current-whereabouts-unknown'],
            responseAct: 'answer', leadIds: [],
            response: 'The register lists Daniel in Room 407, but I do not know where he is now.' };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
            mode: 'without-examples', origin: 'mock-model', model: 'offline-fixture', rawPlan,
            plan: { ...rawPlan, disclosedFactIds: ['daniel-room-407-register'],
                uncertaintyIds: ['daniel-current-whereabouts-unknown'], purpose: 'answer' },
            validation: { validStructure: false, status: 'rejected', reason: 'mocked', unsupportedClaims: [] },
            retrievedExampleIds: [], requestCount: 0, requestLimit: 0, usage: null,
        }) });
    });
    await page.goto('/?npcLab=1');
    await page.getByText('Session settings, management, and exports').click();
    await page.getByLabel('Experimental authorization mode').selectOption('hybrid');
    await page.getByLabel('Continuous conversation').check();
    await page.getByLabel('Ask Arthur').fill('Do you know who Daniel Mercer is?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByRole('button', { name: 'Review A' }).click();
    await page.getByRole('button', { name: 'Accept and continue with A' }).click();
    await page.getByLabel('Ask Arthur').fill("I checked Room 407, but he wasn't there. Do you know where he is?");
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByLabel('Enable live model requests for this page').check();
    await page.getByRole('button', { name: 'Compare B and C model drafts' }).click();
    await expect(page.getByRole('region', { name: 'Active response comparison' }))
        .toContainText('Authored safe rendering');
    expect(requests).toHaveLength(2);
    for (const request of requests) {
        expect(request).toMatchObject({ selectedSubjects: ['daniel-mercer'],
            context: [{ player: 'Do you know who Daniel Mercer is?' }] });
    }
    await page.getByRole('button', { name: 'Review B' }).click();
    await page.getByRole('button', { name: 'Accept wording and selected facts; continue' }).click();
    await expect(page.getByRole('region', { name: 'Conversation history' }))
        .toContainText('Arthur (B)');
    await page.getByLabel('Ask Arthur').fill('What else did you observe?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Conversation history' }))
        .toContainText('What else did you observe?');
});
