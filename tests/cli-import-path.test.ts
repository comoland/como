import { describe, assert } from 'como:test';
import exec from 'std:exec';
import path from 'path';

const failScript = path.resolve(import.meta.dir, './fixtures/cli-fail.js');

const runComo = async (script: string) => {
    const chunks: Buffer[] = [];
    try {
        await exec
            .command('go', ['run', '.', script])
            .stdout((chunk: Uint8Array) => {
                chunks.push(Buffer.from(chunk));
            })
            .run();
        return { code: 0, output: Buffer.concat(chunks).toString() };
    } catch (e) {
        return {
            code: (e as { code?: number }).code ?? 1,
            output: Buffer.concat(chunks).toString()
        };
    }
};

describe('cli import path', async ({ test }) => {
    test('a throwing script exits non-zero', async () => {
        const { code, output } = await runComo(failScript);
        assert.ok(code !== 0, `expected non-zero exit, got ${code}`);
        assert.match(output, /boom/, 'error message should be printed');
    }, { timeout: 30000 });

    test('a path with a quote is treated as a path, not injected code', async () => {
        const quoted = path.resolve(import.meta.dir, './fixtures/a"b.js');
        await exec
            .command('python3', [
                '-c',
                `open(${JSON.stringify(quoted)}, "w").write("throw new Error('quoted-path-loaded');\\n")`
            ])
            .run();

        try {
            const { code, output } = await runComo(quoted);
            assert.ok(code !== 0, `quoted path script should throw, got exit ${code}`);
            assert.match(output, /quoted-path-loaded/, 'quoted path must load the file, not inject source');
        } finally {
            await exec.command('rm', ['-f', quoted]).run();
        }
    }, { timeout: 30000 });
});
