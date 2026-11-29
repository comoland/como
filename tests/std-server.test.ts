import { describe, expect, sleep } from 'como:test';
import fs from 'fs/promises';
// @ts-ignore Como runtime module
import { createServer, ServerRequest, ServerResponse } from 'std:server';

describe('std:server', async ({ test }) => {
    test('handles basic request/response lifecycle', async () => {
        const messages: string[] = [];
        const server = createServer({ address: '127.0.0.1:0' }, async (req: ServerRequest, res: ServerResponse) => {
            messages.push(`${req.method} ${req.path}`);
            const body = await req.text();
            messages.push(body);
            res.setHeader('content-type', 'text/plain');
            res.status(201);
            await res.end(`echo:${body}`);
        });

        await server.listen();

        const url = `http://${server.address}/hello`;
        const response = await fetch(url, {
            method: 'POST',
            body: 'como'
        });

        expect(response.status).toBe(201);
        expect(await response.text()).toBe('echo:como');
        expect(messages).toMatchObject(['POST /hello', 'como']);

        await server.close();
    });

    test('supports streaming response chunks', async () => {
        const server = createServer({ address: '127.0.0.1:0' }, async (_req: ServerRequest, res: ServerResponse) => {
            res.setHeader('content-type', 'text/plain');
            await res.write('part-1');
            await sleep(10);
            await res.write('-part-2');
            await res.end('-done');
        });

        await server.listen();

        const response = await fetch(`http://${server.address}/stream`);
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('part-1-part-2-done');

        await server.close();
    });

    test('close during an in-flight request returns', async () => {
        let release: () => void = () => {};
        const held = new Promise<void>(resolve => {
            release = resolve;
        });
        let entered = false;
        const server = createServer({ address: '127.0.0.1:0' }, async (_req: ServerRequest, res: ServerResponse) => {
            entered = true;
            await held;
            try {
                await res.end('late');
            } catch {
                // close fails the request before the handler finishes
            }
        });

        await server.listen();
        const pending = fetch(`http://${server.address}/hold`).catch(() => undefined);
        for (let i = 0; i < 50 && !entered; i++) {
            await sleep(10);
        }
        expect(entered).toBe(true);

        const status = await Promise.race([
            server.close().then(() => 'closed'),
            sleep(2000).then(() => 'hung')
        ]);
        release();
        await Promise.race([pending, sleep(500)]);
        expect(status).toBe('closed');
    });

    test('serves concurrent requests together', async () => {
        let active = 0;
        let maxActive = 0;
        const server = createServer({ address: '127.0.0.1:0' }, async (_req: ServerRequest, res: ServerResponse) => {
            active += 1;
            if (active > maxActive) {
                maxActive = active;
            }
            await sleep(200);
            active -= 1;
            await res.end('ok');
        });

        await server.listen();
        const url = `http://${server.address}/c`;
        const bodies = await Promise.all(
            Array.from({ length: 100 }, () => fetch(url).then(response => response.text()))
        );
        expect(bodies.every(body => body === 'ok')).toBe(true);
        expect(maxActive).toBeGreaterThan(1);
        await server.close();
    });

    test('a symlink out of the static dir returns 404', async () => {
        const root = `/tmp/como-static-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
        const outside = `/tmp/como-static-outside-${Date.now()}.txt`;
        const server = createServer(
            { address: '127.0.0.1:0', staticDir: root, staticPrefix: '/static/' },
            async (_req: ServerRequest, res: ServerResponse) => {
                res.status(404);
                await res.end('missing');
            }
        );

        try {
            await fs.mkdir(root, { recursive: true });
            await fs.writeFile(`${root}/ok.txt`, 'public');
            await fs.writeFile(outside, 'secret');
            await fs.symlink(outside, `${root}/escape.txt`);
            await fs.symlink(`${root}/ok.txt`, `${root}/inside.txt`);

            await server.listen();
            const base = `http://${server.address}`;
            const ok = await fetch(`${base}/static/ok.txt`);
            expect(ok.status).toBe(200);
            expect(await ok.text()).toBe('public');

            const inside = await fetch(`${base}/static/inside.txt`);
            expect(inside.status).toBe(200);
            expect(await inside.text()).toBe('public');

            const escaped = await fetch(`${base}/static/escape.txt`);
            expect(escaped.status).toBe(404);
            expect(await escaped.text()).not.toContain('secret');
        } finally {
            await server.close();
            await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
            await fs.rm(outside, { force: true }).catch(() => undefined);
        }
    });

    test('maxBodySize rejects an oversized body', async () => {
        const server = createServer({ address: '127.0.0.1:0', maxBodySize: 4 }, async (req: ServerRequest, res: ServerResponse) => {
            try {
                const text = await req.text();
                await res.end(`ok:${text}`);
            } catch {
                await res.end('too-large');
            }
        });

        await server.listen();
        try {
            const response = await fetch(`http://${server.address}/body`, {
                method: 'POST',
                body: 'hello'
            });
            expect(await response.text()).toBe('too-large');
        } finally {
            await server.close();
        }
    });

    test('ignores X-Forwarded-For unless the peer is trusted', async () => {
        const handler = async (req: ServerRequest, res: ServerResponse) => {
            await res.end(String(req.ip));
        };
        const open = createServer({ address: '127.0.0.1:0' }, handler);
        await open.listen();
        try {
            const response = await fetch(`http://${open.address}/ip`, {
                headers: { 'X-Forwarded-For': '1.2.3.4' }
            });
            expect(await response.text()).toBe('127.0.0.1');
        } finally {
            await open.close();
        }

        const trusted = createServer({ address: '127.0.0.1:0', trustedProxies: ['127.0.0.1'] }, handler);
        await trusted.listen();
        try {
            const response = await fetch(`http://${trusted.address}/ip`, {
                headers: { 'X-Forwarded-For': '1.2.3.4' }
            });
            expect(await response.text()).toBe('1.2.3.4');
        } finally {
            await trusted.close();
        }
    });
});
