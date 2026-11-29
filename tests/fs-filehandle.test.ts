import { describe, assert } from 'como:test';
import fs from 'fs/promises';

const handleFs = fs;

describe('FileHandle', async ({ test }) => {
    test('writeFile and stat work on an open handle', async () => {
        const file = `/tmp/como-filehandle-${Date.now()}.txt`;
        try {
            const handle = await handleFs.open(file, 'w+');
            try {
                await handle.writeFile('hello handle');
                const stats = await handle.stat();
                assert.equal(stats.size, 12, 'stat must report the written size');
                assert.ok(stats.isFile(), 'a regular file must report isFile()');
                assert.ok(!stats.isDirectory(), 'a regular file must not report isDirectory()');
                assert.ok(!stats.isSymbolicLink(), 'a regular file must not report isSymbolicLink()');
            } finally {
                await handle.close();
            }
        } finally {
            await fs.unlink(file);
        }
    });

    test('writeFile accepts typed arrays', async () => {
        const file = `/tmp/como-filehandle-typed-${Date.now()}.txt`;
        try {
            const handle = await handleFs.open(file, 'w+');
            try {
                await handle.writeFile(new Uint8Array([0x68, 0x69]));
            } finally {
                await handle.close();
            }

            assert.equal(await fs.readFile(file, 'utf8'), 'hi', 'typed array content must be written');
        } finally {
            await fs.unlink(file).catch(() => undefined);
        }
    });

    test('readFile returns the whole file from the current position', async () => {
        const file = `/tmp/como-filehandle-read-${Date.now()}.txt`;
        try {
            await fs.writeFile(file, 'read me as text');
            const handle = await handleFs.open(file, 'r');
            try {
                const asString = await handle.readFile('utf8');
                assert.equal(asString, 'read me as text', 'readFile(encoding) must return a string');

                await handle.close();
                const again = await handleFs.open(file, 'r');
                try {
                    const asBuffer = await again.readFile();
                    assert.ok(Buffer.isBuffer(asBuffer), 'readFile() without encoding must return a Buffer');
                    assert.equal(
                        (asBuffer as Buffer).toString(),
                        'read me as text',
                        'readFile must return the content'
                    );
                } finally {
                    await again.close();
                }
            } finally {
                await handle.close().catch(() => undefined);
            }
        } finally {
            await fs.unlink(file);
        }
    });

    test('readFile handles an empty file', async () => {
        const file = `/tmp/como-filehandle-empty-${Date.now()}.txt`;
        try {
            await fs.writeFile(file, '');
            const handle = await handleFs.open(file, 'r');
            try {
                const data = await handle.readFile();
                assert.ok(Buffer.isBuffer(data), 'empty readFile must return a Buffer');
                assert.equal((data as Buffer).length, 0, 'empty readFile must return no bytes');
            } finally {
                await handle.close();
            }
        } finally {
            await fs.unlink(file);
        }
    });

    test('read and write still accept explicit offsets', async () => {
        const file = `/tmp/como-filehandle-offset-${Date.now()}.txt`;
        try {
            const handle = await handleFs.open(file, 'w+');
            try {
                const { bytesWritten } = await handle.write(Buffer.from('abcdef'), 0, 6);
                assert.equal(bytesWritten, 6, 'write must report the written bytes');

                const target = Buffer.alloc(3);
                const { bytesRead } = await handle.read(target, 0, 3, 2);
                assert.equal(bytesRead, 3, 'read must report the read bytes');
                assert.equal(target.toString(), 'cde', 'read must honor the position');
            } finally {
                await handle.close();
            }
        } finally {
            await fs.unlink(file);
        }
    });
});
