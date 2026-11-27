globalThis.global = globalThis;

const { createModule } = await import("module");
const module = createModule(import.meta.filename, globalThis.module);
globalThis.module = module;
globalThis.exports = module.exports;
globalThis.require = module.require;

// global: process
import 'process';

// global: console
import "console";

// global: timers
import "timers"

// Buffer
const b = await import("buffer");
globalThis.Buffer = b.Buffer;

// web streams polyfills
await import("web/stream");

// Web Blob & File globals
const { Blob, File } = await import("blob");
globalThis.Blob = Blob;
globalThis.File = File;

// Web URL
const { URL, URLSearchParams } = await import("url");
globalThis.URL = URL;
globalThis.URLSearchParams = URLSearchParams;

// TextEncoder & TextDecoder
const { TextEncoder, TextDecoder } = await import("textencoder");
globalThis.TextEncoder = TextEncoder;
globalThis.TextDecoder = TextDecoder;
