import { describe, assert } from 'como:test';

describe('native panic recovery', async ({ test }) => {
    test('a panic in a Go export is a catchable Error', () => {
        let caught: unknown;
        try {
            // process.exit asserts int64; a string panics in the Go export.
            // @ts-expect-error intentional bad argument
            process.exit('x');
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'should throw an Error');
        assert.match((caught as Error).message, /native panic/, 'message should mention the panic');
    });

    test('the script continues after a recovered panic', () => {
        try {
            // @ts-expect-error intentional bad argument
            process.exit('x');
        } catch {
            // recovered
        }

        assert.equal(1 + 1, 2, 'execution continues after the panic is caught');
    });
});
