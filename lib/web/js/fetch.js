import { FormData, encodeFormDataBody, formDataFromId, kFormDataId } from 'web:formdata';
import { Headers } from 'web:headers';
import * as formOps from 'formdata.go';

var methods = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'POST', 'PUT'];
function normalizeMethod(method) {
    var upcased = method.toUpperCase();
    return methods.indexOf(upcased) > -1 ? upcased : method;
}

const _fetch = globalThis.fetch;
globalThis.fetch = async (...args) => {
    let req = args[0];
    let opt = args[1];

    const { Request, requestHasBody, consumeRequestBodyForFetch } = await import('web:request');

    if (req instanceof Request) {
        const headers = {};
        for await (const v of req.headers.entries()) {
            const [key, value] = v;
            headers[key] = value;
        }

        opt = {
            method: req.method,
            headers,
            credentials: req.credentials,
            mode: req.mode,
            cache: req.cache,
            redirect: req.redirect,
            referrer: req.referrer,
            integrity: req.integrity,
            keepalive: req.keepalive
        };

        if (requestHasBody(req) && !req.bodyUsed) {
            const consumed = consumeRequestBodyForFetch(req);
            if (consumed && consumed.bytes && (consumed.bytes.byteLength ?? consumed.bytes.length) > 0) {
                opt.body = consumed.bytes instanceof Uint8Array ? consumed.bytes : new Uint8Array(consumed.bytes);
                if (consumed.contentType) {
                    opt.headers['Content-Type'] = consumed.contentType;
                }
            }
        }

        req = req.url;
    }

    if (opt && opt.headers && opt.headers instanceof Headers) {
        const headers = {};
        for await (const v of opt.headers.entries()) {
            const [key, value] = v;
            headers[key] = value;
        }

        opt.headers = headers;
    }

    if (opt && opt.body) {
        if (opt.body instanceof URLSearchParams) {
            opt.body = Buffer.from(opt.body.toString());
        } else if (opt.body instanceof FormData || (opt.body && opt.body[kFormDataId])) {
            const { contentType, bytes } = encodeFormDataBody(opt.body);
            if (!opt.headers) {
                opt.headers = {};
            }
            if (!opt.headers['Content-Type'] && !opt.headers['content-type']) {
                opt.headers['Content-Type'] = contentType;
            }
            opt.body = bytes;
        }
    }

    const response = await _fetch(req, opt);

    // The go side hands the headers over as a plain record. The spec says a response has a
    // `Headers` object, and everything that reads `response.headers.get('content-type')` — which
    // is most of the web — expects one. A record answers nothing to `get`, so a client that
    // cannot tell a json answer from a stream reads a json answer as a stream.
    if (response.headers && !(response.headers instanceof Headers)) {
        response.headers = new Headers(response.headers);
    }

    const originalFormData = typeof response.formData === 'function' ? response.formData : null;
    if (originalFormData) {
        response.formData = async () => {
            const id = await originalFormData();
            return formDataFromId(id);
        };
    }

    if (response.bodyHandle && typeof ReadableStream === 'function') {
        const { Reader } = await import('std:io');
        const ioReader = Reader.fromHandle(response.bodyHandle, {
            autoClose: true,
            highWaterMark: 8 * 1024
        });
        // highWaterMark 0: do not prefetch into the stream before getReader()/json()/text().
        response.body = new ReadableStream(
            {
                async pull(controller) {
                    response.bodyUsed = true;
                    try {
                        const chunk = await ioReader.read();
                        if (chunk === null) {
                            controller.close();
                            return;
                        }
                        controller.enqueue(chunk);
                    } catch (error) {
                        controller.error(error);
                    }
                },
                async cancel() {
                    response.bodyUsed = true;
                    await ioReader.close();
                }
            },
            { highWaterMark: 0 }
        );

        const attachStream = (target, stream) => {
            target.body = stream;
            target.bodyUsed = false;
            const readAllBytes = async () => {
                if (target.bodyUsed || target.body.locked) {
                    throw new TypeError('Body has already been used for this Response');
                }
                target.bodyUsed = true;
                const reader = target.body.getReader();
                const chunks = [];
                let total = 0;
                for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
                    chunks.push(chunk.value);
                    total += chunk.value.byteLength;
                }
                const bytes = new Uint8Array(total);
                let offset = 0;
                for (const chunk of chunks) {
                    bytes.set(chunk, offset);
                    offset += chunk.byteLength;
                }
                return bytes;
            };
            target.arrayBuffer = async () => readAllBytes();
            target.text = async () => new TextDecoder().decode(await readAllBytes());
            target.json = async () => JSON.parse(new TextDecoder().decode(await readAllBytes()));
            target.blob = async () => {
                const bytes = await readAllBytes();
                const type = target.headers?.get?.('content-type') || '';
                return new Blob([bytes], { type });
            };
            target.formData = async () => {
                const bytes = await readAllBytes();
                const contentType = target.headers?.get?.('content-type') || '';
                const id = formOps.op_formdata_decode(bytes, contentType);
                return formDataFromId(id);
            };
            target.clone = () => {
                if (target.bodyUsed || target.body?.locked) {
                    throw new TypeError('Body has already been used for this Response');
                }
                const [left, right] = target.body.tee();
                attachStream(target, left);
                const cloned = {
                    status: target.status,
                    statusText: target.statusText,
                    ok: target.ok,
                    url: target.url,
                    redirected: target.redirected,
                    type: target.type,
                    headers: new Headers(target.headers)
                };
                attachStream(cloned, right);
                return cloned;
            };
        };

        attachStream(response, response.body);
    } else {
        response.body = null;
        if (originalFormData) {
            response.formData = async () => {
                const id = await originalFormData();
                return formDataFromId(id);
            };
        }
    }

    return response;
};
