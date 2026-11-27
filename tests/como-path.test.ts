import { describe, expect } from 'como:test';

describe('Como.path', async ({ test }) => {
    test('basename returns the file name', () => {
        expect(Como.path.basename('/a/b/c.txt')).toBe('c.txt');
    });

    test('glob without a callback resolves an array', async () => {
        const m = await Como.path.glob('./tests/*.test.ts');
        expect(Array.isArray(m)).toBe(true);
    });
});
