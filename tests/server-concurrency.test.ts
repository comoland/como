import { describe, assert, sleep } from 'como:test';
import fs from 'fs/promises';
import server2 from 'std:server2';

type Handler = (ctx: {
    req: {
        path: string;
        ip: string;
        body: () => string;
        on: (event: 'data') => Promise<boolean>;
    };
    res: {
        body: (value: string) => void;
        end: () => void;
    };
}) => void;

const http = server2.http as unknown as (
    address: string | Record<string, unknown>,
    handler: Handler
) => { close: () => void };

describe('server2 concurrency', async ({ test }) => {
    test('serves concurrent requests together', async () => {
        const port = 20000 + Math.floor(Math.random() * 10000);
        let active = 0;
        let maxActive = 0;
        const server = http(`127.0.0.1:${port}`, ({ res }) => {
            active += 1;
            if (active > maxActive) {
                maxActive = active;
            }
            setTimeout(() => {
                active -= 1;
                res.body('ok');
            }, 200);
        });

        try {
            const url = `http://127.0.0.1:${port}/c`;
            const bodies = await Promise.all(
                Array.from({ length: 100 }, () => fetch(url).then(response => response.text()))
            );
            assert.ok(bodies.every(body => body === 'ok'), 'every request should complete');
            assert.ok(maxActive > 1, `requests overlapped ${maxActive} at a time`);
        } finally {
            server.close();
        }
    });

    test('close during an in-flight request returns', async () => {
        const port = 21000 + Math.floor(Math.random() * 10000);
        let release: () => void = () => {};
        const held = new Promise<void>(resolve => {
            release = resolve;
        });
        let entered = false;
        const server = http(`127.0.0.1:${port}`, ({ res }) => {
            entered = true;
            void held.then(() => {
                try {
                    res.body('late');
                } catch {
                    // close may already have dropped the request
                }
            });
        });

        try {
            const pending = fetch(`http://127.0.0.1:${port}/hold`).catch(() => undefined);
            for (let i = 0; i < 50 && !entered; i++) {
                await sleep(10);
            }
            assert.ok(entered, 'handler should be in flight');

            const status = await Promise.race([
                Promise.resolve().then(() => {
                    server.close();
                    return 'closed';
                }),
                sleep(2000).then(() => 'hung')
            ]);
            release();
            await Promise.race([pending, sleep(500)]);
            assert.equal(status, 'closed');
        } finally {
            release();
            server.close();
        }
    });

    test('req.on(data) resolves and the next request still runs', async () => {
        const port = 22000 + Math.floor(Math.random() * 10000);
        const server = http(`127.0.0.1:${port}`, ({ req, res }) => {
            if (req.path === '/data') {
                void req.on('data').then(has => {
                    res.body(has ? 'yes' : 'no');
                });
                return;
            }
            res.body('next');
        });

        try {
            const base = `http://127.0.0.1:${port}`;
            const first = await Promise.race([
                fetch(`${base}/data`, { method: 'POST', body: 'hi' }).then(response => response.text()),
                sleep(1500).then(() => 'hung')
            ]);
            assert.equal(first, 'yes');

            const second = await fetch(`${base}/next`);
            assert.equal(await second.text(), 'next');
        } finally {
            server.close();
        }
    });

    test('does not serve ./static unless staticDir is set', async () => {
        const port = 23000 + Math.floor(Math.random() * 10000);
        const leakDir = `${process.cwd()}/static`;
        const name = `como-leak-${Date.now()}.txt`;
        const leak = `${leakDir}/${name}`;
        await fs.mkdir(leakDir, { recursive: true });
        await fs.writeFile(leak, 'leaked');

        const server = http(`127.0.0.1:${port}`, ({ req, res }) => {
            res.body(`handler:${req.path}`);
        });

        try {
            const response = await fetch(`http://127.0.0.1:${port}/static/${name}`);
            assert.equal(await response.text(), `handler:/static/${name}`);
        } finally {
            server.close();
            await fs.rm(leak, { force: true }).catch(() => undefined);
            const left = await fs.readdir(leakDir).catch(() => ['kept']);
            if (left.length === 0) {
                await fs.rmdir(leakDir).catch(() => undefined);
            }
        }
    });

    test('maxBodySize rejects an oversized body', async () => {
        const port = 24000 + Math.floor(Math.random() * 10000);
        const server = http({ address: `127.0.0.1:${port}`, maxBodySize: 4 }, ({ req, res }) => {
            try {
                res.body(`ok:${req.body()}`);
            } catch {
                res.body('too-large');
            }
        });

        try {
            const response = await fetch(`http://127.0.0.1:${port}/body`, {
                method: 'POST',
                body: 'hello'
            });
            assert.equal(await response.text(), 'too-large');
        } finally {
            server.close();
        }
    });

    test('ignores X-Forwarded-For unless the peer is trusted', async () => {
        const port = 25000 + Math.floor(Math.random() * 10000);
        const open = http({ address: `127.0.0.1:${port}` }, ({ req, res }) => {
            res.body(req.ip);
        });
        try {
            const response = await fetch(`http://127.0.0.1:${port}/ip`, {
                headers: { 'X-Forwarded-For': '1.2.3.4' }
            });
            assert.equal(await response.text(), '127.0.0.1');
        } finally {
            open.close();
        }

        const trustedPort = port + 1;
        const trusted = http(
            { address: `127.0.0.1:${trustedPort}`, trustedProxies: ['127.0.0.1'] },
            ({ req, res }) => {
                res.body(req.ip);
            }
        );
        try {
            const response = await fetch(`http://127.0.0.1:${trustedPort}/ip`, {
                headers: { 'X-Forwarded-For': '1.2.3.4, 10.0.0.8' }
            });
            assert.equal(await response.text(), '1.2.3.4');
        } finally {
            trusted.close();
        }
    });

    test('a symlink out of staticDir returns 404', async () => {
        const port = 26000 + Math.floor(Math.random() * 10000);
        const root = `/tmp/como-server2-static-${Date.now()}`;
        const outside = `/tmp/como-server2-outside-${Date.now()}.txt`;
        await fs.mkdir(root, { recursive: true });
        await fs.writeFile(`${root}/ok.txt`, 'public');
        await fs.writeFile(outside, 'secret');
        await fs.symlink(outside, `${root}/escape.txt`);

        const server = http(
            { address: `127.0.0.1:${port}`, staticDir: root, staticPrefix: '/static/' },
            ({ res }) => {
                res.body('handler');
            }
        );

        try {
            const base = `http://127.0.0.1:${port}`;
            const ok = await fetch(`${base}/static/ok.txt`);
            assert.equal(ok.status, 200);
            assert.equal(await ok.text(), 'public');

            const escaped = await fetch(`${base}/static/escape.txt`);
            assert.equal(escaped.status, 404);
            const body = await escaped.text();
            assert.ok(!body.includes('secret'), 'symlink target must not be served');
        } finally {
            server.close();
            await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
            await fs.rm(outside, { force: true }).catch(() => undefined);
        }
    });
});
