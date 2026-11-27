import { describe, assert } from 'como:test';
import sqlite from 'como:sqlite';

describe('GetString', async ({ test }) => {
    test('a non-string argument throws a catchable TypeError', () => {
        let caught: unknown;
        try {
            // sqlite.register uses args.GetString(0)
            sqlite.register(123 as unknown as string, []);
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof TypeError, 'should throw TypeError');
        assert.match((caught as Error).message, /not a string/, 'message should say not a string');
    });

    test('the script keeps running after GetString throws', () => {
        try {
            sqlite.register(123 as unknown as string, []);
        } catch {
            // recovered
        }

        assert.equal(1 + 1, 2, 'execution continues after the TypeError is caught');
    });
});

