# Como `fs` API Coverage

This document describes what the Como `fs` module (`lib/node/js/fs.js` plus
`lib/node/fs.go`) actually implements. Update it whenever the exports change.

## Module Layout

- `fs` exposes the native bindings from `node:fs.go` through `_exports`, plus the
  JavaScript wrappers in `lib/node/js/fs.js`.
- `fs/promises` provides a default export that spreads `fs` and overrides
  `open()` to return a `FileHandle`. Import it as `import fs from 'fs/promises'`.
  The module loader does not expose the star re-exports as named imports, so
  `import { readFile } from 'fs/promises'` fails; named imports from `fs` work.
- `makeSync()` at the end of `fs.js` creates a `${name}Sync` alias for every
  function in `_exports` using `globalThis.op_sync`. Adding an async export
  therefore adds a sync alias automatically.
- `export default _exports` and `globalThis.NamedExports = _exports` make every
  key a named export, so `import { createReadStream } from 'fs'` works.

## Implemented

### Files and descriptors

- `readFile`, `writeFile`, `appendFile`
- `open`, `close`, `read`, `write`, `append`
- `readv`, `writev` (scatter/gather I/O)
- `fstat`, `fchmod`, `fchown`, `futimes`, `ftruncate`, `fsync`, `fdatasync`
- `createFileHandle`, `fileHandleClose` (internal handle-store operations)
- `exists` (async boolean)

### Directories

- `mkdir` (recursive via `os.MkdirAll`)
- `readdir` (`withFileTypes`, recursive options)
- `rmdir`
- `mkdtemp`
- `opendir(path, options)` returns a `Dir` handle backed by an `*os.File`:
  - `dir.read()` resolves a `Dirent` or `null` at end of directory
  - `dir.close()` releases the handle
  - `for await (const entry of dir)` iterates and closes the handle in `finally`
  - `Dirent` exposes `name`, `path`, `parentPath`, `isFile()`,
    `isDirectory()`, `isSymbolicLink()`, `isBlockDevice()`,
    `isCharacterDevice()`, `isFIFO()`, and `isSocket()`
  - `options` is accepted for compatibility but `bufferSize`/`encoding` are ignored

### Metadata and permissions

- `stat`, `lstat` (mode-derived `isFile()`, `isDirectory()`, `isSymbolicLink()`,
  `isBlockDevice()`, `isCharacterDevice()`, `isFIFO()`, `isSocket()`)
- `chmod`, `chown`, `lchmod`, `lchown`, `utimes`, `lutimes`
- `access`
- `realpath`
- `constants` (including `F_OK`, `R_OK`, `W_OK`, `X_OK`, `S_IF*`, and `O_*`)

`lchmod` never follows a symbolic link. For a symlink it uses
`fchmodat(..., AT_SYMLINK_NOFOLLOW)` where the platform supports it; otherwise
it rejects with an `ENOSYS` error. A regular file is changed with `chmod`.

### Links and copying

- `link`, `symlink`, `readlink`, `unlink`, `rename`, `truncate`
- `copyFile` streams the source through `io.Copy`, so it does not load the file
  into memory, and applies the source permission bits to the destination.
- `cp` streams regular files, creates directories, and preserves symbolic links
  as symbolic links (it does not dereference them).
- `rm` (recursive and force options)

### Streams

- `createReadStream(path, options)` returns a `Readable`.
  Supported options: `flags`, `mode`, `start`, `end` (inclusive),
  `highWaterMark`, `encoding`, `autoClose`, and `fd`.
  `encoding` decodes each chunk to a string; a multi-byte character split across
  chunks is not reassembled (the runtime has no `string_decoder` module).
  The descriptor is opened lazily on the first `_read` (readable-stream v3 has no
  `_construct`). `bytesRead` tracks progress; `open`, `ready`, `close`, `data`,
  and `end` events are emitted. `autoClose: false` leaves the descriptor open.
- `createWriteStream(path, options)` returns a `Writable`.
  Supported options: `flags`, `mode`, `start`, `highWaterMark`, `encoding`,
  `autoClose`, and `fd`. `bytesWritten` tracks progress; `open`, `ready`,
  `finish`, and `close` events are emitted.
- `ReadStream` reads fixed-size chunks bounded by `highWaterMark` (64 KiB by
  default); `WriteStream` writes each chunk it is handed. Piping the two keeps
  memory bounded for a file of any size. The `tests/fs-streams.test.ts` 100 MB
  pipe test is the regression test for this.
- When `fd` is supplied to `createReadStream` without `start`, reads use the
  descriptor's current offset. When `start` is supplied, positioned reads are used.

### FileHandle

`fs/promises.open()` returns a `FileHandle` with:

- `fd`, `read`, `write`, `readFile`, `writeFile`, `stat`,
  `chmod`, `chown`, `truncate`, `utimes`, `sync`, `datasync`, `close`
- `readFile(options)` reads from the current position to EOF and returns a
  `Buffer`, or a string when an encoding is given.
- `writeFile(data, options)` writes strings, Buffers, or typed arrays from the
  current position and loops until every byte is written.
- `stat()` uses the same mode-derived predicates as `fs.stat()`.

## Not Implemented

- `openAsBlob`
- `watchFile`, `unwatchFile`, `statfs`
- `Dir.readSync`, `Dir[Symbol.iterator]` (only async iteration is provided)
- `copyFile` flags (`COPYFILE_EXCL`, `COPYFILE_FICLONE`, ...) and file timestamps
- `cp` options other than `recursive` (`force`, `dereference`, `filter`,
  `preserveTimestamps`, `verbatimSymlinks`); symlinks are always preserved
- `opendir` `bufferSize` / `encoding` options
- `FileHandle.createReadStream` / `FileHandle.createWriteStream`
- Cross-chunk decoding for `createReadStream({ encoding })`; each chunk is decoded
  independently, so split multi-byte characters can be mangled
- Named imports from `fs/promises` (`import { readFile } from 'fs/promises'`);
  use the default import or import from `fs`
- Callback-style overloads for every function; a subset (for example
  `readFile`, `writeFile`, `readdir`, `opendir`, `open`) accepts a final callback
- Full Node.js error objects with `code`, `errno`, `syscall`, and `path` fields;
  errors are plain `Error` instances whose message contains the Go error

## Tests

- `tests/fs.test.ts` - general fs operations
- `tests/fs-fd.test.ts` - descriptor operations
- `tests/fs-mkdir.test.ts`, `tests/fs-rmdir.test.ts`, `tests/fs-mkdtemp.test.ts`
- `tests/fs-stat-type.test.ts` - mode-derived stat predicates
- `tests/fs-streams.test.ts` - stream contents, ranges, errors, 100 MB bounded pipe
- `tests/fs-dir.test.ts` - `opendir` / `Dir.read()` / async iteration
- `tests/fs-filehandle.test.ts` - `FileHandle.readFile` / `writeFile` / `stat`
- `tests/fs-copy.test.ts` - streaming `copyFile` and recursive `cp` with symlinks
- `tests/fs-lchmod.test.ts` - `lchmod` never follows a symlink
- `tests/fs-watch.test.ts` - `watch`
