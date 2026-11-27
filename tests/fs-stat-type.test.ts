import { describe, assert } from 'como:test';
import fs from 'fs/promises';

describe('fs stat types', async ({ test }) => {
    test('stat, lstat, and readdir report file, directory, and symlink', async () => {
        const root = `/tmp/como-stat-${Date.now()}`;
        const file = `${root}/file.txt`;
        const dir = `${root}/dir`;
        const link = `${root}/link.txt`;
        await fs.mkdir(root);
        await fs.writeFile(file, 'hi');
        await fs.mkdir(dir);
        await fs.symlink(file, link);

        try {
            const fileStat = await fs.stat(file);
            assert.equal(fileStat.isFile(), true);
            assert.equal(fileStat.isDirectory(), false);
            assert.equal(fileStat.isSymbolicLink(), false);

            const dirStat = await fs.stat(dir);
            assert.equal(dirStat.isDirectory(), true);
            assert.equal(dirStat.isFile(), false);

            const linkStat = await fs.lstat(link);
            assert.equal(linkStat.isSymbolicLink(), true);
            assert.equal(linkStat.isFile(), false);

            const entries = await fs.readdir(root, { withFileTypes: true });
            const linkEntry = entries.find(entry => entry.name === 'link.txt');
            const fileEntry = entries.find(entry => entry.name === 'file.txt');
            const dirEntry = entries.find(entry => entry.name === 'dir');
            assert.equal(fileEntry.isFile, true);
            assert.equal(dirEntry.isDirectory, true);
            assert.equal(linkEntry.isSymbolicLink, true);
            assert.equal(linkEntry.isFile, false);
        } finally {
            await fs.unlink(link);
            await fs.unlink(file);
            await fs.rmdir(dir);
            await fs.rmdir(root);
        }
    });
});
