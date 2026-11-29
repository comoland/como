import { describe, assert } from 'como:test';
import fs from 'fs/promises';

describe('fs.copyFile', async ({ test }) => {
    test('copies file contents and mode', async () => {
        const src = `/tmp/como-copy-src-${Date.now()}.bin`;
        const dst = `/tmp/como-copy-dst-${Date.now()}.bin`;
        const data = Buffer.alloc(4 * 1024 * 1024, 0x33);

        try {
            await fs.writeFile(src, data);
            await fs.chmod(src, 0o640);
            await fs.copyFile(src, dst);

            const [srcStats, dstStats] = await Promise.all([fs.stat(src), fs.stat(dst)]);
            assert.equal(dstStats.size, srcStats.size, 'copy must keep the full size');
            assert.equal(dstStats.mode & 0o777, 0o640, 'copy must keep the file mode');

            const copied = await fs.readFile(dst);
            assert.ok(Buffer.isBuffer(copied), 'copyFile must produce readable content');
            assert.equal((copied as Buffer).length, data.length, 'copy must keep every byte');
            assert.equal((copied as Buffer)[0], 0x33, 'copy must keep the content');
            assert.equal((copied as Buffer)[data.length - 1], 0x33, 'copy must not leave a tail');
        } finally {
            await fs.unlink(src).catch(() => undefined);
            await fs.unlink(dst).catch(() => undefined);
        }
    });
});

describe('fs.cp', async ({ test }) => {
    test('copies a tree and preserves symlinks', async () => {
        const root = `/tmp/como-cp-${Date.now()}`;
        const src = `${root}/src`;
        const dst = `${root}/dst`;

        try {
            await fs.mkdir(`${src}/nested`, { recursive: true });
            await fs.writeFile(`${src}/a.txt`, 'alpha');
            await fs.writeFile(`${src}/nested/b.txt`, 'beta');
            await fs.symlink('a.txt', `${src}/link.txt`);

            await fs.cp(src, dst, { recursive: true });

            assert.equal(await fs.readFile(`${dst}/a.txt`, 'utf8'), 'alpha', 'root file must be copied');
            assert.equal(await fs.readFile(`${dst}/nested/b.txt`, 'utf8'), 'beta', 'nested file must be copied');

            const linkStats = await fs.lstat(`${dst}/link.txt`);
            assert.ok(linkStats.isSymbolicLink(), 'cp must keep symlinks as symlinks');
            assert.equal(await fs.readlink(`${dst}/link.txt`), 'a.txt', 'cp must keep the symlink target');

            const nestedStats = await fs.stat(`${dst}/nested`);
            assert.ok(nestedStats.isDirectory(), 'cp must create nested directories');
        } finally {
            await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
        }
    });

    test('copies a file into an existing directory', async () => {
        const root = `/tmp/como-cp-into-${Date.now()}`;
        const src = `${root}/file.txt`;
        const dst = `${root}/target`;

        try {
            await fs.mkdir(dst, { recursive: true });
            await fs.writeFile(src, 'inside');

            await fs.cp(src, dst);

            assert.equal(
                await fs.readFile(`${dst}/file.txt`, 'utf8'),
                'inside',
                'cp must use the destination directory'
            );
        } finally {
            await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
        }
    });

    test('replaces a destination symlink instead of writing through it', async () => {
        const root = `/tmp/como-cp-replace-${Date.now()}`;
        const outside = `${root}/outside.txt`;
        const src = `${root}/src.txt`;
        const dst = `${root}/dst.txt`;

        try {
            await fs.mkdir(root, { recursive: true });
            await fs.writeFile(outside, 'outside');
            await fs.writeFile(src, 'inside');
            await fs.symlink(outside, dst);

            await fs.cp(src, dst);

            const stats = await fs.lstat(dst);
            assert.ok(!stats.isSymbolicLink(), 'cp must replace the destination symlink');
            assert.equal(await fs.readFile(dst, 'utf8'), 'inside', 'cp must write the source content');
            assert.equal(await fs.readFile(outside, 'utf8'), 'outside', 'cp must not write through the symlink');
        } finally {
            await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
        }
    });

    test('copies a single symlink without following it', async () => {
        const root = `/tmp/como-cp-link-${Date.now()}`;
        const src = `${root}/src.txt`;
        const link = `${root}/link.txt`;
        const dst = `${root}/dst.txt`;

        try {
            await fs.mkdir(root, { recursive: true });
            await fs.writeFile(src, 'linked');
            await fs.symlink(src, link);

            await fs.cp(link, dst);

            const stats = await fs.lstat(dst);
            assert.ok(stats.isSymbolicLink(), 'cp of a symlink must create a symlink');
            assert.equal(await fs.readlink(dst), src, 'cp must keep the absolute symlink target');
        } finally {
            await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
        }
    });
});
