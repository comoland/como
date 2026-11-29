/* global globalThis */
import * as binding from 'node:fs.go';
import { EventEmitter } from 'events';
import { Readable, Writable } from 'stream';

const _exports = Object.assign({}, binding);

// File system constants - get from native layer
const _constants = (_exports.constants = binding.constants() || {});

const fileMode = (mode) => Number(mode) >>> 0;
const MODE_DIR = 0x80000000;
const MODE_SYMLINK = 0x08000000;
const MODE_TYPE = MODE_DIR | MODE_SYMLINK | 0x04000000 | 0x02000000 | 0x01000000 | 0x00200000 | 0x00080000;

const statResult = (st) => ({
    ...st,
    isFile: () => (fileMode(st.mode) & MODE_TYPE) === 0,
    isDirectory: () => (fileMode(st.mode) & MODE_DIR) !== 0,
    isSymbolicLink: () => (fileMode(st.mode) & MODE_SYMLINK) !== 0,
    isBlockDevice: () => (fileMode(st.mode) & 0x04000000) !== 0,
    isCharacterDevice: () => (fileMode(st.mode) & 0x00200000) !== 0,
    isFIFO: () => (fileMode(st.mode) & 0x02000000) !== 0,
    isSocket: () => (fileMode(st.mode) & 0x01000000) !== 0
});

const direntResult = (entry) => ({
    name: entry.name,
    path: entry.path,
    parentPath: entry.parentPath,
    isFile: () => (fileMode(entry.mode) & MODE_TYPE) === 0,
    isDirectory: () => (fileMode(entry.mode) & MODE_DIR) !== 0,
    isSymbolicLink: () => (fileMode(entry.mode) & MODE_SYMLINK) !== 0,
    isBlockDevice: () => (fileMode(entry.mode) & 0x04000000) !== 0,
    isCharacterDevice: () => (fileMode(entry.mode) & 0x00200000) !== 0,
    isFIFO: () => (fileMode(entry.mode) & 0x02000000) !== 0,
    isSocket: () => (fileMode(entry.mode) & 0x01000000) !== 0
});

_exports.stat = async (path) => statResult(await binding.stat(path));
_exports.lstat = async (path) => statResult(await binding.lstat(path));

_exports.watch = (path, options, listener) => {
    if (typeof options === 'function') {
        listener = options;
        options = undefined;
    }

    const ev = new EventEmitter();
    const cb = (...args) => {
        ev.emit('change', ...args);
        if (typeof listener === 'function') {
            listener(...args);
        }
    };

    const watcher = binding.watch(path, cb);
    ev.close = () => watcher.close();
    return ev;
};

_exports.readdir = async (path, options, cb) => {
    let callback = cb;
    let opts = {};

    // Handle different argument patterns
    if (typeof options === 'function') {
        callback = options;
    } else if (typeof options === 'object') {
        opts = options;
    } else if (typeof options === 'string') {
        opts.encoding = options;
    }

    // Default options
    const defaultOpts = {
        encoding: 'utf8',
        withFileTypes: false,
        recursive: false
    };

    // Merge options with defaults
    opts = { ...defaultOpts, ...opts };

    const promise = binding.readdir(path, opts).then((entries) => {
        // If withFileTypes is true, return the entries as is
        if (opts.withFileTypes) {
            return entries;
        }

        // If recursive is true, return the entries as is
        if (opts.recursive) {
            return entries;
        }

        // Otherwise, just return the names
        return entries;
    });

    if (callback) {
        try {
            callback(null, await promise);
        } catch (err) {
            callback(err.message);
        }
        return;
    }

    return promise;
};

_exports.readFile = async (path, options, cb) => {
    let callback = cb;
    let enc = null;

    if (typeof options === 'function') {
        callback = options;
    } else if (typeof options === 'object') {
        enc = options.encoding;
    } else {
        enc = options;
    }

    const promise = binding.readFile(path).then((data) => {
        const buffer = Buffer.from(data);
        if (enc) {
            return buffer.toString(enc);
        }

        return buffer;
    });

    if (callback) {
        try {
            callback(null, await promise);
        } catch (err) {
            callback(err.message, null);
        }

        return;
    }

    return promise;
};

