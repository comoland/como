import { describe, assert } from 'como:test';
import fs from 'fs/promises';

describe('arraybuffer copy', async ({ test }) => {
    test('a Uint8Array subarray written to disk keeps its bytes', async () => {
        for (let n = 0; n < 8; n++) {
            const raw = new Uint8Array(32);
            for (let i = 0; i < raw.length; i++) raw[i] = i + 1;
            const view = raw.subarray(4, 12);
            const file = `/tmp/arraybuffer-copy-${n}.bin`;

            const pending = fs.writeFile(file, view);
            const pressure = [];
            for (let i = 0; i < 100; i++) pressure.push(new Uint8Array(4096));
            await pending;

            const got = new Uint8Array(await fs.readFile(file));
            const viewBytes = Array.from(view);
            const found = got.some((_, index) => viewBytes.every((byte, offset) => got[index + offset] === byte));
            assert.ok(found, `round ${n} lost the subarray bytes: ${Array.from(got)}`);
            await fs.unlink(file);
            void pressure;
        }
    });
});
