import { describe, assert } from 'como:test';
import { createServer, ServerRequest, ServerResponse } from 'std:server';

describe('fetch clone and formData', async ({ test }) => {
    test('clone reads the body twice and formData parses multipart', async () => {
        const boundary = '----como-boundary';
        const multipart = [
            `--${boundary}`,
            'Content-Disposition: form-data; name="name"',
            '',
            'Ada',
            `--${boundary}--`,
            ''
        ].join('\r\n');

        const server = createServer({ address: '127.0.0.1:0' }, async (req: ServerRequest, res: ServerResponse) => {
            if (req.path === '/form') {
                res.setHeader('Content-Type', `multipart/form-data; boundary=${boundary}`);
                await res.end(multipart);
                return;
            }
            res.setHeader('Content-Type', 'text/plain');
            await res.end('hello-clone');
        });

        await server.listen();
        const base = `http://${server.address}`;
        try {
            const response = await fetch(`${base}/text`);
            const cloned = response.clone();
            assert.equal(await response.text(), 'hello-clone');
            assert.equal(await cloned.text(), 'hello-clone');

            const formResponse = await fetch(`${base}/form`);
            const form = await formResponse.formData();
            assert.equal(form.get('name'), 'Ada');
        } finally {
            await server.close();
        }
    });
});
