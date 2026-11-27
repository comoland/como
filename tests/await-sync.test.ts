import { describe, assert } from 'como:test';

describe('AwaitSync', async ({ test }) => {
    test('a delayed promise resolves through op_async', async () => {
        const value = await Como.op_async((n: number) => {
            return new Promise(resolve => {
                setTimeout(() => resolve(n + 1), 20);
            });
        }, 41);
        assert.equal(value, 42);
    });

    test('a rejected promise rejects through op_async', async () => {
        let message = '';
        try {
            await Como.op_async(() => Promise.reject(new Error('await-sync-nope')));
        } catch (e) {
            message = e instanceof Error ? e.message : String(e);
        }
        assert.ok(message.includes('await-sync-nope'), message);
    });
});
