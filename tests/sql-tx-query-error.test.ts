import { describe, assert } from 'como:test';
import sqlite from 'como:sqlite';

describe('sqlite transaction query errors', async ({ test }) => {
    test('a row that cannot be encoded rejects and the transaction still works', async () => {
        const db = sqlite.database('sqlite3', 'file:sqlqueryerr?mode=memory&cache=shared');
        db.exec.sync('CREATE TABLE nums (n REAL)');
        db.exec.sync('INSERT INTO nums (n) VALUES (1e999)');

        const tx = db.begin();
        let caught: unknown;
        try {
            await tx.query('SELECT n FROM nums');
        } catch (e) {
            caught = e;
        }

        assert.ok(caught instanceof Error, 'query of a non-finite value should reject');
        assert.ok(!/panic/i.test(String((caught as Error).message)), 'must reject without panicking');

        const rows = await tx.query('SELECT 1 AS n');
        assert.equal(Number(rows[0].n), 1, 'the transaction should still query after the rejection');
        tx.rollBack();
        db.close();
    });
});
