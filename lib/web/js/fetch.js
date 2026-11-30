import { FormData, encodeFormDataBody, kFormDataId } from 'web:formdata';
import { Headers } from 'web:headers';
import { Blob } from 'web:blob';
import { TextEncoder } from 'web:textencoder';
import * as fetchOps from 'fetch.go';

const encoder = new TextEncoder();

let ResponseClass = null;

async function loadResponseClass() {
    if (!ResponseClass) {
        ResponseClass = (await import('web:response')).Response;
    }
    return ResponseClass;
}

function abortError(reason) {
    if (reason !== undefined) {
        return reason;
    }

    if (typeof DOMException === 'function') {
        return new DOMException('The operation was aborted', 'AbortError');
    }

    const error = new Error('The operation was aborted');
    error.name = 'AbortError';
    return error;
}

function normalizeMethod(method = 'GET') {
    return String(method).toUpperCase();
}

function headersToRecord(headers) {
    const record = {};
    if (!headers) return record;

    if (typeof headers.forEach === 'function') {
        headers.forEach((value, key) => {
            record[String(key).toLowerCase()] = String(value);
        });
        return record;
    }

    if (Array.isArray(headers)) {
        for (const pair of headers) {
            if (Array.isArray(pair) && pair.length === 2) {
                record[String(pair[0]).toLowerCase()] = String(pair[1]);
            }
        }
        return record;
    }

    if (typeof headers === 'object') {
        for (const key of Object.keys(headers)) {
            const value = headers[key];
            if (value !== undefined && value !== null) {
                record[String(key).toLowerCase()] = String(value);
            }
        }
    }

    return record;
}

function hasInitOverrides(init) {
    if (!init) return false;

    return [
        'method',
        'headers',
        'body',
        'mode',
        'credentials',
        'cache',
        'redirect',
        'referrer',
        'integrity',
        'keepalive'
    ].some(key => init[key] !== undefined);
}

function hasHeader(headers, name) {
    return Object.keys(headers).some(key => key.toLowerCase() === name.toLowerCase());
}

function setHeaderIfMissing(headers, name, value) {
    if (!hasHeader(headers, name)) {
        headers[name] = value;
    }
}

async function normalizeRequestBody(options) {
    const body = options.body;
    if (body === undefined || body === null) {
        delete options.body;
        return;
    }

    if (!options.headers) {
        options.headers = {};
    }
    const headers = options.headers;

    if (body instanceof URLSearchParams) {
        setHeaderIfMissing(headers, 'Content-Type', 'application/x-www-form-urlencoded;charset=UTF-8');
        options.body = encoder.encode(body.toString());
        return;
    }

    if (body instanceof FormData || (body && body[kFormDataId])) {
        const { contentType, bytes } = encodeFormDataBody(body);
        setHeaderIfMissing(headers, 'Content-Type', contentType);
        options.body = bytes;
        return;
    }

    if (typeof body === 'string') {
        setHeaderIfMissing(headers, 'Content-Type', 'text/plain;charset=UTF-8');
        return;
    }

    if (body instanceof Blob) {
        if (body.type) {
            setHeaderIfMissing(headers, 'Content-Type', body.type);
        }
        options.body = new Uint8Array(await body.arrayBuffer());
        return;
    }

    if (body instanceof ArrayBuffer) {
        options.body = new Uint8Array(body);
        return;
    }

    if (ArrayBuffer.isView(body)) {
        options.body = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    }
}

async function requestToOptions(request, requestHasBody, consumeRequestBodyForFetch) {
    const options = {
        method: request.method,
        headers: headersToRecord(request.headers),
        credentials: request.credentials,
        mode: request.mode,
        cache: request.cache,
        redirect: request.redirect,
        referrer: request.referrer,
        integrity: request.integrity,
        keepalive: request.keepalive
    };

    if (requestHasBody(request)) {
        if (request.bodyUsed) {
            throw new TypeError('Request body is already used');
        }

        const consumed = consumeRequestBodyForFetch(request);
        if (consumed && consumed.bytes && (consumed.bytes.byteLength ?? consumed.bytes.length) > 0) {
            options.body =
                consumed.bytes instanceof Uint8Array ? consumed.bytes : new Uint8Array(consumed.bytes);
            if (consumed.contentType) {
                setHeaderIfMissing(options.headers, 'Content-Type', consumed.contentType);
            }
        }
    }

    return options;
}

async function normalizeInput(input, init) {
    if (typeof Request !== 'undefined' && input instanceof Request) {
        const { requestHasBody, consumeRequestBodyForFetch } = await import('web:request');
        // With no overrides, fetch consumes the request it was given. Only build a
        // replacement Request when the caller actually asked for one.
        const request = hasInitOverrides(init) ? new Request(input, init) : input;
        const options = await requestToOptions(request, requestHasBody, consumeRequestBodyForFetch);
        if (init?.timeout !== undefined) {
            options.timeout = init.timeout;
        }
        return {
            url: request.url,
            options,
            signal: init?.signal !== undefined ? init.signal : request.signal ?? null
        };
    }

    let url;
    if (typeof input === 'string') {
        url = new URL(input).href;
    } else if (typeof URL !== 'undefined' && input instanceof URL) {
        url = input.href;
    } else {
        throw new TypeError('Fetch input must be a string, URL, or Request');
    }

    const userOptions = init ?? {};
    if (typeof userOptions !== 'object') {
        throw new TypeError('Fetch init must be an object');
    }

    const options = { ...userOptions };
    options.method = normalizeMethod(options.method ?? 'GET');
    options.headers = headersToRecord(options.headers);

    const signal = options.signal ?? null;
    delete options.signal;

    if ((options.method === 'GET' || options.method === 'HEAD') && options.body !== undefined && options.body !== null) {
        throw new TypeError('Body not allowed for GET or HEAD requests');
    }

    await normalizeRequestBody(options);

    return { url, options, signal };
}

