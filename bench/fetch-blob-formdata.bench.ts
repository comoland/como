import { encodeFormDataBody } from 'web:formdata';
import { benchmarkSuite, benchSync, stress, timeThese } from 'como:bench';
import server2 from 'std:server2';

const PORT = Number(process.env.BENCH_PORT ?? 8190);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PAYLOAD_SIZE = Number(process.env.BENCH_PAYLOAD_BYTES ?? 64 * 1024);
const SMALL_ITERATIONS = Number(process.env.BENCH_SMALL_ITERATIONS ?? 200);
const FETCH_ITERATIONS = Number(process.env.BENCH_FETCH_ITERATIONS ?? 50);

function makePayload(size = PAYLOAD_SIZE) {
    const bytes = new Uint8Array(size);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = i & 0xff;
    }
    return bytes;
}

function makeFormData(withFile = true) {
    const fd = new FormData();
    fd.append('name', 'bench-user');
    fd.append('meta', JSON.stringify({ run: Date.now(), size: PAYLOAD_SIZE }));

    if (withFile) {
        const blob = new Blob([makePayload()], { type: 'application/octet-stream' });
        fd.append('file', blob, 'payload.bin');
    }

    return fd;
}

function startServer() {
    const payload = makePayload();

    return server2.http(`:${PORT}`, ({ req, res }) => {
        switch (req.path) {
            case '/bytes': {
                res.header('Content-Type', 'application/octet-stream');
                res.body(payload);
                break;
            }
            case '/form': {
                const raw = req.buffer();
                const byteLength = raw.byteLength;
                res.header('Content-Type', 'application/json');
                res.body(JSON.stringify({ ok: true, bytes: byteLength }));
                break;
            }
            default:
                res.status(404);
                res.body('not found');
        }
    });
}

await benchmarkSuite('Fetch + Blob + FormData Benchmarks', async () => {
    const payload = makePayload();
    let sharedBlob = new Blob([payload], { type: 'application/octet-stream' });
    let sharedFormData = makeFormData(true);
    let encodedForm = encodeFormDataBody(sharedFormData);

    await timeThese(
        {
            'Blob create (64KB)': () => {
                sharedBlob = new Blob([payload], { type: 'application/octet-stream' });
            },
            'Blob.text()': async () => {
                await sharedBlob.text();
            },
            'Blob.arrayBuffer()': async () => {
                await sharedBlob.arrayBuffer();
            },
            'FormData append text': () => {
                const fd = new FormData();
                fd.append('a', 'value');
                fd.append('b', 'another');
            },
            'FormData append Blob file': () => {
                const fd = new FormData();
                fd.append('file', sharedBlob, 'payload.bin');
            },
            'FormData encode multipart': () => {
                sharedFormData = makeFormData(true);
                encodedForm = encodeFormDataBody(sharedFormData);
            }
        },
        {
            title: 'Micro benchmarks',
            iterations: SMALL_ITERATIONS
        }
    );

    const server = startServer();

    try {
        await timeThese(
            {
                'fetch GET /bytes -> arrayBuffer': async () => {
                    const response = await fetch(`${BASE_URL}/bytes`);
                    await response.arrayBuffer();
                },
                'fetch POST FormData /form': async () => {
                    const fd = makeFormData(true);
                    const response = await fetch(`${BASE_URL}/form`, {
                        method: 'POST',
                        body: fd
                    });
                    await response.json();
                },
                'fetch POST encoded bytes /form': async () => {
                    const response = await fetch(`${BASE_URL}/form`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': encodedForm.contentType
                        },
                        body: new Uint8Array(encodedForm.bytes)
                    });
                    await response.json();
                },
                'Request + fetch(FormData)': async () => {
                    const request = new Request(`${BASE_URL}/form`, {
                        method: 'POST',
                        body: makeFormData(true)
                    });
                    const response = await fetch(request);
                    await response.json();
                }
            },
            {
                title: 'Fetch integration',
                iterations: FETCH_ITERATIONS
            }
        );

        await stress(
            'concurrent fetch POST FormData',
            async () => {
                const response = await fetch(`${BASE_URL}/form`, {
                    method: 'POST',
                    body: makeFormData(true)
                });

                if (!response.ok) {
                    throw new Error(`unexpected status ${response.status}`);
                }

                await response.json();
            },
            {
                durationMs: Number(process.env.BENCH_STRESS_MS ?? 3000),
                concurrency: Number(process.env.BENCH_CONCURRENCY ?? 8)
            }
        );

        await stress(
            'Blob.arrayBuffer read loop',
            async () => {
                await sharedBlob.arrayBuffer();
            },
            {
                durationMs: Number(process.env.BENCH_STRESS_MS ?? 2000),
                concurrency: 1
            }
        );
    } finally {
        server.close();
    }

    benchSync('FormData encode sanity check', () => {
        encodeFormDataBody(makeFormData(true));
    }, { iterations: 10 });
});
