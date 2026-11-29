import { describe, assert } from 'como:test';
import fs from 'fs/promises';

type Dirent = {
    name: string;
    path: string;
    isFile: () => boolean;
    isDirectory: () => boolean;
    isSymbolicLink: () => boolean;
};

type Dir = {
    path: string;
    read: () => Promise<Dirent | null>;
    close: () => Promise<void>;
    [Symbol.asyncIterator]: () => AsyncIterator<Dirent>;
};

type DirFs = {
    opendir: (path: string, options?: Record<string, unknown>) => Promise<Dir>;
};

const dirFs = fs as unknown as DirFs;

let sequence = 0;

const setup = async () => {
    const root = `/tmp/como-dir-${Date.now()}-${++sequence}`;
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(`${root}/one.txt`, 'one');
    await fs.writeFile(`${root}/two.txt`, 'two');
    await fs.mkdir(`${root}/nested`);
    return root;
};

const cleanup = async (root: string) => {
    await fs.rm(root, { recursive: true, force: true });
};

describe('fs.opendir', async ({ test }) => {
    test('reads and closes a Dir handle', async () => {
        const root = await setup();
        try {
            const dir = await dirFs.opendir(root);
            assert.equal(dir.path, root, 'Dir.path must expose the opened path');

            const names: string[] = [];
            let entry = await dir.read();
            while (entry) {
                names.push(entry.name);
                assert.equal(typeof entry.isFile, 'function', 'Dir entries must expose isFile()');
                entry = await dir.read();
            }

            names.sort();
            assert.equal(names.join(','), 'nested,one.txt,two.txt', 'Dir.read must return every entry once');
            await dir.close();
        } finally {
            await cleanup(root);
        }
    });

    test('supports async iteration and closes the handle', async () => {
        const root = await setup();
        try {
            const dir = await dirFs.opendir(root);
            const names: string[] = [];
            const kinds: string[] = [];

            for await (const entry of dir) {
                names.push(entry.name);
                kinds.push(entry.isDirectory() ? 'dir' : 'file');
            }

            names.sort();
            assert.equal(names.join(','), 'nested,one.txt,two.txt', 'async iteration must yield every entry');
            assert.ok(kinds.includes('dir'), 'entries must report directories');
            assert.ok(kinds.includes('file'), 'entries must report files');
        } finally {
            await cleanup(root);
        }
    });

    test('reports a missing directory as an error', async () => {
        let error: unknown;
        try {
            await dirFs.opendir(`/tmp/como-missing-dir-${Date.now()}`);
        } catch (e) {
            error = e;
        }
        assert.ok(error instanceof Error, 'opendir of a missing directory must reject');
    });
});
