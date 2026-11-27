import { expect, test } from '@playwright/test';

test('@playable-offline Arthur investigation stays authored across dialogue and movement', async ({ page }) => {
    const classifierRequests: string[] = [];
    page.on('request', request => {
        if (request.url().includes('/__dev/ai-npc/')) classifierRequests.push(request.url());
    });
    const player = () => page.evaluate(async () => {
        const path = '/src/runtime.ts';
        const runtime = await import(/* @vite-ignore */ path);
        return runtime.session.getPlayer() as { locationId: string; x: number; y: number };
    });
    async function walk(key: string, reached: (position: { x: number; y: number }) => boolean) {
        await page.keyboard.down(key);
        try { await expect.poll(async () => reached(await player()), { timeout: 9000 }).toBe(true); }
        finally { await page.keyboard.up(key); }
    }
    async function ask(question: string, reply: RegExp) {
        await page.locator('#conversation-message').fill(question);
        await page.locator('.dialogue-compose button[type="submit"]').click();
        await expect(page.locator('.dialogue-bubble-response')).toContainText(reply);
    }

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'New Game' }).click();
    await expect(page.getByRole('heading', { name: 'The lobby' })).toBeVisible();
    // React can show the location heading before Phaser has connected world input.
    await expect.poll(async () => {
        await page.keyboard.down('d');
        await page.waitForTimeout(100);
        await page.keyboard.up('d');
        return (await player()).x;
    }, { timeout: 9000 }).toBeGreaterThan(245);
    await walk('d', position => position.x >= 670);
    await expect(page.getByText('Talk to the receptionist')).toBeVisible();
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog', { name: /Conversation with Hotel Clerk/ })).toBeVisible();
    await ask('What did you see last night?', /Around midnight I looked up from desk paperwork/);
    await ask('Did you see their face?', /did not get a clear view of their face/);
    await ask('You said the person came from Room 407.', /I did not say which room/);
    await ask('Did Daniel check out?', /register marks Daniel Mercer checked out.*did not process/);
    await ask('Was there anything unusual about his checkout?', /initials box.*blank/);
    await ask('Who handled the checkout?', /initials box.*blank/);
    const saved = await page.evaluate(async () => {
        const path = '/src/runtime.ts';
        const runtime = await import(/* @vite-ignore */ path);
        return runtime.session.getSave();
    });
    expect(saved.discoveries.map((item: { id: string }) => item.id)).toEqual([
        'receptionist-midnight-account-v3', 'receptionist-checkout-account', 'receptionist-checkout-irregularity',
    ]);
    await page.getByRole('button', { name: /Leave/ }).click();
    await expect(page.getByRole('dialog', { name: /Conversation with/ })).toHaveCount(0);
    const xBefore = (await player()).x;
    await page.keyboard.down('d');
    await page.waitForTimeout(350);
    await page.keyboard.up('d');
    expect((await player()).x).toBeGreaterThan(xBefore);
    await page.keyboard.down('a');
    try { await expect(page.getByText('Talk to the receptionist')).toBeVisible({ timeout: 9000 }); }
    finally { await page.keyboard.up('a'); }
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog', { name: /Conversation with Hotel Clerk/ })).toBeVisible();
    await page.locator('#conversation-message').fill('Did you see their face?');
    await page.locator('.dialogue-compose button[type="submit"]').click();
    await expect(page.getByRole('status')).toContainText('Not sent.');
    expect(await page.evaluate(async () => {
        const path = '/src/runtime.ts';
        const runtime = await import(/* @vite-ignore */ path);
        return runtime.session.getSnapshot().conversation?.history.length;
    })).toBe(1);
    const after = await page.evaluate(async () => {
        const path = '/src/runtime.ts';
        const runtime = await import(/* @vite-ignore */ path);
        return runtime.session.getSave();
    });
    expect(after.discoveries).toEqual(saved.discoveries);
    expect(classifierRequests).toEqual([]);
});
