-- 9PLAY cloud-sync trial schema (D1 / SQLite).
-- One row per vault. The server stores only the SHA-256 hex digest of the
-- auth token and the opaque base64 ciphertext; never plaintext, never the
-- raw token, never the encryption key.
CREATE TABLE IF NOT EXISTS vaults (
    vault_id   TEXT PRIMARY KEY,
    auth_hash  TEXT NOT NULL,
    payload    TEXT NOT NULL,
    version    INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Fixed-window rate-limit counters (per IP and per vault), keyed by
-- 'ip:<address>' / 'vault:<vaultId>'. Rows older than one hour are pruned
-- opportunistically by the Worker.
CREATE TABLE IF NOT EXISTS rate_limits (
    key          TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window_start
    ON rate_limits (window_start);
