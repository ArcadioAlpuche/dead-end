import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function openSettings(page: import('@playwright/test').Page) {
    await page.getByRole('region', { name: 'Session controls' })
        .getByText('Session settings, management, and exports').click();
}
async function ask(page: import('@playwright/test').Page, question: string) {
    await page.getByLabel('Ask Arthur').fill(question);
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
}

test('@npc-lab-offline transcript stays compact through ten authored turns and exports all turns', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', request => { if (request.url().includes('/__dev/')) calls.push(request.url()); });
    await page.goto('/?npcLab=1');
    for (let index = 0; index < 10; index += 1) await ask(page, `Hello again ${index}.`);
    const history = page.getByRole('region', { name: 'Conversation history' });
    await expect(history.getByRole('article')).toHaveCount(10);
    await expect(history).toContainText('10 turns');
    await expect(history).toContainText('Arthur');
    await expect(page.getByRole('region', { name: 'Active response comparison' })
        .getByRole('region', { name: 'Authored baseline' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Response review' })).toHaveCount(0);
    await page.screenshot({ path: '/tmp/dead-end-npc-lab-ten-turns.png', fullPage: true });
    await openSettings(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export evaluation JSON' }).click();
    const data = JSON.parse(await readFile(await (await download).path()!, 'utf8'));
    expect(data.records).toHaveLength(10);
    expect(calls).toEqual([]);
});

test('@npc-lab-offline documented fixture supports explicit reviewed-example approval and recovery', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', request => { if (request.url().includes('/__dev/')) calls.push(request.url()); });
    await page.goto('/?npcLab=1');
    await page.getByRole('button', { name: 'Load documented guest inquiry for offline review' }).click();
    await page.screenshot({ path: '/tmp/dead-end-npc-lab-guest-inquiry.png', fullPage: true });
    await page.getByRole('region', { name: 'AI with reviewed examples' }).getByRole('button', { name: 'Review C' }).click();
    const review = page.getByRole('region', { name: 'Response review' });
    await review.getByLabel("Arthur's response").fill('The register shows a Daniel Mercer has checked out.');
    await review.getByRole('button', { name: 'Apply suggested interpretation and re-evaluate' }).click();
    page.once('dialog', dialog => dialog.accept());
    await review.getByRole('button', { name: 'Approve separately as reviewed example' }).click();
    await expect(page.getByRole('region', { name: 'Session controls' })).toContainText('Reviewed examples: 1');
    await page.reload();
    await expect(page.getByRole('article').first()).toContainText('human-corrected');
    await expect(page.getByRole('region', { name: 'AI with reviewed examples' }))
        .toContainText('The register shows Daniel Mercer has checked out.');
    await expect(page.getByRole('region', { name: 'Session controls' })).toContainText('OFFLINE');
    await openSettings(page);
    await page.getByRole('button', { name: 'New conversation' }).click();
    await expect(page.getByRole('region', { name: 'Session controls' })).toContainText('Reviewed examples: 1');
    expect(calls).toEqual([]);
});

test('@npc-lab-offline mocked B/C comparison keeps review separate from continuation', async ({ page }) => {
    const calls: Array<{ experimentMode: string; examples: unknown[] }> = [];
    await page.route('**/__dev/npc-lab/natural', async route => {
        const body = route.request().postDataJSON() as typeof calls[number]; calls.push(body);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
            mode: body.experimentMode, origin: 'mock-model', model: 'mock',
            plan: { meaning: 'Friendly greeting.', questionKind: 'open', contextReferences: [],
                knowledgeIds: [], disclosedFactIds: [], uncertaintyIds: [], leadIds: [], purpose: 'answer',
                response: body.experimentMode === 'without-examples' ? 'Good evening, sir.' : 'Evening. How may I help?' },
            validation: { status: 'structured-valid-unverified-prose', validStructure: true,
                reason: 'Mocked response.', unsupportedClaims: [] }, retrievedExampleIds: [],
            requestCount: calls.length, requestLimit: 10, usage: null,
        }) });
    });
    await page.goto('/?npcLab=1');
    await openSettings(page);
    await page.getByLabel(/Continuous conversation/).check();
    await ask(page, 'Hello Arthur.');
    await page.getByLabel('Enable live model requests for this page').check();
    await page.getByRole('button', { name: 'Compare B and C model drafts' }).click();
    await expect(page.getByRole('region', { name: 'AI without reviewed examples' })).toContainText('Good evening, sir.');
    await expect(page.getByRole('region', { name: 'AI with reviewed examples' })).toContainText('Evening. How may I help?');
    await page.getByRole('region', { name: 'AI without reviewed examples' }).getByRole('button', { name: 'Review B' }).click();
    await expect(page.getByRole('region', { name: 'Response review' })).toHaveCount(1);
    await page.getByRole('region', { name: 'Response review' })
        .getByRole('button', { name: 'Accept wording and selected facts; continue' }).click();
    await expect(page.getByRole('article').first()).toContainText('Arthur (B)');
    await expect(page.getByRole('region', { name: 'Session controls' })).toContainText('Reviewed examples: 0');
    expect(calls.map(item => item.experimentMode)).toEqual(['without-examples', 'with-examples']);
    expect(calls.every(item => item.examples.length === 0)).toBe(true);
    await page.reload();
    await expect(page.getByLabel('Enable live model requests for this page')).not.toBeChecked();
    await expect(page.getByRole('region', { name: 'AI without reviewed examples' })).toContainText('Good evening, sir.');
    expect(calls).toHaveLength(2);
});

