import { describe, assert } from 'como:test';
import sqlite from 'como:sqlite';
import fs from 'fs';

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

    test('strings keep embedded NUL bytes across the native bridge', () => {
        const file = '/tmp/como-getstring-nul.txt';
        try {
            fs.writeFileSync(file, '');
            assert.equal(fs.readFileSync(file, 'utf8'), '', 'empty strings must round trip');

            fs.writeFileSync(file, 'a\u0000b');
            const text = fs.readFileSync(file, 'utf8');
            assert.equal(text.length, 3, 'NUL byte must not truncate the string');
            assert.equal(text.charCodeAt(1), 0, 'NUL byte must survive round trip');
        } finally {
            try {
                fs.unlinkSync(file);
            } catch {
                // best effort cleanup
            }
        }
    });
});

