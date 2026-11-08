import { describe, assert } from 'como:test';
import { run } from 'como:sandbox';

function runOk(code: string, memoryLimit?: number) {
    return run(`globalThis.__error = null;\n${code}`, memoryLimit);
}

describe('como:sandbox', async ({ test }) => {
    test('run()', async () => {
        assert.throws(
            () => run(''),
            (err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                return message.includes('code must be a non-empty string');
            }
        );
        assert.throws(
            () => run(123 as unknown as string),
            (err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                return message.includes('code must be a non-empty string');
            }
        );
        const pending = run('globalThis.__result = 1;');
        assert.ok(pending && typeof (pending as Promise<unknown>).then === 'function');

        const success = await runOk('globalThis.__result = 1 + 1;');
        assert.equal(success.ok, true);
        assert.equal(success.result, 2);
        assert.equal(success.stdout, '');
        assert.equal(success.error, null);

        const withoutClearedError = await run('globalThis.__result = 99;');
        assert.equal(withoutClearedError.ok, false);
        assert.equal(withoutClearedError.result, 99);

        const logged = await runOk(`
            console.log("line1");
            console.log("line2");
            console.log(42);
            console.log({ x: 1 });
        `);
        assert.equal(logged.stdout, 'line1\nline2');

        const builtins = await runOk(`
            globalThis.__result = {
                sqrt: Math.sqrt(16),
                parsed: JSON.parse('{"n":3}').n,
                year: new Date('2020-01-01T00:00:00Z').getUTCFullYear(),
                fetchType: typeof fetch,
            };
        `);
        assert.deepEqual(builtins.result, {
            sqrt: 4,
            parsed: 3,
            year: 2020,
            fetchType: 'undefined',
        });

        await runOk('globalThis.marker = "leaked";');
        const isolated = await runOk('globalThis.__result = globalThis.marker;');
        assert.equal(isolated.result, undefined);

        const a = await runOk('globalThis.__result = "a";');
        const b = await runOk('globalThis.__result = "b";');
        assert.equal(a.result, 'a');
        assert.equal(b.result, 'b');

        const failed = await run(`
            globalThis.__result = 1;
            globalThis.__error = { message: 'nope', stack: 'stack-line' };
        `);
        assert.equal(failed.ok, false);
        assert.deepEqual(failed.error, { message: 'nope', stack: 'stack-line' });

        const thrown = await run('throw new Error("boom");');
        assert.equal(thrown.ok, false);
        assert.equal(thrown.stdout, '');

        const syntax = await run('const {{{');
        assert.equal(syntax.ok, false);

        const imported = await run(`import fs from 'fs';`);
        assert.equal(imported.ok, false);

        const asyncOk = await run(`
            globalThis.__error = null;
            globalThis.__result = null;
            Promise.resolve({ name: 'Ada', age: 36 }).then((value) => {
                globalThis.__result = value;
            });
        `);
        assert.equal(asyncOk.ok, true);
        assert.deepEqual(asyncOk.result, { name: 'Ada', age: 36 });

        const asyncFail = await run(`
            globalThis.__error = null;
            globalThis.__result = null;
            Promise.reject(new Error('async fail')).catch((err) => {
                globalThis.__error = { message: err.message };
            });
        `);
        assert.equal(asyncFail.ok, false);
        assert.deepEqual(asyncFail.error, { message: 'async fail' });

        const customMem = await runOk('globalThis.__result = "mem";', 8 * 1024 * 1024);
        assert.equal(customMem.result, 'mem');

        const defaultMem = await runOk('globalThis.__result = 7;', 0);
        assert.equal(defaultMem.result, 7);
    });
});
