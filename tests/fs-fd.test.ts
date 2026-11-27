import { describe, assert } from 'como:test';
import fs from 'fs';
import { gc } from 'std:system';

describe('borrowed file descriptors', async ({ test }) => {
    test('a numeric fd stays open until close', () => {
        const file = '/tmp/como-fd-borrow.txt';
        fs.writeFileSync(file, 'hello-fd');
        const fd = fs.openSync(file, 'r');

        const first = Buffer.alloc(4);
        const read1 = fs.readSync(fd, first, 0, 4, 0);
        assert.equal(read1.bytesRead, 4);
        assert.equal(first.toString(), 'hell');
        fs.fstatSync(fd);

        for (let i = 0; i < 5; i++) gc();

        const second = Buffer.alloc(2);
        let read2: { bytesRead: number };
        try {
            read2 = fs.readSync(fd, second, 0, 2, 4);
        } catch (e) {
            fs.closeSync(fd);
            throw e;
        }
        assert.equal(read2.bytesRead, 2, 'fd must still be readable after GC');
        assert.equal(second.toString(), 'o-');

        fs.closeSync(fd);
        fs.unlinkSync(file);
    });
});