_exports.writeFile = async (file, data, options, cb) => {
    let callback = cb;
    let opts = {};

    // Handle different argument patterns
    if (typeof options === 'function') {
        callback = options;
    } else if (typeof options === 'object') {
        opts = options;
    } else if (typeof options === 'string') {
        opts.encoding = options;
    }

    // Default options
    const defaultOpts = {
        encoding: 'utf8',
        mode: 0o666,
        flag: 'w',
        flush: false
    };

    // Merge options with defaults
    opts = { ...defaultOpts, ...opts };

    // Convert data to buffer if it's a string
    if (typeof data === 'string') {
        data = Buffer.from(data, opts.encoding);
    }

    const promise = binding.writeFile(file, data, opts).then(() => {
        return undefined; // writeFile returns void
    });

    if (callback) {
        try {
            await promise;
            callback(null);
        } catch (err) {
            callback(err.message);
        }
        return;
    }

    return promise;
};

// Add wrappers for new operations
_exports.fstat = async (fd, options, cb) => {
    let callback = cb;

    if (typeof options === 'function') {
        callback = options;
    }

    const promise = binding.fstat(fd);

    if (callback) {
        try {
            callback(null, statResult(await promise));
        } catch (err) {
            callback(err);
        }
        return;
    }

    return statResult(await promise);
};

