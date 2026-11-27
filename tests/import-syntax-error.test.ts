import { describe, assert } from 'como:test';

describe('import syntax error', async ({ test }) => {
    test('dynamic import of a syntax error rejects with SyntaxError', async () => {
        let caught: unknown;
        try {
            await import('./fixtures/syntax-error.js');
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof SyntaxError, 'should reject with SyntaxError');
    });

    test('the script keeps running after a failed import', async () => {
        try {
            await import('./fixtures/syntax-error.js');
        } catch {
            // recovered
        }

        assert.equal(1 + 1, 2, 'execution continues after the import rejects');
    });
});