test('@npc-lab-offline changing an earlier selection invalidates later continuation', async ({ page }) => {
    await page.goto('/?npcLab=1');
    await openSettings(page);
    await page.getByLabel(/Continuous conversation/).check();
    await ask(page, 'Hello.');
    await page.getByRole('region', { name: 'Authored baseline' }).getByRole('button', { name: 'Review A' }).click();
    await page.getByRole('region', { name: 'Response review' }).getByRole('button', { name: 'Accept and continue with A' }).click();
    await ask(page, 'How are you?');
    await page.getByRole('region', { name: 'Authored baseline' }).getByRole('button', { name: 'Review A' }).click();
    await page.getByRole('region', { name: 'Response review' }).getByRole('button', { name: 'Accept and continue with A' }).click();
    const turns = page.getByRole('article');
    await turns.first().getByText('Previous comparison and review details').click();
    await turns.first().getByRole('button', { name: 'Open this turn' }).click();
    await page.getByRole('region', { name: 'Authored baseline' }).getByRole('button', { name: 'Review A' }).click();
    await page.getByRole('region', { name: 'Response review' }).getByRole('button', { name: 'Accept and continue with A' }).click();
    await expect(turns.nth(1)).toContainText('Awaiting response selection');
});

test('@npc-lab-offline reset rejects delayed model results and keeps reviewed examples', async ({ page }) => {
    let release: (() => void) | undefined;
    let calls = 0;
    await page.route('**/__dev/npc-lab/natural', async route => {
        calls += 1;
        if (calls === 1) await new Promise<void>(resolve => { release = resolve; });
        try { await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Mock unavailable"}' }); }
        catch { /* Reset aborts the request. */ }
    });
    await page.goto('/?npcLab=1');
    await ask(page, 'Hello.');
    await page.getByLabel('Enable live model requests for this page').check();
    await page.getByRole('button', { name: 'Compare B and C model drafts' }).click({ noWaitAfter: true });
    await expect.poll(() => calls).toBe(1);
    await openSettings(page);
    await page.getByRole('button', { name: 'New conversation' }).click();
    release?.();
    await expect(page.getByRole('region', { name: 'Conversation history' })).toContainText('No turns yet');
});
