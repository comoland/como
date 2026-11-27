import { describe, assert } from 'como:test';

describe('native panic recovery', async ({ test }) => {
    test('a panic in a Go export is a catchable Error', () => {
        let caught: unknown;
        try {
            // registerAlias asserts string; a number panics in the Go export.
            process.registerAlias(1 as unknown as string, 'x');
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'should throw an Error');
        assert.match((caught as Error).message, /native panic/, 'message should mention the panic');
    });

    test('the script continues after a recovered panic', () => {
        try {
            process.registerAlias(1 as unknown as string, 'x');
        } catch {
            // recovered
        }

        assert.equal(1 + 1, 2, 'execution continues after the panic is caught');
    });
});
