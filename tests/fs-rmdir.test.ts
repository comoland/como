import { describe, assert } from 'como:test';
import fs from 'fs/promises';

describe('fs.rmdir', async ({ test }) => {
    test('rejects a non-empty directory and leaves the file', async () => {
        const dir = '/tmp/como-rmdir-full';
        const file = `${dir}/keep.txt`;
        await fs.mkdir(dir);
        await fs.writeFile(file, 'keep');

        let caught: unknown;
        try {
            await fs.rmdir(dir);
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'rmdir of a non-empty directory should reject');
        const still = await fs.readFile(file, 'utf8');
        assert.equal(still, 'keep', 'the file inside must still exist');

        await fs.unlink(file);
        await fs.rmdir(dir);
        assert.ok(!(await fs.exists(dir)), 'rmdir of an empty directory should succeed');
    });
});
