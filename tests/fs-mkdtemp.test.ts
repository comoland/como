import { describe, assert } from 'como:test';
import fs from 'fs/promises';
import os from 'os';

describe('fs.mkdtemp', async ({ test }) => {
    test('keeps the directory part of the prefix', async () => {
        const base = await fs.mkdtemp(os.tmpdir() + '/como-');
        const created = await fs.mkdtemp(base + '/sub-');
        assert.ok(created.startsWith(base + '/sub-'), `expected ${base}/sub- prefix, got ${created}`);
        await fs.rmdir(created);
        await fs.rmdir(base);
    });
});
