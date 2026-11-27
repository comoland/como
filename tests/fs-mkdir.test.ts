import { describe, assert } from 'como:test';
import fs from 'fs/promises';

describe('fs.mkdir', async ({ test }) => {
    test('honors recursive and rejects an existing directory', async () => {
        const root = `/tmp/como-mkdir-${Date.now()}`;

        let missingParent: unknown;
        try {
            await fs.mkdir(`${root}/missing/child`);
        } catch (e) {
            missingParent = e;
        }
        assert.ok(missingParent instanceof Error, 'mkdir without recursive should reject');
        assert.ok(!(await fs.exists(`${root}/missing`)), 'missing parent must not be created');

        await fs.mkdir(`${root}/nested/child`, { recursive: true });
        const created = await fs.stat(`${root}/nested/child`);
        assert.ok(created.isDirectory(), 'recursive mkdir should create the directory');

        let existing: unknown;
        try {
            await fs.mkdir(`${root}/nested/child`);
        } catch (e) {
            existing = e;
        }
        assert.ok(existing instanceof Error, 'mkdir of an existing directory should reject');

        await fs.rmdir(`${root}/nested/child`);
        await fs.rmdir(`${root}/nested`);
        await fs.rmdir(root);
    });
});
