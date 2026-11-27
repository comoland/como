import { describe, assert } from 'como:test';
import server2 from 'std:server2';

describe('server2 bad write', async ({ test }) => {
    test('http(3000) throws a catchable TypeError', () => {
        let caught: unknown;
        try {
            server2.http(3000 as unknown as string, () => {});
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'should throw');
        assert.ok(!/native panic/i.test(String((caught as Error).message)), 'must not panic');
        assert.match(String((caught as Error).message), /listen address must be a string|TypeError/);
    });

    test('res.write(123) throws TypeError and the server keeps serving', async () => {
        const port = 18000 + Math.floor(Math.random() * 10000);
        let writeCaught = false;
        const server = server2.http(`:${port}`, ({ req, res }: { req: { path: string }; res: { write: (v: unknown) => void; body: (v: string) => void } }) => {
            if (req.path === '/bad') {
                try {
                    res.write(123);
                } catch (e) {
                    writeCaught = e instanceof Error && /TypeError: stream accepts buffer or string only/.test(String((e as Error).message));
                    res.body('caught');
                    return;
                }
                res.body('not-caught');
                return;
            }

            res.body('ok');
        });

        try {
            const base = `http://127.0.0.1:${port}`;
            const bad = await fetch(`${base}/bad`);
            assert.equal(await bad.text(), 'caught');
            assert.ok(writeCaught, 'res.write(123) should throw a catchable TypeError');

            const ok = await fetch(`${base}/ok`);
            assert.equal(await ok.text(), 'ok');
        } finally {
            server.close();
        }
    });
});
