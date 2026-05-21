import { encodeFormDataBody } from 'web:formdata';
import { describe, assert } from 'como:test';

describe('FormData', async ({ test }) => {
    test('append/get/has/delete/set with strings', () => {
        const fd = new FormData();
        fd.append('name', 'alice');
        fd.append('role', 'admin');

        assert.equal(fd.get('name'), 'alice');
        assert.equal(fd.get('missing'), null);
        assert.ok(fd.has('name'));
        assert.ok(!fd.has('missing'));

        fd.set('name', 'bob');
        assert.equal(fd.get('name'), 'bob');

        fd.delete('role');
        assert.ok(!fd.has('role'));
    });

    test('duplicate keys with getAll', () => {
        const fd = new FormData();
        fd.append('tag', 'a');
        fd.append('tag', 'b');

        assert.equal(fd.get('tag'), 'a');
        assert.equal(fd.getAll('tag').length, 2);
        assert.equal(fd.getAll('tag')[0], 'a');
        assert.equal(fd.getAll('tag')[1], 'b');

        fd.set('tag', 'c');
        assert.equal(fd.getAll('tag').length, 1);
        assert.equal(fd.get('tag'), 'c');
    });

    test('append Blob and File entries', () => {
        const fd = new FormData();
        const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'text/plain' });
        const file = new File([new Uint8Array([4, 5])], 'notes.txt', { type: 'text/plain' });

        fd.append('blobField', blob);
        fd.append('fileField', file);
        fd.append('namedBlob', blob, 'custom.bin');

        const blobValue = fd.get('blobField');
        assert.ok(blobValue instanceof File);
        assert.equal(blobValue.name, 'blob');

        const fileValue = fd.get('fileField');
        assert.ok(fileValue instanceof File);
        assert.equal(fileValue.name, 'notes.txt');

        const namedBlob = fd.get('namedBlob');
        assert.ok(namedBlob instanceof File);
        assert.equal(namedBlob.name, 'custom.bin');
    });

    test('iteration helpers', () => {
        const fd = new FormData();
        fd.append('a', '1');
        fd.append('b', '2');

        const entries = [...fd.entries()];
        assert.equal(entries.length, 2);
        assert.equal(entries[0][0], 'a');
        assert.equal(entries[0][1], '1');

        const keys = [...fd.keys()];
        assert.equal(keys.join(','), 'a,b');

        const values = [...fd.values()];
        assert.equal(values.join(','), '1,2');

        const collected: string[] = [];
        fd.forEach((value, key) => {
            collected.push(`${key}=${value}`);
        });
        assert.equal(collected.join('|'), 'a=1|b=2');
    });

    test('encodeFormDataBody produces multipart payload', () => {
        const fd = new FormData();
        fd.append('text', 'value');
        fd.append('file', new Blob([new Uint8Array([1, 2, 3])], { type: 'text/plain' }), 'data.bin');

        const { contentType, bytes } = encodeFormDataBody(fd);
        assert.ok(contentType.includes('multipart/form-data'));
        assert.ok(contentType.includes('boundary='));
        assert.ok(bytes.byteLength > 0);

        const bodyText = new TextDecoder().decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
        assert.ok(bodyText.includes('name="text"'));
        assert.ok(bodyText.includes('value'));
        assert.ok(bodyText.includes('filename="data.bin"'));
        assert.ok(bodyText.includes('Content-Type: text/plain'));
    });

    test('throws for invalid values', () => {
        const fd = new FormData();
        // @ts-expect-error - invalid value for testing
        assert.throws(() => fd.append('key', 123), TypeError);
        // @ts-expect-error - invalid value for testing
        assert.throws(() => fd.append(null, 'x'), TypeError);
    });

    test('rejects HTMLFormElement constructor argument', () => {
        // @ts-expect-error - invalid value for testing
        assert.throws(() => new FormData({}), TypeError);
    });
});
