import { describe, expect } from 'como:test';
import { latin1Slice, utf8Slice } from 'node:buffer.go';

describe('empty buffer to string', async ({ test }) => {
    test('Buffer.alloc(0).toString() is an empty string', () => {
        expect(Buffer.alloc(0).toString()).toBe('');
    });

    test('an empty subarray toString(latin1) is an empty string', () => {
        expect(Buffer.from('abc').subarray(1, 1).toString('latin1')).toBe('');
    });

    test('utf8Slice of an empty range does not panic', () => {
        expect(utf8Slice(Buffer.alloc(0), 0, 0)).toBe('');
    });

    test('latin1Slice of an empty range does not panic', () => {
        expect(latin1Slice(Buffer.from('abc'), 1, 1)).toBe('');
    });
});
