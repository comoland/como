import { describe, assert } from 'como:test';

const unsupported = ['deriveBits', 'deriveKey', 'exportKey', 'wrapKey', 'unwrapKey'];

describe('unsupported subtle crypto', async ({ test }) => {
    test('derive, export, and wrap reject with NotSupportedError', async () => {
        for (const name of unsupported) {
            let caught: unknown;
            try {
                await crypto.subtle[name]();
            } catch (e) {
                caught = e;
            }
            assert.ok(caught instanceof Error, `${name} should reject`);
            assert.equal((caught as Error).name, 'NotSupportedError', `${name} should be NotSupportedError`);
        }
    });

    test('digest and importKey still work', async () => {
        const digest = await crypto.subtle.digest('SHA-256', new Uint8Array([1, 2, 3]));
        const bytes = digest instanceof Uint8Array ? digest : new Uint8Array(digest);
        assert.equal(bytes.length, 32);

        const key = await crypto.subtle.importKey(
            'raw',
            new Uint8Array(16),
            { name: 'AES-GCM' },
            false,
            ['encrypt']
        );
        assert.equal(key.type, 'secret');
    });
});