_exports.fchmod = async (fd, mode, cb) => {
    const promise = binding.fchmod(fd, mode);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.fchown = async (fd, uid, gid, cb) => {
    const promise = binding.fchown(fd, uid, gid);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.futimes = async (fd, atime, mtime, cb) => {
    const promise = binding.futimes(fd, atime, mtime);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.ftruncate = async (fd, len, cb) => {
    const promise = binding.ftruncate(fd, len);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.fsync = async (fd, cb) => {
    const promise = binding.fsync(fd);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.fdatasync = async (fd, cb) => {
    const promise = binding.fdatasync(fd);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.readv = async (fd, buffers, cb) => {
    const promise = binding.readv(fd, buffers);
    if (typeof cb === 'function') {
        try {
            cb(null, await promise);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.writev = async (fd, buffers, cb) => {
    const promise = binding.writev(fd, buffers);
    if (typeof cb === 'function') {
        try {
            cb(null, await promise);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.link = async (existingPath, newPath, cb) => {
    const promise = binding.link(existingPath, newPath);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.lchown = async (path, uid, gid, cb) => {
    const promise = binding.lchown(path, uid, gid);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.lutimes = async (path, atime, mtime, cb) => {
    const promise = binding.lutimes(path, atime, mtime);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.lchmod = async (path, mode, cb) => {
    const promise = binding.lchmod(path, mode);
    if (typeof cb === 'function') {
        try {
            await promise;
            cb(null);
        } catch (err) {
            cb(err);
        }
        return;
    }
    return promise;
};

_exports.cp = async (src, dest, options, cb) => {
    let callback = cb;
    let opts = {};

    if (typeof options === 'function') {
        callback = options;
    } else if (typeof options === 'object') {
        opts = options;
    }

    const promise = binding.cp(src, dest, opts);

    if (callback) {
        try {
            await promise;
            callback(null);
        } catch (err) {
            callback(err);
        }
        return;
    }

    return promise;
};

_exports.rm = async (path, options, cb) => {
    let callback = cb;
    let opts = {};

    if (typeof options === 'function') {
        callback = options;
    } else if (typeof options === 'object') {
        opts = options;
    }

    const promise = binding.rm(path, opts);

    if (callback) {
        try {
            await promise;
            callback(null);
        } catch (err) {
            callback(err);
        }
        return;
    }

    return promise;
};

_exports.opendir = async (path, options, cb) => {
    let callback = cb;
    let opts = {};

    if (typeof options === 'function') {
        callback = options;
    } else if (typeof options === 'object' && options !== null) {
        opts = options;
    }

    const promise = binding.opendir(path, opts).then((id) => new Dir(id, path));

    if (callback) {
        try {
            callback(null, await promise);
        } catch (err) {
            callback(err);
        }
        return;
    }

    return promise;
};

// Helper function to convert string flags to numeric flags
// Uses constants from native layer
function stringToFlags(flagStr) {
    if (typeof flagStr !== 'string') {
        return flagStr; // Assume it's already a number
    }

    // Get constants from native layer
    const c = _constants;
    if (!c) {
        // Fallback to O_RDONLY if constants not available
        return 0;
    }

    // Map Node.js flag strings to flag combinations using constants
    switch (flagStr) {
        case 'r':
            return c.O_RDONLY || 0;
        case 'rs':
            return (c.O_RDONLY || 0) | (c.O_SYNC || 0);
        case 'r+':
            return c.O_RDWR || 0;
        case 'rs+':
            return (c.O_RDWR || 0) | (c.O_SYNC || 0);
        case 'w':
            return (c.O_WRONLY || 0) | (c.O_CREAT || 0) | (c.O_TRUNC || 0);
        case 'wx':
            return (c.O_WRONLY || 0) | (c.O_CREAT || 0) | (c.O_TRUNC || 0) | (c.O_EXCL || 0);
        case 'w+':
            return (c.O_RDWR || 0) | (c.O_CREAT || 0) | (c.O_TRUNC || 0);
        case 'wx+':
            return (c.O_RDWR || 0) | (c.O_CREAT || 0) | (c.O_TRUNC || 0) | (c.O_EXCL || 0);
        case 'a':
            return (c.O_WRONLY || 0) | (c.O_CREAT || 0) | (c.O_APPEND || 0);
        case 'ax':
            return (c.O_WRONLY || 0) | (c.O_CREAT || 0) | (c.O_APPEND || 0) | (c.O_EXCL || 0);
        case 'a+':
            return (c.O_RDWR || 0) | (c.O_CREAT || 0) | (c.O_APPEND || 0);
        case 'ax+':
            return (c.O_RDWR || 0) | (c.O_CREAT || 0) | (c.O_APPEND || 0) | (c.O_EXCL || 0);
        case 'as':
            return (c.O_WRONLY || 0) | (c.O_CREAT || 0) | (c.O_APPEND || 0) | (c.O_SYNC || 0);
        case 'as+':
            return (c.O_RDWR || 0) | (c.O_CREAT || 0) | (c.O_APPEND || 0) | (c.O_SYNC || 0);
        default:
            // Default to read-only
            return c.O_RDONLY || 0;
    }
}

// Wrap open function with defaults
_exports.open = async (...args) => {
    const [path, flags, mode, cb] = args;

    // Handle different argument patterns
    let callback = cb;
    let actualFlags = flags;
    let actualMode = mode;

    // If only 2 arguments and second is a function, it's the callback
    if (args.length === 2 && typeof flags === 'function') {
        callback = flags;
        actualFlags = 'r'; // default: read-only
        actualMode = 0o666; // default mode
    }

    // If 3 arguments and third is a function, it's the callback
    else if (args.length === 3 && typeof mode === 'function') {
        callback = mode;
        actualMode = 0o666; // default mode
        // flags already set
    }

    // If flags not provided, default to 'r'
    else if (actualFlags === undefined || actualFlags === null) {
        actualFlags = 'r';
    }

    // Convert string flags to numeric if needed
    if (typeof actualFlags === 'string') {
        actualFlags = stringToFlags(actualFlags);
    }

    // Default mode if not provided
    if (actualMode === undefined || actualMode === null) {
        actualMode = 0o666;
    }

    const promise = binding.open(path, actualFlags, actualMode);

    if (callback) {
        try {
            callback(null, await promise);
        } catch (err) {
            callback(err);
        }
        return;
    }

    return promise;
};

// FileHandle class
const fileHandleId = Symbol('filehandle.id');

export class FileHandle {
    constructor(fd) {
        if (typeof fd !== 'number') {
            throw new TypeError('FileHandle: fd must be a number');
        }

        this.fd = fd;
        this[fileHandleId] = binding.createFileHandle(fd);
        Object.defineProperty(this, 'fd', { configurable: false, writable: false });
    }

    get _id() {
        return this[fileHandleId];
    }

    async read(buffer, offset, length, position) {
        if (!Buffer.isBuffer(buffer) && buffer && typeof buffer === 'object') {
            offset = buffer.offset;
            length = buffer.length;
            position = buffer.position;
            buffer = buffer.buffer;
        }

        if (buffer && !Buffer.isBuffer(buffer)) {
            throw new TypeError('FileHandle.read: buffer must be a Buffer');
        }

        // Use unified read operation with string handle ID
        const result = await binding.read(this._id, buffer, offset, length, position);
        return result;
    }

    async write(buffer, offset, length, position) {
        if (!Buffer.isBuffer(buffer)) {
            throw new TypeError('FileHandle.write: buffer must be a Buffer');
        }
        // Use unified write operation with string handle ID
        const result = await binding.write(this._id, buffer, offset, length, position);
        return result;
    }

    async stat() {
        // Use unified fstat operation with string handle ID
        return statResult(await binding.fstat(this._id));
    }

    async readFile(options) {
        let encoding = null;
        if (typeof options === 'string') {
            encoding = options;
        } else if (options && typeof options === 'object' && options.encoding) {
            encoding = options.encoding;
        }

        const st = await binding.fstat(this._id);
        const size = Number(st.size) || 0;
        if (size <= 0) {
            return encoding ? '' : Buffer.alloc(0);
        }

        const buffer = Buffer.allocUnsafe(size);
        let total = 0;
        while (total < size) {
            const { bytesRead } = await binding.read(this._id, buffer, total, size - total, -1);
            if (bytesRead === 0) {
                break;
            }
            total += bytesRead;
        }

        const data = total === buffer.length ? buffer : buffer.subarray(0, total);
        return encoding ? data.toString(encoding) : data;
    }

    async writeFile(data, options) {
        let encoding = 'utf8';
        if (typeof options === 'string') {
            encoding = options;
        } else if (options && typeof options === 'object' && options.encoding) {
            encoding = options.encoding;
        }

        let chunk;
        if (typeof data === 'string') {
            chunk = Buffer.from(data, encoding);
        } else if (Buffer.isBuffer(data)) {
            chunk = data;
        } else if (ArrayBuffer.isView(data)) {
            chunk = Buffer.from(data);
        } else {
            throw new TypeError('FileHandle.writeFile: data must be a string, Buffer, or typed array');
        }
        if (chunk.length === 0) {
            return;
        }

        let offset = 0;
        while (offset < chunk.length) {
            const { bytesWritten } = await binding.write(this._id, chunk, offset, chunk.length - offset, -1);
            if (bytesWritten === 0) {
                throw new Error('FileHandle.writeFile: write made no progress');
            }
            offset += bytesWritten;
        }
    }

    async chmod(mode) {
        if (typeof mode !== 'number') {
            throw new TypeError('FileHandle.chmod: mode must be a number');
        }
        // Use unified fchmod operation with string handle ID
        await binding.fchmod(this._id, mode);
    }

    async chown(uid, gid) {
        if (typeof uid !== 'number' || typeof gid !== 'number') {
            throw new TypeError('FileHandle.chown: uid and gid must be numbers');
        }
        // Use unified fchown operation with string handle ID
        await binding.fchown(this._id, uid, gid);
    }

    async truncate(len = 0) {
        if (typeof len !== 'number') {
            throw new TypeError('FileHandle.truncate: len must be a number');
        }
        // Use unified ftruncate operation with string handle ID
        await binding.ftruncate(this._id, len);
    }

    async utimes(atime, mtime) {
        if (typeof atime !== 'number' || typeof mtime !== 'number') {
            throw new TypeError('FileHandle.utimes: atime and mtime must be numbers');
        }
        // Use unified futimes operation with string handle ID
        await binding.futimes(this._id, atime, mtime);
    }

    async sync() {
        // Use unified fsync operation with string handle ID
        await binding.fsync(this._id);
    }

    async datasync() {
        // Use unified fdatasync operation with string handle ID
        await binding.fdatasync(this._id);
    }

    async close() {
        await binding.fileHandleClose(this._id);
    }
}

// Directory handle returned by fs.opendir
class Dir {
    constructor(id, path) {
        this._id = id;
        this.path = path;
        this._closed = false;
    }

    async read() {
        if (this._closed) {
            throw new Error('Directory handle is closed');
        }

        const entry = await binding.dirRead(this._id);
        if (entry === null || entry === undefined) {
            return null;
        }

        entry.path = this.path;
        entry.parentPath = this.path;
        return direntResult(entry);
    }

    async close() {
        if (this._closed) {
            return;
        }
        this._closed = true;
        await binding.fileHandleClose(this._id);
    }

    async *[Symbol.asyncIterator]() {
        try {
            let entry = await this.read();
            while (entry) {
                yield entry;
                entry = await this.read();
            }
        } finally {
            await this.close();
        }
    }
}

const DEFAULT_STREAM_HIGH_WATER_MARK = 64 * 1024;

class ReadStream extends Readable {
    constructor(path, options = {}) {
        options = options || {};
        const streamOptions = { ...options };
        delete streamOptions.encoding;
        super(streamOptions);

        this.encoding = options.encoding || null;
        if (this.encoding) {
            // Avoid stream.js's string_decoder require; chunks are decoded below.
            this._readableState.encoding = this.encoding;
        }

        this.path = path;
        this.fd = options.fd === undefined ? null : options.fd;
        this.flags = options.flags || 'r';
        this.mode = options.mode === undefined ? 0o666 : options.mode;
        this.start = options.start === undefined ? 0 : options.start;
        this.end = options.end;
        this.pos = this.start;
        this.bytesRead = 0;
        this.autoClose = options.autoClose !== false;
        this._fdOption = options.fd;
        this._positioned = options.fd === undefined || options.start !== undefined;
        this._ending = false;
        this._pumping = false;
        this._closed = false;
        this._chunkSize = this.readableHighWaterMark || DEFAULT_STREAM_HIGH_WATER_MARK;
    }

    async _ensureOpen() {
        if (this.fd !== null) {
            return;
        }

        if (this._fdOption !== undefined) {
            this.fd = this._fdOption;
        } else {
            this.fd = await binding.open(this.path, stringToFlags(this.flags), this.mode);
        }
        this.emit('open', this.fd);
        this.emit('ready');
    }

    async _closeFd() {
        if (!this.autoClose || this.fd === null) {
            return;
        }

        const fd = this.fd;
        this.fd = null;
        await binding.close(fd);
        this._closed = true;
    }

    async _endStream() {
        if (this._ending) {
            return;
        }
        this._ending = true;

        try {
            await this._closeFd();
        } catch (err) {
            this.destroy(err);
            return;
        }

        this.push(null);
        if (this._closed) {
            this.emit('close');
        }
    }

    async _pump() {
        if (this._pumping || this._ending || this.destroyed) {
            return;
        }

        this._pumping = true;
        try {
            await this._ensureOpen();

            while (!this._ending && !this.destroyed) {
                if (this.end !== undefined && this.pos > this.end) {
                    await this._endStream();
                    return;
                }

                let size = this._chunkSize;
                if (this.end !== undefined) {
                    size = Math.min(size, this.end - this.pos + 1);
                }
                if (size <= 0) {
                    await this._endStream();
                    return;
                }

                const buffer = Buffer.allocUnsafe(size);
                const position = this._positioned ? this.pos : -1;
                const { bytesRead } = await binding.read(this.fd, buffer, 0, size, position);
                if (bytesRead === 0) {
                    await this._endStream();
                    return;
                }

                if (this._positioned) {
                    this.pos += bytesRead;
                }
                this.bytesRead += bytesRead;

                let chunk = bytesRead === size ? buffer : buffer.subarray(0, bytesRead);
                if (this.encoding) {
                    chunk = chunk.toString(this.encoding);
                }
                const wantsMore = this.push(chunk, this.encoding || undefined);
                if (bytesRead < size) {
                    await this._endStream();
                    return;
                }
                if (!wantsMore) {
                    return;
                }
            }
        } catch (err) {
            this.destroy(err);
        } finally {
            this._pumping = false;
        }
    }

    _read() {
        this._pump();
    }

    _destroy(err, cb) {
        this._closeFd().then(
            () => cb(err),
            (closeErr) => cb(err || closeErr)
        );
    }
}

class WriteStream extends Writable {
    constructor(path, options = {}) {
        options = options || {};
        super({ ...options, decodeStrings: false, defaultEncoding: options.encoding || 'utf8' });

        this.path = path;
        this.fd = options.fd === undefined ? null : options.fd;
        this.flags = options.flags || 'w';
        this.mode = options.mode === undefined ? 0o666 : options.mode;
        this.start = options.start;
        this.pos = options.start === undefined ? -1 : options.start;
        this.bytesWritten = 0;
        this.autoClose = options.autoClose !== false;
        this._fdOption = options.fd;
        this._closed = false;
    }

    async _ensureOpen() {
        if (this.fd !== null) {
            return;
        }

        if (this._fdOption !== undefined) {
            this.fd = this._fdOption;
        } else {
            this.fd = await binding.open(this.path, stringToFlags(this.flags), this.mode);
        }
        this.emit('open', this.fd);
        this.emit('ready');
    }

    async _closeFd() {
        if (!this.autoClose || this.fd === null) {
            return;
        }

        const fd = this.fd;
        this.fd = null;
        await binding.close(fd);
        this._closed = true;
    }

    _write(chunk, encoding, cb) {
        const buffer = typeof chunk === 'string' ? Buffer.from(chunk, encoding) : chunk;

        (async () => {
            await this._ensureOpen();

            let offset = 0;
            while (offset < buffer.length) {
                const { bytesWritten } = await binding.write(this.fd, buffer, offset, buffer.length - offset, this.pos);
                if (bytesWritten === 0) {
                    throw new Error('fs.createWriteStream: write made no progress');
                }

                offset += bytesWritten;
                this.bytesWritten += bytesWritten;
                if (this.pos >= 0) {
                    this.pos += bytesWritten;
                }
            }
        })().then(() => cb(), cb);
    }

    _final(cb) {
        this._ensureOpen()
            .then(() => this._closeFd())
            .then(() => {
                cb();
                if (this._closed) {
                    this.emit('close');
                }
            }, cb);
    }

    _destroy(err, cb) {
        this._closeFd().then(
            () => cb(err),
            (closeErr) => cb(err || closeErr)
        );
    }
}

_exports.createReadStream = (path, options) => new ReadStream(path, options);
_exports.createWriteStream = (path, options) => new WriteStream(path, options);

// synchronous versions
const makeSync = () => {
    Object.entries(_exports).forEach(([key, value]) => {
        if (typeof value === 'function') {
            key = `${key}Sync`;
            _exports[key] = (...args) => {
                const prom = new Promise((resolve, reject) => {
                    try {
                        resolve(value(...args));
                    } catch (err) {
                        reject(err);
                    }
                });

                return globalThis.op_sync(prom);
            };
        }
    });
};

makeSync();

export default _exports;
globalThis.NamedExports = _exports;
