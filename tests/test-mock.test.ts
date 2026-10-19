import { describe, expect, assert, mock } from 'como:test';
import path from 'node:path';
import { sumTwo, greet } from './fixtures/mock/calc.js';
import { shout } from './fixtures/mock/strings-user.js';

const mathPath = path.resolve(import.meta.dirname, 'fixtures', 'mock', 'math.js');

describe('mock.fn', async ({ test }) => {
    test('tracks calls and results', () => {
        const spy = mock.fn((a: number, b: number) => a + b);
        expect(spy(1, 2)).toBe(3);
        expect(spy(3, 4)).toBe(7);
        expect(spy.mock.callCount()).toBe(2);
        expect(spy.mock.calls).toEqual([
            [1, 2],
            [3, 4]
        ]);
        expect(spy.mock.results).toEqual([
            { type: 'return', value: 3 },
            { type: 'return', value: 7 }
        ]);
    });

    test('records thrown errors', () => {
        const spy = mock.fn(() => {
            throw new Error('boom');
        });
        expect(() => spy()).toThrow('boom');
        expect(spy.mock.results[0].type).toBe('throw');
        expect(spy.mock.results[0].error.message).toBe('boom');
    });

    test('implementation, return value, name and reset', () => {
        const spy = mock.fn((x: number) => x);
        expect(spy(1)).toBe(1);

        spy.mockReturnValue(9);
        expect(spy(2)).toBe(9);

        spy.mockImplementation((x: number) => x * 10);
        expect(spy(3)).toBe(30);

        expect(spy.getMockName()).toBe('mockFn');
        spy.mockName('tripler');
        expect(spy.getMockName()).toBe('tripler');

        spy.mockReset();
        expect(spy.mock.callCount()).toBe(0);
        expect(spy(4)).toBe(4);
    });

    test('resolved value', async () => {
        const spy = mock.fn();
        spy.mockResolvedValue('ok');
        expect(await spy()).toBe('ok');
    });
});

describe('mock matchers', async ({ test }) => {
    test('toHaveBeenCalled / times / with and .not', () => {
        const spy = mock.fn();
        expect(spy).not.toHaveBeenCalled();

        spy('a', 1);
        spy('b', 2);

        expect(spy).toHaveBeenCalled();
        expect(spy).toHaveBeenCalledTimes(2);
        expect(spy).toHaveBeenCalledWith('a', 1);
        expect(spy).toHaveBeenCalledWith('b', 2);
        expect(spy).not.toHaveBeenCalledWith('c', 3);
    });

    test('throws a clear error for non-mocks', () => {
        expect(() => expect(function () {}).toHaveBeenCalled()).toThrow();
    });
});

describe('mock.module', async ({ test }) => {
    // One test, not three: a module mock is process-global, so tests that mock the same module
    // cannot run alongside each other. Each one restores what it installs instead.
    test('replaces exports seen by importers, spies, and restores', async () => {
        assert.equal(sumTwo(2, 3), 5);
        assert.equal(greet(), 'hello');

        const addSpy = mock.fn((a: number, b: number) => a * b);
        const handle = await mock.module(mathPath, { add: addSpy });

        assert.equal(sumTwo(2, 3), 6);
        expect(addSpy).toHaveBeenCalledWith(2, 3);

        const labelHandle = await mock.module(mathPath, { label: 'mocked' });
        assert.equal(labelHandle.namespace.label, 'mocked');

        handle.restore();
        assert.equal(sumTwo(2, 3), 5);

        const spyHandle = await mock.module(mathPath, { add: 'spy' });
        assert.equal(sumTwo(4, 5), 9);
        expect(spyHandle.namespace.add).toHaveBeenCalledWith(4, 5);
        spyHandle.restore();

        await mock.module(mathPath, { add: mock.fn(() => 0) });
        await mock.module(mathPath, { label: 'x' });
        mock.restoreAll();
        assert.equal((await import(mathPath)).label, 'real');
        assert.equal(sumTwo(2, 3), 5);

        // What a tests/setup.ts installs: the runner never unwinds it, so it stays in place until
        // the suite restores it, and a bulk restoreAll() brings every one of them back.
        const suiteHandle = await mock.module(mathPath, { add: mock.fn(() => 100) });
        assert.equal(sumTwo(1, 1), 100);

        suiteHandle.restore();
        assert.equal(sumTwo(1, 1), 2);

        await mock.module(mathPath, { label: 'x' });
        assert.equal((await import(mathPath)).label, 'x');
        mock.restoreAll();
        assert.equal((await import(mathPath)).label, 'real');
    });

    test('mocks a star re-exported name through a barrel (relative specifier)', async () => {
        assert.equal(shout('hi'), 'HI');

        const handle = await mock.module('./fixtures/mock/strings-barrel.js', {
            upper: mock.fn(() => 'MOCK')
        });

        assert.equal(shout('hi'), 'MOCK');
        assert.equal(handle.namespace.upper('hi'), 'MOCK');

        handle.restore();
        assert.equal(shout('hi'), 'HI');
    });
});
