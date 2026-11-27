import { loadEnv } from 'vite';
import { readLiveBudget } from './liveBudget.ts';

try {
    const budget = readLiveBudget(process.env);
    const serverEnv = loadEnv('development', process.cwd(), '');
    if (!serverEnv.OPENAI_API_KEY) throw new Error('Server-side OPENAI_API_KEY is missing.');
    console.log(`Live evaluation opted in: at most ${budget.maxCalls} calls and ${budget.maxTokens} reported tokens.`);
    console.log('The cost cap is an estimate, not a provider billing guarantee.');
} catch (error) {
    console.error(error instanceof Error ? error.message : 'Live evaluation preflight failed.');
    process.exitCode = 1;
}
