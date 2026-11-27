import { describe, assert } from 'como:test';
import fs from 'fs';
import path from 'path';

const waitFor = async (ready: () => boolean) => {
    const start = Date.now();
    while (!ready() && Date.now() - start < 2000) {
        await new Promise(resolve => setTimeout(resolve, 20));
    }
};

describe('fs.watch', async ({ test }) => {
    test('watch(path, options, listener) reports the written file', async () => {
        const dir = `/tmp/como-watch-${Date.now()}`;
        fs.mkdirSync(dir);
        let eventType = '';
        let filename = '';
        const watcher = fs.watch(dir, { recursive: true }, (event: string, name: string) => {
            eventType = String(event);
            filename = String(name);
        });

        try {
            fs.writeFileSync(path.join(dir, 'note.txt'), 'hi');
            await waitFor(() => eventType !== '');
            assert.ok(eventType.length > 0, 'listener should fire');
            assert.ok(filename.includes('note.txt'), `filename was ${filename}`);
        } finally {
            watcher.close();
            fs.unlinkSync(path.join(dir, 'note.txt'));
            fs.rmdirSync(dir);
        }
    });

    test('watch(path) returns an emitter with on and close', async () => {
        const dir = `/tmp/como-watch-ee-${Date.now()}`;
        fs.mkdirSync(dir);
        let saw = false;
        const watcher = fs.watch(dir);
        watcher.on('change', () => {
            saw = true;
        });

        try {
            fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
            await waitFor(() => saw);
            assert.ok(saw, 'change listener should fire');
        } finally {
            watcher.close();
            fs.unlinkSync(path.join(dir, 'a.txt'));
            fs.rmdirSync(dir);
        }
    });
});
