import { describe, assert } from 'como:test';

describe('require bad mjs', async ({ test }) => {
    test('require of a syntax-error .mjs throws a catchable error', () => {
        let caught: unknown;
        try {
            require('./fixtures/require/bad.mjs');
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'should throw an Error');
        assert.ok(!/native panic/i.test(String((caught as Error).message)), 'must not panic through the trampoline');
    });

    test('the script keeps running after require fails', () => {
        try {
            require('./fixtures/require/bad.mjs');
        } catch {
            // recovered
        }

        assert.equal(1 + 1, 2, 'execution continues after the throw');
    });
});
