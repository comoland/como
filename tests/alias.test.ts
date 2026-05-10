import path from 'node:path';
import { describe, assert } from 'como:test';

process.registerAlias('@alias', path.resolve(import.meta.dirname, 'fixtures', 'alias'));
process.registerAlias('@alias2', './tests/fixtures/alias');

describe('alias import', async ({ test }) => {
    test('alias import', async () => {
        // @ts-expect-error
        const im = await import('@alias/m');
        assert.equal(im.default, 9);
        assert.equal(im.VAR, 8);
    });

    test('alias import with extension', async () => {
        // @ts-expect-error
        const im = await import('@alias/m.ts');
        assert.equal(im.default, 9);
        assert.equal(im.VAR, 8);
    });

    test('alias import with extension and directory', async () => {
        // @ts-expect-error
        const im = await import('@alias2/m/index.ts');
        assert.equal(im.default, 11);
        assert.equal(im.VAR, 8);
    });
});
