import { describe, assert } from 'como:test';
import exec from 'std:exec';
import path from 'path';

describe('process.env', async ({ test }) => {
    test('keeps values that contain "="', async () => {
        const script = path.resolve(import.meta.dir, './fixtures/process-env-equals.js');
        const inherited = Object.keys(process.env).map(key => `${key}=${process.env[key]}`);
        inherited.push('PROCESS_ENV_EQUALS=a=b=c');

        const chunks: Buffer[] = [];
        await exec
            .command('go', ['run', '.', script])
            .env(inherited)
            .stdout((chunk: Uint8Array) => {
                chunks.push(Buffer.from(chunk));
            })
            .run();

        assert.equal(Buffer.concat(chunks).toString().trim(), 'a=b=c');
    }, { timeout: 30000 });
});
