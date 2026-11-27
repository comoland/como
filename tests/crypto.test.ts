import { describe, assert } from 'como:test';

describe('crypto verify', async ({ test }) => {
    test('a bad signature is false and a bad key rejects', async () => {
        const pair = await crypto.subtle.generateKey(
            { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048 },
            true,
            ['sign', 'verify']
        );
        const data = new TextEncoder().encode('hello');
        const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, data));
        signature[0] ^= 0xff;

        const verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, signature, data);
        assert.equal(verified, false, 'a wrong signature should verify as false');

        let caught: unknown;
        try {
            await crypto.subtle.verify('RSASSA-PKCS1-v1_5', { key: 'not-a-key' }, signature, data);
        } catch (e) {
            caught = e;
        }
        assert.ok(caught instanceof Error, 'a garbage key should reject');
    });
});
