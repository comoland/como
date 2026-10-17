import { describe, test, expect, mock, beforeEach, afterEach } from 'como:test';
import path from 'node:path';
import { sumTwo } from '../tests/fixtures/mock/calc.js';

const mathPath = path.resolve(import.meta.dirname, '..', 'tests', 'fixtures', 'mock', 'math.js');

describe('mock example', async ({ test }) => {
    let calls = 0;

    beforeEach(() => {
        calls++;
    });

    afterEach(() => {
        console.log('test finished, beforeEach ran', calls, 'time(s)');
    });

    test('spy on a function', () => {
        const spy = mock.fn((id: number) => ({ id, name: `user-${id}` }));

        const user = spy(7);
        expect(user.name).toBe('user-7');
        expect(spy).toHaveBeenCalledWith(7);
        expect(spy).toHaveBeenCalledTimes(1);
    });

    // Module mocking is global state, so keep all of it inside a single test
    // (tests in a file may run concurrently). See MOCK_SUMMARY.md limitations.
    test('replace and spy on a module export', async () => {
        expect(sumTwo(2, 3)).toBe(5);

        const addSpy = mock.fn(() => 100);
        const handle = await mock.module(mathPath, { add: addSpy });
        expect(sumTwo(2, 3)).toBe(100);
        expect(addSpy).toHaveBeenCalledWith(2, 3);
        handle.restore();
        expect(sumTwo(2, 3)).toBe(5);

        const spyHandle = await mock.module(mathPath, { add: 'spy' });
        expect(sumTwo(4, 5)).toBe(9);
        expect(spyHandle.namespace.add).toHaveBeenCalledWith(4, 5);
        spyHandle.restore();
    });
});
