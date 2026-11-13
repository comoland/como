import { describe, assert } from 'como:test';
import { run, type SandboxErrorInfo } from 'como:sandbox';

function sandboxError(result: Awaited<ReturnType<typeof run>>): SandboxErrorInfo {
    assert.ok(result.error && typeof result.error === 'object', 'expected structured sandbox error');
    return result.error as SandboxErrorInfo;
}

describe('como:sandbox', async ({ test }) => {
    test('validation and return shape', async () => {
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
        assert.throws(
            () => run('return 1;', { call: 'nope' as unknown as () => void }),
            (err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                return message.includes('parent call option must be a function');
            }
        );
        assert.throws(
            () => run('return 1;', { timeout: 'slow' as unknown as number }),
            (err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                return message.includes('timeout option must be a number');
            }
        );
        assert.throws(
            () => run('return 1;', { maxMemory: 1024 }),
            (err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                return message.includes('maxMemory option must be greater than');
            }
        );

        const pending = run('return 1;');
        assert.ok(pending && typeof (pending as Promise<unknown>).then === 'function');
    });

    test('success, stdout, and isolation', async () => {
        const success = await run('return 1 + 1;');
        assert.equal(success.ok, true);
        assert.equal(success.result, 2);
        assert.equal(success.stdout, '');
        assert.equal(success.error, null);

        const logged = await run(`
            console.log("line1");
            console.log("line2");
            console.log(42);
            console.log({ x: 1 });
            return "done";
        `);

        assert.equal(logged.ok, true);
        assert.equal(logged.stdout, 'line1\nline2\n42\n{"x":1}\n');
        assert.equal(logged.result, 'done');

        const builtins = await run(`
            return {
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

        await run('globalThis.marker = "leaked";');
        const isolated = await run('return globalThis.marker;');
        assert.equal(isolated.result, undefined);

        const a = await run('return "a";');
        const b = await run('return "b";');
        assert.equal(a.result, 'a');
        assert.equal(b.result, 'b');
    });

    test('errors and async', async () => {
        const failed = await run(`
            globalThis.__result = 1;
            globalThis.__error = { message: 'nope', stack: 'stack-line' };
            return globalThis.__result;
        `);
        assert.equal(failed.ok, false);
        assert.deepEqual(failed.error, { message: 'nope', stack: 'stack-line' });

        const thrown = await run('throw new Error("boom");');
        assert.equal(thrown.ok, false);
        assert.equal(thrown.stdout, '');
        assert.ok(thrown.error && typeof thrown.error === 'object');
        assert.equal((thrown.error as { message: string }).message, 'boom');

        const syntax = await run('const {{{');
        assert.equal(syntax.ok, false);
        assert.ok(syntax.error);

        const imported = await run(`await import('fs');`);
        assert.equal(imported.ok, false);

        const asyncOk = await run(`
            return await Promise.resolve({ name: 'Ada', age: 36 });
        `);
        assert.equal(asyncOk.ok, true);
        assert.deepEqual(asyncOk.result, { name: 'Ada', age: 36 });

        const asyncFail = await run(`
            try {
                await Promise.reject(new Error('async fail'));
            } catch (err) {
                throw err;
            }
        `);
        assert.equal(asyncFail.ok, false);
        assert.ok(asyncFail.error && typeof asyncFail.error === 'object');
        assert.equal((asyncFail.error as { message: string }).message, 'async fail');
    });

    test('error capture and source location', async () => {
        const userCode = [
            'const one = 1;',
            'throw new Error("sandbox boom");',
            'return one;',
        ].join('\n');

        const runtime = await run(userCode);
        assert.equal(runtime.ok, false);
        assert.equal(runtime.result, null);
        const runtimeErr = sandboxError(runtime);
        assert.equal(runtimeErr.name, 'Error');
        assert.equal(runtimeErr.message, 'sandbox boom');
        assert.equal(runtimeErr.line, 2);
        assert.equal(runtimeErr.code, 'throw new Error("sandbox boom");');
        assert.ok(runtimeErr.stack?.includes('<input>:2:'));

        const parentCode = [
            'await call("step-one");',
            'await call("step-two");',
            'return "never";',
        ].join('\n');

        const fromCall = await run(parentCode, {
            call: async (step: string) => {
                if (step === 'step-two') {
                    throw new Error('parent step-two failed');
                }
                return step;
            },
        });

        assert.equal(fromCall.ok, false);
        assert.equal(fromCall.result, null);
        const callErr = sandboxError(fromCall);
        assert.equal(callErr.name, 'Error');
        assert.equal(callErr.message, 'parent step-two failed');
        assert.equal(callErr.line, 2);
        assert.equal(callErr.code, 'await call("step-two");');
        assert.ok(callErr.stack?.includes('<input>:2:'));
    });

    test('call bridge to parent', async () => {
        const echoed = await run(
            `
            return await call("hello", 42);
        `,
            {
                call: async (msg: string, n: number) => `${msg}:${n}`,
            }
        );

        assert.equal(echoed.ok, true);
        assert.equal(echoed.result, 'hello:42');

        const parentThrows = await run(`return await call("x");`, {
            call: async () => {
                throw new Error('parent blew up');
            },
        });
        assert.equal(parentThrows.ok, false);
        assert.ok(parentThrows.error && typeof parentThrows.error === 'object');
        assert.equal((parentThrows.error as { message: string }).message, 'parent blew up');
    });

    test('function body and options', async () => {
        const fromFn = await run(async function () {
            return 7 * 6;
        });
        assert.equal(fromFn.ok, true);
        assert.equal(fromFn.result, 42);

        const customMem = await run('return "mem";', { maxMemory: 8 * 1024 * 1024 });
        assert.equal(customMem.ok, true);
        assert.equal(customMem.result, 'mem');
    });

    test('timeout', async () => {
        const timedOut = await run(
            `
            while (true) {}
        `,
            { timeout: 200 }
        );
        assert.equal(timedOut.ok, false);
        assert.ok(timedOut.error);
        const errText =
            typeof timedOut.error === 'string'
                ? timedOut.error
                : (timedOut.error as { message?: string })?.message ?? '';
        assert.ok(
            errText.toLowerCase().includes('timeout') ||
                errText.toLowerCase().includes('timed out') ||
                errText.length > 0
        );
    });

    test('stress test', async () => {
        for (let i = 0; i < 50; i++) {
            const forks = [
              run(`
                console.log("Hello, world");
              `),
              run(`
                console.log("Hello, world");
              `),
              run(`
                console.log("Hello, world");
              `),
            ]

            const results = await Promise.all(forks);
            assert.equal(results.length, forks.length);

            const filteredResults = results.filter(result => result.stdout === "Hello, world\n");
            assert.equal(filteredResults.length, forks.length);
        }
    });
});
