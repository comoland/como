import { describe, assert } from 'como:test';
import { run } from 'como:sandbox';

describe('sandbox compile errors', async ({ test }) => {
    test('invalid syntax rejects with a readable message, not a native panic', async () => {
        const result = await run('let =');
        assert.equal(result.ok, false, 'compile error should not succeed');
        assert.ok(result.error, 'should report an error');
        const err = result.error as { message?: string; name?: string };
        const message = [err.name, err.message].filter(Boolean).join(' ');
        assert.ok(!/panic in async/i.test(message), `must not reject as panic in async: ${message}`);
        assert.match(message, /syntax|unexpected|invalid/i);
    });

    test('a following sandbox run still works', async () => {
        const result = await run('return 1 + 1;');
        assert.equal(result.ok, true);
        assert.equal(result.result, 2);
    });
});
