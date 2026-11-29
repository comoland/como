import { describe, assert } from 'como:test';
import fs from 'fs/promises';

const lchmodFs = fs;

describe('fs.lchmod', async ({ test }) => {
    test('never changes the mode of a symlink target', async () => {
        const root = `/tmp/como-lchmod-${Date.now()}`;
        const target = `${root}/target.txt`;
        const link = `${root}/link.txt`;

        try {
            await fs.mkdir(root, { recursive: true });
            await fs.writeFile(target, 'mode');
            await lchmodFs.chmod(target, 0o644);
            await fs.symlink(target, link);

            let error: unknown;
            try {
                await lchmodFs.lchmod(link, 0o600);
            } catch (e) {
                error = e;
            }

            const targetStats = await lchmodFs.stat(target);
            const linkStats = await lchmodFs.lstat(link);
            assert.ok(linkStats.isSymbolicLink(), 'lchmod must not replace the symlink');
            assert.ok((targetStats.mode & 0o777) !== 0o600, 'lchmod must not chmod the target');
            assert.equal(targetStats.mode & 0o777, 0o644, 'the target mode must stay unchanged');

            if (error) {
                assert.ok(error instanceof Error, 'unsupported lchmod must reject with an error');
            }
        } finally {
            await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
        }
    });

    test('changes the mode of a regular file', async () => {
        const file = `/tmp/como-lchmod-file-${Date.now()}.txt`;
        try {
            await fs.writeFile(file, 'plain');
            await lchmodFs.chmod(file, 0o644);
            await lchmodFs.lchmod(file, 0o640);

            const stats = await lchmodFs.stat(file);
            assert.equal(stats.mode & 0o777, 0o640, 'lchmod on a regular file must change its mode');
        } finally {
            await fs.unlink(file).catch(() => undefined);
        }
    });
});
