/**
 * In-memory fake of the D1 binding surface the Worker uses:
 *   db.prepare(sql).bind(...values).first() / .run() / .all()
 * Backed by a real SQLite database (node:sqlite) so the Worker's actual
 * SQL — including CAS updates and ON CONFLICT upserts — is executed,
 * not pattern-matched. Test-only; never shipped to Cloudflare.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const schemaPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'schema.sql');

class FakeStatement {
    constructor(db, sql, values = []) {
        this.db = db;
        this.sql = sql;
        this.values = values;
    }

    bind(...values) {
        return new FakeStatement(this.db, this.sql, values);
    }

    async first() {
        const row = this.db.prepare(this.sql).get(...this.values);
        return row === undefined ? null : { ...row };
    }

    async all() {
        const results = this.db
            .prepare(this.sql)
            .all(...this.values)
            .map((row) => ({ ...row }));
        return { results, success: true, meta: {} };
    }

    async run() {
        const info = this.db.prepare(this.sql).run(...this.values);
        return {
            success: true,
            meta: {
                changes: Number(info.changes),
                last_row_id: Number(info.lastInsertRowid),
            },
        };
    }
}

export function createFakeD1() {
    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(schemaPath, 'utf8'));
    return {
        prepare(sql) {
            return new FakeStatement(db, sql);
        },
        /** Test-only escape hatch for inspecting stored rows. */
        _db: db,
    };
}
