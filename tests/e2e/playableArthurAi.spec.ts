import { expect, test } from '@playwright/test';

test('@playable-ai-mock Arthur uses bounded classification without surrendering game state', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const requests: Array<{ text: string; contextSnapshot: unknown }> = [];
    const delayed = { release: null as (() => void) | null };
    await page.route('**/__dev/ai-npc/classify', async route => {
        const body = route.request().postDataJSON() as { text: string; contextSnapshot: unknown };
        requests.push(body);
        if (body.text === 'Are you sure you didn’t recognize them?') {
            await new Promise<void>(resolve => { delayed.release = resolve; });
        }
        const proposal = body.text === 'Did you recognize their face?'
            ? { intent: 'visitor-face', subject: 'midnight-visitor', assertion: 'none', usesContext: true, ambiguous: false }
            : { intent: 'visitor-identity', subject: 'midnight-visitor', assertion: 'none', usesContext: true, ambiguous: false };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ proposal }) });
    });
    const runtimeState = () => page.evaluate(async () => {
        const path = '/src/runtime.ts';
        const runtime = await import(/* @vite-ignore */ path);
        return { player: runtime.session.getPlayer(), save: runtime.session.getSave(),
            conversation: runtime.session.getSnapshot().conversation };
    });
    async function ask(question: string) {
        await page.locator('#conversation-message').fill(question);
        await page.locator('.dialogue-compose button[type="submit"]').click();
    }

    await page.goto('/?aiNpcGameplay=1', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'New Game' }).click();
    await expect(page.getByRole('heading', { name: 'The lobby' })).toBeVisible();
    // The React location heading can mount before Phaser finishes its scene.
    await expect.poll(async () => {
        await page.keyboard.down('d');
        await page.waitForTimeout(100);
        await page.keyboard.up('d');
        return (await runtimeState()).player.x;
    }, { timeout: 9000 }).toBeGreaterThan(245);
    await page.keyboard.down('d');
    try { await expect.poll(async () => (await runtimeState()).player.x, { timeout: 9000 }).toBeGreaterThan(670); }
    finally { await page.keyboard.up('d'); }
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog', { name: /Conversation with Hotel Clerk/ })).toBeVisible();
    await ask('What did you see last night?');
    await expect(page.locator('.dialogue-bubble-response')).toContainText('Around midnight I looked up from desk paperwork');
    expect(requests).toHaveLength(0);

    await ask('Did you recognize their face?');
    await expect(page.locator('.dialogue-bubble-response')).toContainText('It could have been Daniel Mercer, but I did not see the face clearly enough to identify the person.');
    expect(requests).toHaveLength(1);
    expect((requests[0].contextSnapshot as { authorizedReferents: { id: string }[] })
        .authorizedReferents[0].id).toBe('bellweather-midnight-visitor');
    const saved = (await runtimeState()).save;
    expect(saved.discoveries.map((item: { id: string }) => item.id)).toEqual(['receptionist-midnight-account-v3']);

    await ask('Did someone come through the lobby last night?');
    await expect(page.getByRole('status')).toContainText('Not sent.');
    expect(requests).toHaveLength(1);
    expect((await runtimeState()).save.discoveries).toEqual(saved.discoveries);

    await ask('Are you sure you didn’t recognize them?');
    await expect(page.locator('.dialogue-bubble-response')).toContainText('Waiting for a reply');
    await expect.poll(() => requests.length).toBe(2);
    await page.getByRole('button', { name: /Leave/ }).click();
    await expect(page.getByRole('dialog', { name: /Conversation with/ })).toHaveCount(0);
    delayed.release?.();
    await page.waitForTimeout(150);
    expect((await runtimeState()).save.discoveries).toEqual(saved.discoveries);
    const beforeMove = (await runtimeState()).player.x;
    await page.keyboard.down('d');
    await page.waitForTimeout(300);
    await page.keyboard.up('d');
    expect((await runtimeState()).player.x).toBeGreaterThan(beforeMove);
    await page.keyboard.down('a');
    try { await expect.poll(async () => (await runtimeState()).player.x, { timeout: 9000 }).toBeLessThan(745); }
    finally { await page.keyboard.up('a'); }
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog', { name: /Conversation with Hotel Clerk/ })).toBeVisible();
    await ask('Did you recognize their face?');
    await expect(page.getByRole('status')).toContainText('Not sent.');
    expect((await runtimeState()).conversation.history).toHaveLength(1);
    expect(requests).toHaveLength(2);
    expect(pageErrors).toEqual([]);
});
