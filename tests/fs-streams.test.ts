import { describe, assert } from 'como:test';
import fs from 'fs/promises';
import streamFs from 'node:fs';
import { Writable } from 'stream';

const chunkBytes = (chunk: unknown): Uint8Array => chunk as Uint8Array;

const waitFor = (stream: streamFs.WriteStream, event: string) =>
    new Promise<unknown>((resolve, reject) => {
        stream.on(event, (...args: unknown[]) => resolve(args[0]));
        stream.on('error', reject);
    });

const waitForError = (stream: streamFs.ReadStream) =>
    new Promise<unknown>((resolve) => {
        stream.on('error', resolve);
        stream.on('data', () => undefined);
    });

const readAll = (stream: streamFs.ReadStream) =>
    new Promise<{ total: number; maxChunk: number; chunks: Uint8Array[] }>((resolve, reject) => {
        const chunks: Uint8Array[] = [];
        let total = 0;
        let maxChunk = 0;

        stream.on('data', (...args: unknown[]) => {
            const chunk = chunkBytes(args[0]);
            chunks.push(chunk);
            total += chunk.length;
            if (chunk.length > maxChunk) maxChunk = chunk.length;
        });
        stream.on('error', reject);
        stream.on('end', () => resolve({ total, maxChunk, chunks }));
    });

describe('fs.createReadStream', async ({ test }) => {
    test('reads a file in bounded chunks', async () => {
        const file = `/tmp/como-read-stream-${Date.now()}.bin`;
        const data = Buffer.alloc(256 * 1024, 0x61);
        await fs.writeFile(file, data);

        const stream = streamFs.createReadStream(file, { highWaterMark: 64 * 1024 });
        const { total, maxChunk, chunks } = await readAll(stream);

        assert.equal(total, data.length, 'stream must read every byte');
        assert.ok(maxChunk <= 64 * 1024, `chunks must stay under highWaterMark, got ${maxChunk}`);
        assert.equal(Buffer.concat(chunks).toString(), data.toString(), 'stream content must match');
        assert.equal(stream.bytesRead, data.length, 'bytesRead must report the bytes read');

        await fs.unlink(file);
    });

    test('honors start and end offsets', async () => {
        const file = `/tmp/como-read-range-${Date.now()}.txt`;
        await fs.writeFile(file, '0123456789');

        const stream = streamFs.createReadStream(file, { start: 2, end: 5 });
        const { chunks } = await readAll(stream);

        assert.equal(Buffer.concat(chunks).toString(), '2345', 'end offset must be inclusive');

        await fs.unlink(file);
    });

    test('decodes chunks when an encoding is set', async () => {
        const file = `/tmp/como-read-encoding-${Date.now()}.txt`;
        await fs.writeFile(file, 'héllo');

        const stream = streamFs.createReadStream(file, { encoding: 'utf8' });
        let text = '';
        stream.on('data', (...args: unknown[]) => {
            text += String(args[0]);
        });
        await new Promise<void>((resolve, reject) => {
            stream.on('end', () => resolve());
            stream.on('error', reject);
        });

        assert.equal(text, 'héllo', 'encoding must produce strings');

        await fs.unlink(file);
    });

    test('emits an error for a missing file', async () => {
        const stream = streamFs.createReadStream(`/tmp/como-missing-${Date.now()}.txt`);
        const error = await waitForError(stream);
        assert.ok(error instanceof Error, 'missing file must emit an error');
    });
});

describe('fs.createWriteStream', async ({ test }) => {
    test('writes every chunk and reports bytesWritten', async () => {
        const file = `/tmp/como-write-stream-${Date.now()}.txt`;
        const parts = ['alpha-', 'beta-', 'gamma'];
        const stream = streamFs.createWriteStream(file);

        for (const part of parts) {
            await new Promise<void>((resolve, reject) => {
                stream.write(part, (err) => (err ? reject(err) : resolve()));
            });
        }
        stream.end();
        await waitFor(stream, 'finish');

        assert.equal(stream.bytesWritten, parts.join('').length, 'bytesWritten must match');
        assert.equal(await fs.readFile(file, 'utf8'), parts.join(''), 'written content must match');

        await fs.unlink(file);
    });

    test('emits an error when the directory does not exist', async () => {
        const stream = streamFs.createWriteStream('/tmp/como-missing-dir/file.txt');
        stream.end();
        let error: unknown;
        try {
            await waitFor(stream, 'finish');
        } catch (e) {
            error = e;
        }
        assert.ok(error instanceof Error, 'invalid path must emit an error');
    });
});

describe('fs streams bounded memory', async ({ test }) => {
    test(
        'pipes a 100 MB file through streams without loading it at once',
        async () => {
            const file = `/tmp/como-stream-large-${Date.now()}.bin`;
            const size = 100 * 1024 * 1024;
            const block = Buffer.alloc(512 * 1024, 0x5a);

            const handle = await fs.open(file, 'w');
            try {
                for (let written = 0; written < size; written += block.length) {
                    await handle.write(block, 0, block.length);
                }
            } finally {
                await handle.close();
            }

            const stream = streamFs.createReadStream(file, { highWaterMark: 64 * 1024 });
            let total = 0;
            let maxChunk = 0;
            const counter = new Writable({
                write(chunk, _encoding, callback) {
                    const bytes = chunkBytes(chunk);
                    total += bytes.length;
                    if (bytes.length > maxChunk) {
                        maxChunk = bytes.length;
                    }
                    callback();
                }
            });

            await new Promise<void>((resolve, reject) => {
                counter.on('finish', resolve);
                counter.on('error', reject);
                stream.on('error', reject);
                stream.pipe(counter);
            });

            assert.equal(total, size, 'every byte of the large file must be piped');
            assert.ok(maxChunk <= 64 * 1024, `large file chunks must stay bounded, got ${maxChunk}`);

            await fs.unlink(file);
        },
        { timeout: 180000 }
    );
});
