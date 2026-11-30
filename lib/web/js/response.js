import { Blob } from 'web:blob';
import { formDataFromId } from 'web:formdata';
import * as formOps from 'formdata.go';

const kHeaders = Symbol('headers');
const kBodySource = Symbol('bodySource');
const kBodyStream = Symbol('bodyStream');
const kBodyUsed = Symbol('bodyUsed');
const kContentType = Symbol('contentType');

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const NO_BODY_STATUSES = new Set([204, 205, 304]);

function toHeaders(init) {
    return new Headers(init ?? {});
}

function normalizeBody(body, headers) {
    if (body === null || body === undefined) {
        return { kind: 'none' };
    }

    if (typeof ReadableStream === 'function' && body instanceof ReadableStream) {
        return { kind: 'stream', stream: body };
    }

    if (body instanceof Blob) {
        if (body.type && !headers.has('content-type')) {
            headers.set('content-type', body.type);
        }
        return {
            kind: 'blob',
            blob: body,
            contentType: body.type || null
        };
    }

    if (body instanceof ArrayBuffer) {
        return { kind: 'bytes', bytes: new Uint8Array(body) };
    }

    if (ArrayBuffer.isView(body)) {
        return {
            kind: 'bytes',
            bytes: new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
        };
    }

    if (typeof body === 'string') {
        if (!headers.has('content-type')) {
            headers.set('content-type', 'text/plain;charset=UTF-8');
        }
        return {
            kind: 'bytes',
            bytes: encoder.encode(body),
            contentType: headers.get('content-type')
        };
    }

    if (body instanceof URLSearchParams) {
        if (!headers.has('content-type')) {
            headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
        }
        return {
            kind: 'bytes',
            bytes: encoder.encode(body.toString()),
            contentType: headers.get('content-type')
        };
    }

    throw new TypeError('Unsupported Response body type');
}

function createResponse(metadata, source, headers, contentType) {
    const instance = Object.create(Response.prototype);
    instance._status = metadata.status;
    instance._statusText = metadata.statusText;
    instance._url = metadata.url;
    instance._type = metadata.type;
    instance._redirected = Boolean(metadata.redirected);
    instance[kHeaders] = headers;
    instance[kBodySource] = source;
    instance[kBodyStream] = undefined;
    instance[kBodyUsed] = Boolean(metadata.bodyUsed);
    instance[kContentType] = contentType || '';
    return instance;
}

function metadataOf(instance) {
    return {
        status: instance._status,
        statusText: instance._statusText,
        url: instance._url,
        type: instance._type,
        redirected: instance._redirected
    };
}

function bodyStreamOf(instance) {
    if (instance[kBodyStream] !== undefined) {
        return instance[kBodyStream];
    }

    const source = instance[kBodySource];
    if (!source || source.kind === 'none') {
        instance[kBodyStream] = null;
        return null;
    }

    if (source.kind === 'stream') {
        instance[kBodyStream] = source.stream;
        return instance[kBodyStream];
    }

    if (source.kind === 'bytes') {
        const bytes = source.bytes;
        instance[kBodyStream] = new ReadableStream({
            start(controller) {
                if (bytes.byteLength > 0) {
                    controller.enqueue(bytes);
                }
                controller.close();
            }
        });
        instance[kBodySource] = { kind: 'stream', stream: instance[kBodyStream] };
        return instance[kBodyStream];
    }

    if (source.kind === 'blob') {
        instance[kBodyStream] = source.blob.stream();
        instance[kBodySource] = { kind: 'stream', stream: instance[kBodyStream] };
        return instance[kBodyStream];
    }

    instance[kBodyStream] = null;
    return null;
}

function copySource(source) {
    if (!source) return { kind: 'none' };
    if (source.kind === 'bytes') {
        return { kind: 'bytes', bytes: new Uint8Array(source.bytes) };
    }
    if (source.kind === 'blob') {
        return { kind: 'blob', blob: source.blob, contentType: source.contentType };
    }
    if (source.kind === 'stream') {
        return { kind: 'stream', stream: source.stream };
    }
    return { kind: 'none' };
}

