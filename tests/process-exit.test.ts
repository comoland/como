import { describe, assert } from 'como:test';
import exec from 'std:exec';
import path from 'path';

const runComo = async (script: string) => {
    const chunks: Buffer[] = [];
    const collect = (chunk: Uint8Array) => {
        chunks.push(Buffer.from(chunk));
    };
    try {
        await exec.command('go', ['run', '.', script]).stdout(collect).stderr(collect).run();
        return { code: 0, output: Buffer.concat(chunks).toString() };
    } catch (e) {
        return {
            code: (e as { code?: number }).code ?? 1,
            output: Buffer.concat(chunks).toString()
        };
    }
};

describe('process.exit', async ({ test }) => {
    test('process.exit() exits with status 0', async () => {
        const script = path.resolve(import.meta.dir, './fixtures/process-exit-0.js');
        const { code, output } = await runComo(script);
        assert.equal(code, 0, `process.exit() should exit 0, got ${code}`);
        assert.ok(!/panic|native panic/i.test(output), `must not panic: ${output}`);
    }, { timeout: 30000 });

    test('process.exit(3) exits with status 3', async () => {
        const script = path.resolve(import.meta.dir, './fixtures/process-exit-3.js');
        const { code, output } = await runComo(script);
        // go run remaps a non-zero child status to 1 and prints "exit status N"
        assert.ok(code !== 0, `process.exit(3) should be non-zero, got ${code}`);
        assert.match(output, /exit status 3/, 'go run should report the process exit status 3');
        assert.ok(!/panic|native panic/i.test(output), `must not panic: ${output}`);
    }, { timeout: 30000 });

    test('process.exit with a non-integer throws TypeError', () => {
        let caught: unknown;
        try {
            // @ts-expect-error intentional bad argument
            process.exit('x');
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'should throw');
        assert.match(String((caught as Error).message), /exit code must be an integer/);
    });
});
