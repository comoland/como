import { describe, assert } from 'como:test';
import sqlite from 'como:sqlite';

describe('sqlite transaction exec.sync', async ({ test }) => {
    test('rollback undoes a sync insert', async () => {
        const db = sqlite.database('sqlite3', 'file::memory:?cache=shared');
        db.exec.sync('CREATE TABLE t (id INTEGER)');

        const tx = db.begin();
        const inserted = tx.exec.sync('INSERT INTO t (id) VALUES (1)');
        assert.equal(inserted.error, null, `sync insert failed: ${inserted.error}`);
        assert.equal(Number(inserted.rowsAffected), 1, 'sync insert should affect one row');
        tx.rollBack();

        const rows = await db.query('SELECT count(*) AS n FROM t');
        assert.equal(Number(rows[0].n), 0, 'rolled back insert should not be visible');
        db.close();
    });
});