function validateMaxBodySize(value) {
    if (value === undefined || value === null) {
        return 0;
    }

    const size = Number(value);
    if (!Number.isFinite(size) || size < 0) {
        throw new TypeError('maxBodySize must be a non-negative number');
    }
    return size;
}

async function startFetch(url, options, signal) {
    if (signal) {
        if (typeof signal.addEventListener !== 'function') {
            throw new TypeError('signal must be an AbortSignal');
        }
        if (signal.aborted) {
            throw abortError(signal.reason);
        }
    }

    const start = fetchOps.op_fetch_start(url, options);

    if (!start || typeof start.id !== 'string' || !start.promise) {
        throw new Error('fetch start did not return a request handle');
    }

    const { id, promise } = start;
    promise.catch(() => {});

    let removeAbort = () => {};
    let rejectAborted = () => {};
    const aborted = new Promise((_, reject) => {
        rejectAborted = reject;
    });

    const onAbort = () => {
        try {
            fetchOps.op_fetch_cancel(id);
        } catch {
            // The native request may already be finished.
        }
        rejectAborted(abortError(signal?.reason));
    };

    if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
        removeAbort = () => signal.removeEventListener('abort', onAbort);
    }

    let raw;
    try {
        raw = await Promise.race([promise, aborted]);
    } catch (error) {
        removeAbort();
        if (signal?.aborted) {
            throw abortError(signal.reason);
        }
        throw error;
    }

    if (signal?.aborted) {
        removeAbort();
        try {
            fetchOps.op_fetch_cancel(id);
        } catch {
            // The native request may already be finished.
        }
        throw abortError(signal.reason);
    }

    return { raw, removeAbort };
}

async function buildResponse(raw, maxBodySize, removeAbort, signal) {
    const Response = await loadResponseClass();
    const init = {
        status: raw.status,
        statusText: raw.statusText,
        headers: raw.headers ?? {},
        url: raw.url ?? '',
        type: raw.type ?? 'basic',
        redirected: Boolean(raw.redirected)
    };

    const nullBodyStatus = raw.status === 204 || raw.status === 205 || raw.status === 304;
    if (!raw.bodyHandle || nullBodyStatus) {
        removeAbort();

        if (raw.bodyHandle) {
            const { Reader } = await import('std:io');
            const ioReader = Reader.fromHandle(raw.bodyHandle, { autoClose: true });
            try {
                await ioReader.close();
            } catch {
                // The handle may already be closed.
            }
        }

        return new Response(null, init);
    }

    if (typeof ReadableStream !== 'function') {
        removeAbort();
        throw new Error('ReadableStream is not available');
    }

    const { Reader } = await import('std:io');
    const ioReader = Reader.fromHandle(raw.bodyHandle, {
        autoClose: true,
        highWaterMark: 8 * 1024
    });

    let total = 0;
    const body = new ReadableStream(
        {
            async pull(controller) {
                try {
                    const chunk = await ioReader.read();
                    if (chunk === null) {
                        removeAbort();
                        controller.close();
                        return;
                    }

                    total += chunk.byteLength;
                    if (maxBodySize > 0 && total > maxBodySize) {
                        removeAbort();
                        try {
                            await ioReader.close();
                        } catch {
                            // The handle may already be closed.
                        }
                        controller.error(
                            new TypeError(`Response body exceeds maxBodySize of ${maxBodySize} bytes`)
                        );
                        return;
                    }

                    controller.enqueue(chunk);
                } catch (error) {
                    removeAbort();
                    controller.error(signal?.aborted ? abortError(signal.reason) : error);
                }
            },
            async cancel() {
                removeAbort();
                try {
                    await ioReader.close();
                } catch {
                    // The handle may already be closed.
                }
            }
        },
        { highWaterMark: 0 }
    );

    try {
        return new Response(body, init);
    } catch (error) {
        removeAbort();
        try {
            await ioReader.close();
        } catch {
            // The handle may already be closed.
        }
        throw error;
    }
}

async function fetch(input, init) {
    const maxBodySize = validateMaxBodySize(init?.maxBodySize);
    if (init && init.maxBodySize !== undefined) {
        init = { ...init };
        delete init.maxBodySize;
    }

    const { url, options, signal } = await normalizeInput(input, init);
    const { raw, removeAbort } = await startFetch(url, options, signal);
    return buildResponse(raw, maxBodySize, removeAbort, signal);
}

globalThis.fetch = fetch;

export { fetch };
