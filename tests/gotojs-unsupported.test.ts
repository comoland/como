import { describe, assert } from 'como:test';
import * as ops from 'std:exec.go';

describe('unsupported Go values', async ({ test }) => {
    test('a value Go cannot encode throws instead of exiting', () => {
        let caught: unknown;
        try {
            ops.unsupported();
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'should throw an Error');
        assert.match(String((caught as Error).message), /cannot convert/);
        assert.equal(1 + 1, 2, 'execution continues');
    });
});
