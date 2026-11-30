import como from 'como';
// Web Blob & File globals
// Buffer
// global: process
import 'process';

// global: console
import 'console';

// global: timers
import 'std:timers';

// fetch
import 'web:fetch';

globalThis.global = globalThis;

let promise;
globalThis.queueMicrotask = cb =>
    (promise || (promise = Promise.resolve())).then(cb).catch(err =>
        setTimeout(() => {
            throw err;
        }, 0)
    );

globalThis.Como = globalThis.Como ?? {};
Object.assign(globalThis.Como, como);

// Como.worker, Como.createWorker, Como.asyncWorker
await import('como:workers');

const { Blob, File } = await import('web:blob');
globalThis.Blob = Blob;
globalThis.File = File;

const { FormData } = await import('web:formdata');
globalThis.FormData = FormData;

const b = await import('buffer');
globalThis.Buffer = b.Buffer;

const { TextEncoder, TextDecoder } = await import('web:textencoder');
globalThis.TextEncoder = TextEncoder;
globalThis.TextDecoder = TextDecoder;

const { createModule } = await import('module');
const module = createModule(import.meta.filename, globalThis.module);
globalThis.module = module;
globalThis.exports = module.exports;
globalThis.require = module.require;

const { Headers } = await import('web:headers');
globalThis.Headers = Headers;

// Request implementation
const { Request } = await import('web:request');
globalThis.Request = Request;

// Response implementation
const { Response } = await import('web:response');
globalThis.Response = Response;

const { AbortController, AbortSignal } = await import('web:abort');
globalThis.AbortController = AbortController;
globalThis.AbortSignal = AbortSignal;

// web streams polyfills
await import('web:stream');

// web crypto
await import('web:crypto');

// Web URL
const { URL, URLSearchParams } = await import('web:url');
globalThis.URL = URL;
globalThis.URLSearchParams = URLSearchParams;

export const handleError = async e => {
    const colors = await import('como:colors').then(e => e.default);
    console.log(colors.red().bold(e.name ?? 'Error') + (e.code ? ' [' + e.code + ']' : '') + ': ' + (e.message ?? e));
    if (e.stack) {
        console.log(colors.magenta(e.stack));
    }

    if (typeof e === 'object') {
        const { __error_formatted, __handeled, message, ...rest } = e;
        const json = JSON.parse(JSON.stringify(rest, null, 4));
        if (Object.keys(json).length) {
            console.log(JSON.parse(JSON.stringify(rest, null, 4)));
        }
    }
};
