import { FormData, encodeFormDataBody, formDataFromId, kFormDataId } from 'web:formdata';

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

    if (typeof response.formData === 'function') {
        const originalFormData = response.formData;
        response.formData = async () => {
            const id = await originalFormData();
            return formDataFromId(id);
        };
    }

    return response;
};
