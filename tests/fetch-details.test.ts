import { describe, assert } from 'como:test';
import { createServer, ServerRequest, ServerResponse } from 'std:server';

describe('fetch details', async ({ test }) => {
    test('redirect error, status text, set-cookie, and referer', async () => {
        let referer: string | null = 'missing';
        const server = createServer({ address: '127.0.0.1:0' }, async (req: ServerRequest, res: ServerResponse) => {
            referer = req.headers.get('referer');
            if (req.path === '/redir') {
                res.status(302);
                res.setHeader('Location', '/ok');
                await res.end('');
                return;
            }
            res.status(200);
            res.appendHeader('Set-Cookie', 'a=1; Expires=Wed, 21 Oct 2015 07:28:00 GMT');
            res.appendHeader('Set-Cookie', 'b=2; Expires=Thu, 22 Oct 2015 07:28:00 GMT');
            await res.end('ok');
        });

        await server.listen();
        const base = `http://${server.address}`;
        try {
            let rejected: unknown;
            try {
                await fetch(`${base}/redir`, { redirect: 'error' });
            } catch (e) {
                rejected = e;
            }
            assert.ok(rejected instanceof Error, 'redirect: error should reject');

            const response = await fetch(`${base}/ok`);
            assert.equal(response.statusText, 'OK');
            const cookies = response.headers.getSetCookie();
            assert.equal(cookies.length, 2, `cookies were ${JSON.stringify(cookies)}`);
            assert.ok(String(cookies[0]).includes('a=1'));
            assert.ok(String(cookies[1]).includes('b=2'));
            assert.equal(referer, null);
        } finally {
            await server.close();
        }
    });
});
