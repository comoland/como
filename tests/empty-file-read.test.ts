import { describe, assert } from 'como:test';
import fs from 'fs/promises';

describe('empty file read', async ({ test }) => {
    test('reading an empty file returns a zero-length buffer', async () => {
        const file = '/tmp/empty-file-read.txt';
        await fs.writeFile(file, Buffer.alloc(0));

        const data = await fs.readFile(file);
        assert.ok(data != null, 'empty read must not be null');
        assert.equal(data.length, 0, 'empty read length should be 0');

        await fs.unlink(file);
    });
});