async function consumeBodyBytes(instance) {
    if (instance[kBodyUsed]) {
        throw new TypeError('body stream already read');
    }

    const stream = bodyStreamOf(instance);
    if (stream === null) {
        instance[kBodyUsed] = true;
        return new Uint8Array(0);
    }

    if (stream.locked) {
        throw new TypeError('body stream is locked');
    }

    instance[kBodyUsed] = true;
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    let finished = false;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                finished = true;
                break;
            }
            if (value === null || value === undefined) {
                continue;
            }

            let chunk;
            if (value instanceof Uint8Array) {
                chunk = value;
            } else if (value instanceof ArrayBuffer) {
                chunk = new Uint8Array(value);
            } else if (ArrayBuffer.isView(value)) {
                chunk = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
            } else {
                throw new TypeError('Body stream produced a non-binary chunk');
            }

            chunks.push(chunk);
            total += chunk.byteLength;
        }
    } catch (error) {
        try {
            await reader.cancel(error);
        } catch {
            // The stream may already be errored or closed.
        }
        throw error;
    } finally {
        if (finished) {
            reader.releaseLock();
        }
    }

    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

class Response {
    constructor(body = null, init = {}) {
        init = init ?? {};

        const status = init.status === undefined ? 200 : Number(init.status);
        if (!Number.isInteger(status) || status < 200 || status > 599) {
            throw new RangeError('Response status must be between 200 and 599');
        }

        const statusText = init.statusText === undefined ? '' : String(init.statusText);
        const headers = toHeaders(init.headers);
        const source = normalizeBody(body, headers);

        if (NO_BODY_STATUSES.has(status) && source.kind !== 'none') {
            throw new TypeError('Response with this status cannot have a body');
        }

        const metadata = {
            status,
            statusText,
            url: init.url === undefined ? '' : String(init.url),
            type: init.type === undefined ? 'default' : String(init.type),
            redirected: Boolean(init.redirected)
        };

        const contentType = source.contentType || headers.get('content-type') || '';
        return createResponse(metadata, source, headers, contentType);
    }

    get status() {
        return this._status;
    }

    get statusText() {
        return this._statusText;
    }

    get ok() {
        return this._status >= 200 && this._status <= 299;
    }

    get redirected() {
        return this._redirected;
    }

    get url() {
        return this._url;
    }

    get type() {
        return this._type;
    }

    get headers() {
        return this[kHeaders];
    }

    get body() {
        return bodyStreamOf(this);
    }

    get bodyUsed() {
        return this[kBodyUsed];
    }

    async arrayBuffer() {
        const bytes = await consumeBodyBytes(this);
        return bytes.buffer;
    }

    async text() {
        return decoder.decode(await consumeBodyBytes(this));
    }

    async json() {
        return JSON.parse(await this.text());
    }

    async blob() {
        const bytes = await consumeBodyBytes(this);
        const type = this.headers.get('content-type') || this[kContentType] || '';
        return new Blob([bytes], { type });
    }

    async formData() {
        const contentType = this.headers.get('content-type') || this[kContentType] || '';
        if (!contentType) {
            throw new TypeError('Could not parse content as FormData');
        }

        const bytes = await consumeBodyBytes(this);
        const id = formOps.op_formdata_decode(bytes, contentType);
        return formDataFromId(id);
    }

    clone() {
        if (this[kBodyUsed]) {
            throw new TypeError('Cannot clone a Response with disturbed body');
        }

        const headers = new Headers(this.headers);
        const clone = createResponse(metadataOf(this), { kind: 'none' }, headers, this[kContentType]);

        if (this[kBodyStream] !== undefined) {
            if (this[kBodyStream] === null) {
                return clone;
            }
            if (this[kBodyStream].locked) {
                throw new TypeError('Cannot clone a Response whose body stream is locked');
            }

            const [left, right] = this[kBodyStream].tee();
            this[kBodyStream] = left;
            this[kBodySource] = { kind: 'stream', stream: left };
            clone[kBodyStream] = right;
            clone[kBodySource] = { kind: 'stream', stream: right };
            return clone;
        }

        const source = this[kBodySource];
        if (source && source.kind === 'stream') {
            const [left, right] = source.stream.tee();
            this[kBodySource] = { kind: 'stream', stream: left };
            clone[kBodySource] = { kind: 'stream', stream: right };
            return clone;
        }

        clone[kBodySource] = copySource(source);
        return clone;
    }

    static error() {
        return createResponse(
            { status: 0, statusText: '', url: '', type: 'error', redirected: false, bodyUsed: true },
            { kind: 'none' },
            new Headers(),
            ''
        );
    }

    static redirect(url, status = 302) {
        if (![301, 302, 303, 307, 308].includes(status)) {
            throw new RangeError('Invalid redirect status');
        }
        return new Response(null, {
            status,
            headers: { location: String(url) }
        });
    }

    static json(data, init = {}) {
        const body = JSON.stringify(data);
        const headers = new Headers(init.headers ?? {});
        if (!headers.has('content-type')) {
            headers.set('content-type', 'application/json');
        }
        return new Response(body, { ...init, headers });
    }
}

export { Response };
