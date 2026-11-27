import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import devConfig, { aiNpcServerEnv } from '../vite/config.dev.mjs';

test('Vite reads project-root .env.local for server-only OpenAI settings', () => {
    const previousKey = process.env.OPENAI_API_KEY;
    const previousModel = process.env.OPENAI_MODEL;
    const previousLabEnabled = process.env.NPC_LAB_LIVE_ENABLED;
    const previousLabLimit = process.env.NPC_LAB_MAX_REQUESTS;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_MODEL;
    delete process.env.NPC_LAB_LIVE_ENABLED;
    delete process.env.NPC_LAB_MAX_REQUESTS;
    const root = mkdtempSync(join(tmpdir(), 'dead-end-ai-env-'));
    try {
        writeFileSync(join(root, '.env.local'), 'OPENAI_API_KEY=fixture-key-only\nOPENAI_MODEL=fixture-model\nNPC_LAB_LIVE_ENABLED=1\nNPC_LAB_MAX_REQUESTS=3\n');
        assert.deepEqual(aiNpcServerEnv('development', root),
            { apiKey: 'fixture-key-only', model: 'fixture-model', npcLabLiveEnabled: true, npcLabMaxRequests: 3 });
        const emptyRoot = mkdtempSync(join(tmpdir(), 'dead-end-ai-empty-env-'));
        try {
            assert.deepEqual(aiNpcServerEnv('development', emptyRoot),
                { apiKey: '', model: 'gpt-6-luna', npcLabLiveEnabled: false, npcLabMaxRequests: 10 });
        } finally { rmSync(emptyRoot, { recursive: true, force: true }); }
    } finally {
        rmSync(root, { recursive: true, force: true });
        if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = previousKey;
        if (previousModel === undefined) delete process.env.OPENAI_MODEL;
        else process.env.OPENAI_MODEL = previousModel;
        if (previousLabEnabled === undefined) delete process.env.NPC_LAB_LIVE_ENABLED;
        else process.env.NPC_LAB_LIVE_ENABLED = previousLabEnabled;
        if (previousLabLimit === undefined) delete process.env.NPC_LAB_MAX_REQUESTS;
        else process.env.NPC_LAB_MAX_REQUESTS = previousLabLimit;
    }
});

test('development server binds localhost port 8080 without automatic port fallback', () => {
    const config = devConfig({ mode: 'development' });
    assert.equal(config.server.host, '127.0.0.1');
    assert.equal(config.server.port, 8080);
    assert.equal(config.server.strictPort, true);
    assert.ok(config.plugins.some(plugin => plugin.name === 'dead-end-ai-npc-dev-only'));
});
