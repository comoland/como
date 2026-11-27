import { describe, assert } from 'como:test';

describe('crypto generateKey', async ({ test }) => {
    test('a missing modulusLength throws and 2048 still generates', async () => {
        let caught: unknown;
        try {
            await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5' }, true, ['sign']);
        } catch (e) {
            caught = e;
        }
        assert.ok(caught instanceof Error, 'missing modulusLength should throw');
        assert.match(String((caught as Error).message), /modulusLength must be an integer/);

        const key = await crypto.subtle.generateKey(
            { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048 },
            true,
            ['sign', 'verify']
        );
        assert.ok(key.publicKey, 'a valid modulusLength should generate a key');
        assert.ok(key.privateKey, 'a valid modulusLength should generate a private key');
    });
});
