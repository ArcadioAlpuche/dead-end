import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function fixture(page: import('@playwright/test').Page, incompatible = false) {
    const providerCalls: string[] = [];
    page.on('request', request => { if (request.url().includes('/__dev/')) providerCalls.push(request.url()); });
    await page.goto('/?npcLab=1');
    await page.getByRole('button', { name: incompatible
        ? 'Load incompatible review fixture' : 'Load documented guest inquiry for offline review' }).click();
    await page.getByRole('region', { name: 'AI with reviewed examples' }).getByRole('button', { name: 'Review C' }).click();
    return providerCalls;
}

test('@npc-lab-offline documented guest inquiry is authorized and can continue without provider calls', async ({ page }) => {
    const providerCalls = await fixture(page);
    const review = page.getByRole('region', { name: 'Response review' });
    await expect(review).toContainText('System accepted');
    await expect(review).toContainText('daniel-checkout-register');
    await page.screenshot({ path: '/tmp/dead-end-npc-lab-shared-review.png', fullPage: true });
    await review.getByRole('button', { name: 'Accept wording and selected facts; continue' }).click();
    await expect(review).toContainText('Original response approved — wording unchanged');
    await expect(page.getByRole('article').first()).toContainText('Arthur (C)');
    await page.reload();
    await expect(page.getByRole('article').first()).toContainText('Arthur (C)');
    await page.getByRole('region', { name: 'Session controls' }).getByText('Session settings, management, and exports').click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export evaluation JSON' }).click();
    const data = JSON.parse(await readFile(await (await download).path()!, 'utf8'));
    expect(data.records[0].humanReviews[0].originalValidation.status).toBe('structured-valid-unverified-prose');
    expect(data.records[0].humanReviews[0].originalPolicy.authorizedKnowledgeIds)
        .toEqual(['daniel-checkout-register']);
    expect(data.records[0].humanReviews[0].originalPolicy.authorizedLeadIds ?? []).toEqual([]);
    expect(data.records[0].humanReviews[0].correctedValidation.status).toBe('structured-valid-unverified-prose');
    expect(data.records[0].humanReviews[0].outcome).toBe('human-approved-original');
    expect(data.records[0].humanReviews[0].changeKind).toBe('none');
    expect(data.records[0].humanReviews[0].reviewedExampleEligible).toBe(false);
    expect(data.humanReviewMetrics.originalAccepted).toBe(1);
    expect(providerCalls).toEqual([]);
});

test('@npc-lab-offline incompatible intent retains rejection and accepts explicit human correction', async ({ page }) => {
    const providerCalls = await fixture(page, true);
    const review = page.getByRole('region', { name: 'Response review' });
    await expect(review).toContainText('System rejected');
    await expect(review).toContainText('checkout-record');
    await review.getByLabel("Arthur's response").fill('The register shows Daniel Mercer has checked out.');
    await review.getByRole('button', { name: 'Apply suggested interpretation and re-evaluate' }).click();
    await expect(review).toContainText('Human metadata correction — system accepted');
    await expect(page.getByRole('article').first()).toContainText('human-corrected');
    await page.reload();
    await expect(page.getByRole('article').first()).toContainText('human-corrected');
    await page.getByRole('region', { name: 'Session controls' })
        .getByText('Session settings, management, and exports').click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export evaluation JSON' }).click();
    const data = JSON.parse(await readFile(await (await download).path()!, 'utf8'));
    expect(data.records[0].humanReviews[0].originalValidation.status).toBe('rejected');
    expect(data.records[0].humanReviews[0].correctedValidation.status).toBe('structured-valid-unverified-prose');
    expect(data.records[0].humanReviews[0].reviewedExampleEligible).toBe(false);
    expect(data.humanReviewMetrics.originalRejected).toBe(1);
    expect(providerCalls).toEqual([]);
});

test('@npc-lab-offline shared review stays readable on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fixture(page);
    await expect(page.getByRole('region', { name: 'Response review' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow).toBe(false);
    await page.screenshot({ path: '/tmp/dead-end-npc-lab-narrow.png', fullPage: true });
});

test('@npc-lab-offline explicit override keeps trust empty and remains ineligible for retrieval', async ({ page }) => {
    const providerCalls = await fixture(page, true);
    const review = page.getByRole('region', { name: 'Response review' });
    await review.getByRole('button', { name: 'Keep proposed interpretation and challenge rejection' }).click();
    await expect(review).toContainText('Validator disagreement');
    await review.getByRole('button', { name: 'Use diagnostic summary as draft' }).click();
    await review.getByLabel(/I acknowledge the remaining objection/).check();
    page.once('dialog', dialog => { void dialog.accept(); });
    await review.getByRole('button', { name: 'Confirm development-only override' }).click();
    await review.getByRole('button', { name: 'Continue with human override' }).click();
    await expect(page.getByRole('article').first()).toContainText('human-override');
    await page.reload();
    await expect(page.getByRole('article').first()).toContainText('human-override');
    await page.getByRole('region', { name: 'Session controls' }).getByText('Session settings, management, and exports').click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export validator disagreements' }).click();
    const data = JSON.parse(await readFile(await (await download).path()!, 'utf8'));
    expect(data.records[0].originalValidation.status).toBe('rejected');
    expect(data.records[0].correctedValidation.status).toBe('rejected');
    expect(data.records[0].overrideUsed).toBe(true);
    expect(data.records[0].reviewedExampleEligible).toBe(false);
    expect(providerCalls).toEqual([]);
});

test('@npc-lab-offline rejection permits alternate candidate and advanced diagnostics stay collapsed', async ({ page }) => {
    await fixture(page);
    const review = page.getByRole('region', { name: 'Response review' });
    await expect(review.getByText('Advanced diagnostics and interpretation')).toBeVisible();
    await expect(review.locator('details')).not.toHaveJSProperty('open', true);
    await review.getByLabel('Optional feedback').fill('The register wording is too certain.');
    await review.getByRole('button', { name: 'Reject response' }).click();
    await expect(review).toContainText('Human rejected');
    const preference = await page.evaluate(() => {
        const session = JSON.parse(localStorage.getItem('dead-end:npc-lab:arthur:session-v1')!);
        return Object.values(session.preferences)[0] as { choice: string | null };
    });
    expect(preference.choice).toBeNull();
    await page.getByRole('region', { name: 'Authored baseline' }).getByRole('button', { name: 'Review A' }).click();
    await expect(review).toContainText('Authored baseline');
    await review.getByRole('button', { name: 'Accept and continue with A' }).click();
    await expect(page.getByRole('article').first()).toContainText('Arthur (A)');
});
