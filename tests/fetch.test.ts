import { describe, assert } from 'como:test';
import server2 from 'std:server2';
import { createServer, ServerRequest, ServerResponse } from 'std:server';

describe('fetch basics', async ({ test }) => {
    test('fetch requests', async () => {
        const enc = new TextEncoder();
        const m = enc.encode('abcd'.repeat(10000));
        const view = m.subarray(1, 5);
        // Create a test server
        const port = 18000 + Math.floor(Math.random() * 10000);
        const server = server2.http(`:${port}`, ({ req, res }) => {
            switch (req.path) {
                case '/buffer':
                    res.body(view);
                    break;
                case '/buffer2':
                    res.body(Buffer.from('abcd'.repeat(10000)).subarray(1, 5));
                    break;
                case '/post-json':
                    const body = JSON.parse(req.body());
                    const contentType = req.header('Content-Type');
                    const headers = req.headers();
                    res.header('Content-Type', 'application/json');
                    res.body(
                        JSON.stringify({
                            message: 'test post response',
                            contentType: contentType,
                            body: body,
                            headers: headers
                        })
                    );
                    break;
                case '/post-form': {
                    const contentType = req.header('Content-Type');
                    const rawBody = req.buffer();
                    const bodyBytes = rawBody instanceof Uint8Array ? rawBody : new Uint8Array(rawBody);
                    const bodyText = new TextDecoder().decode(bodyBytes);
                    res.header('Content-Type', 'application/json');
                    res.body(
                        JSON.stringify({
                            contentType,
                            rawLength: bodyBytes.byteLength,
                            includesTextField: bodyText.includes('name="text"'),
                            includesFileField: bodyText.includes('filename="data.bin"'),
                            includesFileType: bodyText.includes('Content-Type: text/plain')
                        })
                    );
                    break;
                }
                case '/test':
                    res.header('Content-Type', 'application/json');
                    res.body(JSON.stringify({ message: 'test response' }));
                    break;
                case '/redirect':
                    res.redirect('/test', 302);
                    res.end();
                    break;
                case '/error':
                    res.status(500);
                    res.body('error response');
                    break;
                case '/timeout':
                    setTimeout(() => {
                        res.body('timeout response');
                    }, 1000);
                    break;
                case '/stream':
                    res.header('Content-Type', 'text/plain');
                    res.write('hello ');
                    setTimeout(() => {
                        res.write('world');
                        res.end();
                    }, 50);
                    break;
                default:
                    res.status(404);
                    res.end();
            }
        });

        const baseUrl = `http://127.0.0.1:${port}`;

        try {
            // Test GET request
            const getResponse = await fetch(`${baseUrl}/test`, { method: 'GET' });
            const getData = await getResponse.json();
            assert.equal(getData, { message: 'test response' });

            // Test POST request
            const postResponse = await fetch(`${baseUrl}/test`, {
                method: 'POST',
                body: 'test body'
            });
            const postData = await postResponse.json();
            assert.equal(postData, { message: 'test response' });

            // Test redirect
            const redirectResponse = await fetch(`${baseUrl}/redirect`, {
                redirect: 'follow'
            });
            const redirectData = await redirectResponse.json();
            assert.equal(redirectData, { message: 'test response' });
            assert.equal(redirectResponse.status, 200);

            // Test error response
            const errorResponse = await fetch(`${baseUrl}/error`, { method: 'GET' });
            const errorText = await errorResponse.text();
            assert.equal(errorText, 'error response');
            assert.equal(errorResponse.status, 500);

            // Test timeout
            const timeoutResponse = await fetch(`${baseUrl}/timeout`, { method: 'GET' });
            const timeoutText = await timeoutResponse.text();
            assert.equal(timeoutText, 'timeout response');

            // Test json body post
            const jsonResponse = await fetch(`${baseUrl}/post-json`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ message: 'test post' })
            });

            const jsonData = await jsonResponse.json();
            assert.equal(jsonResponse.status, 200);
            assert.equal(jsonData.contentType, 'application/json');
            assert.equal(jsonData.headers['Content-Type'], 'application/json');

            // Test buffer response
            const bufferResponse = await fetch(`${baseUrl}/buffer`, { method: 'GET' });
            const bufferData = await bufferResponse.arrayBuffer();
            assert.equal(new Uint8Array(bufferData).length, 4);
            assert.equal(new TextDecoder().decode(new Uint8Array(bufferData)), 'bcda');

            // Test buffer2 response
            const buffer2Response = await fetch(`${baseUrl}/buffer2`, { method: 'GET' });
            const buffer2Data = await buffer2Response.arrayBuffer();
            assert.equal(Buffer.from(buffer2Data).length, 4);
            assert.equal(Buffer.from(buffer2Data).toString(), 'bcda');

            const formData = new FormData();
            formData.append('text', 'value');
            formData.append('file', new Blob([new Uint8Array([1, 2, 3])], { type: 'text/plain' }), 'data.bin');

            const formResponse = await fetch(`${baseUrl}/post-form`, {
                method: 'POST',
                body: formData
            });
            const formResult = await formResponse.json();
            assert.equal(formResponse.status, 200);
            assert.ok(formResult.contentType.includes('multipart/form-data'));
            assert.ok(formResult.rawLength > 0);
            assert.ok(formResult.includesTextField);
            assert.ok(formResult.includesFileField);
            assert.ok(formResult.includesFileType);
            // Streaming body: chunks arrive before the response finishes
            const streamResponse = await fetch(`${baseUrl}/stream`, { method: 'GET' });
            assert.ok(streamResponse.body, 'response.body should be a ReadableStream');
            const streamReader = streamResponse.body.getReader();
            const streamDecoder = new TextDecoder();
            let streamed = '';
            for (let chunk = await streamReader.read(); !chunk.done; chunk = await streamReader.read()) {
                streamed += streamDecoder.decode(chunk.value, { stream: true });
            }
            assert.equal(streamed, 'hello world');
        } catch (e) {
            throw e;
        } finally {
            server.close();
        }
    });

    test('returns a Response, aborts, and enforces maxBodySize', async () => {
        let cookieHeader: string | null = null;
        const server = createServer(
            { address: '127.0.0.1:0' },
            async (req: ServerRequest, res: ServerResponse) => {
                switch (req.path) {
                    case '/ok':
                        await res.end('ok');
                        return;
                    case '/big':
                        await res.end('0123456789');
                        return;
                    case '/set-cookie':
                        res.appendHeader('Set-Cookie', 'session=abc; Path=/');
                        await res.end('set');
                        return;
                    case '/read-cookie':
                        cookieHeader = req.headers.get('cookie');
                        await res.end(cookieHeader ?? '');
                        return;
                    case '/no-content':
                        res.status(204);
                        await res.end();
                        return;
                    case '/slow':
                        await new Promise(resolve => setTimeout(resolve, 500));
                        try {
                            await res.end('slow');
                        } catch {
                            // The client aborted and the server closed the response.
                        }
                        return;
                    case '/stream-abort':
                        await res.write('first');
                        await new Promise(resolve => setTimeout(resolve, 200));
                        try {
                            await res.end('second');
                        } catch {
                            // The client aborted and the server closed the response.
                        }
                        return;
                    default:
                        res.status(404);
                        await res.end('');
                }
            }
        );

        await server.listen();
        const base = `http://${server.address}`;

        try {
            const response = await fetch(`${base}/ok`);
            assert.instance(response, Response);
            assert.is(response.bodyUsed, false);
            assert.equal(await response.text(), 'ok');
            assert.is(response.bodyUsed, true);

            const noContent = await fetch(`${base}/no-content`);
            assert.instance(noContent, Response);
            assert.equal(noContent.status, 204);
            assert.is(noContent.body, null);
            assert.equal(await noContent.text(), '');

            const request = new Request(`${base}/ok`, { method: 'POST', body: 'payload' });
            const requestResponse = await fetch(request);
            assert.is(request.bodyUsed, true, 'fetch should consume the request body');
            assert.equal(await requestResponse.text(), 'ok');

            const controller = new AbortController();
            const aborted = fetch(`${base}/slow`, { signal: controller.signal });
            setTimeout(() => controller.abort(), 20);
            let abortError: any = null;
            try {
                await aborted;
            } catch (error) {
                abortError = error;
            }
            assert.ok(abortError instanceof Error, 'aborted fetch should reject with an Error');
            assert.is(abortError.name, 'AbortError');

            const alreadyAborted = new AbortController();
            alreadyAborted.abort();
            let preAbortedError: any = null;
            try {
                await fetch(`${base}/ok`, { signal: alreadyAborted.signal });
            } catch (error) {
                preAbortedError = error;
            }
            assert.is(preAbortedError?.name, 'AbortError');

            const streamAbort = new AbortController();
            const streaming = await fetch(`${base}/stream-abort`, { signal: streamAbort.signal });
            const streamingReader = streaming.body.getReader();
            const firstChunk = await streamingReader.read();
            assert.equal(new TextDecoder().decode(firstChunk.value), 'first');
            streamAbort.abort();
            let streamAbortError: any = null;
            try {
                await streamingReader.read();
            } catch (error) {
                streamAbortError = error;
            }
            assert.is(streamAbortError?.name, 'AbortError');

            let timeoutError: any = null;
            try {
                await fetch(`${base}/slow`, { timeout: 25 });
            } catch (error) {
                timeoutError = error;
            }
            assert.ok(timeoutError instanceof Error, 'timed out fetch should reject with an Error');
            assert.match(timeoutError.message, /timeout|deadline/i);

            const limited = await fetch(`${base}/big`, { maxBodySize: 4 });
            let sizeError: any = null;
            try {
                await limited.text();
            } catch (error) {
                sizeError = error;
            }
            assert.ok(sizeError instanceof Error, 'oversized body should reject');
            assert.match(sizeError.message, 'maxBodySize');

            await (await fetch(`${base}/set-cookie`, { credentials: 'include' })).text();
            await (await fetch(`${base}/read-cookie`, { credentials: 'include' })).text();
            assert.ok(String(cookieHeader).includes('session=abc'), 'cookie jar should persist between fetches');

            cookieHeader = null;
            await (await fetch(`${base}/read-cookie`, { credentials: 'omit' })).text();
            assert.is(cookieHeader, null, 'credentials omit should skip the cookie jar');
        } finally {
            await server.close();
        }
    });

    test('headers', async () => {
        const headers = new Headers({
            'Content-Type': 'application/json',
            'X-Custom': 'value'
        });

        headers.append('X-Custom', 'value2');
        headers.set('X-New', 'new-value');

        assert.ok(headers.has('Content-Type'));
        assert.equal(headers.get('Content-Type'), 'application/json');
        assert.equal(headers.get('X-Custom'), 'value, value2');
        assert.equal(headers.get('X-New'), 'new-value');
    });
});
