-- Synthetic fixture only: Test-Postgres.ps1 invokes this exclusively in its own
-- disposable PostgreSQL container. Never run against application/user data.
-- psql -X -q -A -t -v ON_ERROR_STOP=1 emits exactly one final JSON row.
-- Execution Time is EXPLAIN executor time, not wall-clock throughput or commit
-- latency. The round loop is one transaction; WAL bytes exclude its final commit.
-- Logged tables on the wrapper's tmpfs do not establish durable-storage costs.
SET statement_timeout = '120s';
SET lock_timeout = '5s';
DO $$
BEGIN
    IF current_setting('server_version_num')::integer / 10000 <> 18 THEN
        RAISE EXCEPTION 'Message index fixture requires PostgreSQL 18';
    END IF;
END $$;

-- Fail on reuse rather than removing an existing schema.
CREATE SCHEMA penx_index_bench;
CREATE TABLE penx_index_bench.baseline (
    id bigint PRIMARY KEY,
    chat_id bigint NOT NULL,
    sender_id bigint NOT NULL,
    payload text NOT NULL,
    created_at timestamp without time zone NOT NULL
) WITH (autovacuum_enabled = false);
CREATE TABLE penx_index_bench.indexed (
    LIKE penx_index_bench.baseline INCLUDING ALL
) WITH (autovacuum_enabled = false);
CREATE INDEX penx_index_bench_chat_id_idx
    ON penx_index_bench.indexed USING btree (chat_id, id);

INSERT INTO penx_index_bench.baseline
SELECT n, CASE WHEN n <= 100 THEN 7 ELSE 1000 + n % 1000 END,
       1 + n % 20, repeat('x', 512),
       timestamp '2026-01-01 00:00:00' + n * interval '1 second'
FROM generate_series(1, 100000) n;
INSERT INTO penx_index_bench.indexed SELECT * FROM penx_index_bench.baseline;
VACUUM (ANALYZE) penx_index_bench.baseline;
VACUUM (ANALYZE) penx_index_bench.indexed;

CREATE TABLE penx_index_bench.sizes_before AS
SELECT mode, pg_relation_size(rel) AS heap_bytes,
       pg_indexes_size(rel) AS indexes_bytes,
       pg_total_relation_size(rel) AS total_bytes
FROM (VALUES ('baseline', 'penx_index_bench.baseline'::regclass),
             ('indexed', 'penx_index_bench.indexed'::regclass)) t(mode, rel);
CREATE TABLE penx_index_bench.samples (
    phase text NOT NULL,
    round integer NOT NULL,
    pair_position integer NOT NULL,
    mode text NOT NULL,
    operation text NOT NULL,
    execution_ms double precision NOT NULL,
    wal_bytes bigint NOT NULL,
    shared_hit_blocks bigint NOT NULL,
    shared_read_blocks bigint NOT NULL,
    index_names jsonb NOT NULL,
    top_plan_node text NOT NULL,
    actual_rows bigint NOT NULL
);

DO $$
DECLARE
    r integer;
    position integer;
    selected_mode text;
    operation_name text;
    modes text[];
    first_id bigint;
    explained jsonb;
    statement_text text;
    used_indexes jsonb;
BEGIN
    -- -2..0 warm up; 1..30 are measured. Both modes receive identical rows.
    FOR r IN -2..30 LOOP
        first_id := 100001 + (r + 2) * 500;
        modes := CASE WHEN (r + 2) % 2 = 0
            THEN ARRAY['baseline', 'indexed']
            ELSE ARRAY['indexed', 'baseline'] END;
        FOR position IN 1..2 LOOP
            selected_mode := modes[position];
            FOREACH operation_name IN ARRAY ARRAY['insert', 'read'] LOOP
                IF operation_name = 'insert' THEN
                    statement_text := format(
                        'INSERT INTO penx_index_bench.%I '
                        'SELECT n, 1000 + n %% 1000, 1 + n %% 20, repeat(''x'', 512), '
                        'timestamp ''2026-01-01 00:00:00'' + n * interval ''1 second'' '
                        'FROM generate_series(%s::bigint, %s::bigint) n',
                        selected_mode, first_id, first_id + 499);
                ELSE
                    statement_text := format(
                        'SELECT id, chat_id, sender_id, payload, created_at '
                        'FROM penx_index_bench.%I WHERE chat_id = 7 ORDER BY id DESC LIMIT 50',
                        selected_mode);
                END IF;
                EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, WAL, FORMAT JSON) ' || statement_text
                    INTO explained;
                WITH RECURSIVE nodes(node) AS (
                    SELECT explained->0->'Plan'
                    UNION ALL
                    SELECT child FROM nodes
                    CROSS JOIN LATERAL jsonb_array_elements(
                        coalesce(node->'Plans', '[]'::jsonb)) child
                )
                SELECT coalesce(jsonb_agg(DISTINCT node->>'Index Name')
                    FILTER (WHERE node ? 'Index Name'), '[]'::jsonb)
                INTO used_indexes FROM nodes;

                IF operation_name = 'read' AND (
                    (explained->0->'Plan'->>'Actual Rows')::numeric::bigint <> 50
                    OR (selected_mode = 'indexed'
                        AND NOT used_indexes ? 'penx_index_bench_chat_id_idx')) THEN
                    RAISE EXCEPTION 'Unexpected sparse history plan/result for % round %', selected_mode, r;
                END IF;
                INSERT INTO penx_index_bench.samples VALUES (
                    CASE WHEN r <= 0 THEN 'warmup' ELSE 'measured' END,
                    r, position, selected_mode, operation_name,
                    (explained->0->>'Execution Time')::double precision,
                    coalesce((explained->0->'Plan'->>'WAL Bytes')::numeric::bigint, 0),
                    coalesce((explained->0->'Plan'->>'Shared Hit Blocks')::numeric::bigint, 0),
                    coalesce((explained->0->'Plan'->>'Shared Read Blocks')::numeric::bigint, 0),
                    used_indexes, explained->0->'Plan'->>'Node Type',
                    (explained->0->'Plan'->>'Actual Rows')::numeric::bigint);
            END LOOP;
        END LOOP;
    END LOOP;
END $$;

CREATE TABLE penx_index_bench.equivalence AS
SELECT (SELECT count(*) FROM penx_index_bench.baseline) AS baseline_rows,
       (SELECT count(*) FROM penx_index_bench.indexed) AS indexed_rows,
       (SELECT sum(id) FROM penx_index_bench.baseline) AS baseline_id_sum,
       (SELECT sum(id) FROM penx_index_bench.indexed) AS indexed_id_sum,
       NOT EXISTS (
           SELECT 1 FROM penx_index_bench.baseline b
           FULL JOIN penx_index_bench.indexed i USING (id)
           WHERE b.id IS NULL OR i.id IS NULL
              OR ROW(b.chat_id,b.sender_id,b.payload,b.created_at)
                 IS DISTINCT FROM ROW(i.chat_id,i.sender_id,i.payload,i.created_at)
       ) AS all_columns_equal,
       (SELECT count(*) FROM penx_index_bench.baseline WHERE chat_id = 7) AS sparse_chat_rows;
DO $$
BEGIN
    IF NOT (SELECT baseline_rows = 116500 AND indexed_rows = 116500
        AND baseline_id_sum = indexed_id_sum AND all_columns_equal
        AND sparse_chat_rows = 100 FROM penx_index_bench.equivalence) THEN
        RAISE EXCEPTION 'Message index fixture data equivalence failed';
    END IF;
    IF (SELECT count(*) FROM penx_index_bench.samples WHERE phase = 'measured') <> 120
       OR (SELECT count(*) FROM penx_index_bench.samples WHERE phase = 'warmup') <> 12 THEN
        RAISE EXCEPTION 'Message index fixture sample count mismatch';
    END IF;
END $$;

SELECT jsonb_build_object(
    'version', version(),
    'scope', 'Synthetic logged-table SQL executor comparison; sequential single connection; three warmup rounds with buffer residency observed; no application, concurrency, commit latency, network throughput, production workload or power-loss durability claim; wrapper storage is tmpfs',
    'settings', jsonb_build_object(
        'fsync', current_setting('fsync'),
        'full_page_writes', current_setting('full_page_writes'),
        'synchronous_commit', current_setting('synchronous_commit'),
        'shared_buffers', current_setting('shared_buffers'),
        'checkpoint_timeout', current_setting('checkpoint_timeout')),
    'fixture', jsonb_build_object('initial_rows_per_mode', 100000,
        'final_rows_per_mode', 116500, 'payload_bytes', 512,
        'insert_rows_per_round', 500, 'warmup_rounds', 3, 'measured_rounds', 30,
        'history_chat_id', 7, 'history_chat_rows', 100, 'history_limit', 50,
        'insert_chat_ids', '1000..1999', 'timing', 'EXPLAIN Execution Time in milliseconds',
        'buffer_scope', 'top plan inclusive counters; children are not summed'),
    'equivalence', (SELECT to_jsonb(e) FROM penx_index_bench.equivalence e),
    'samples', (SELECT jsonb_agg(to_jsonb(s) ORDER BY round, pair_position, operation)
        FROM penx_index_bench.samples s),
    'summary', (SELECT jsonb_agg(to_jsonb(s) ORDER BY mode, operation) FROM (
        SELECT mode, operation, count(*) AS samples,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY execution_ms) AS execution_ms_p50,
            percentile_cont(0.95) WITHIN GROUP (ORDER BY execution_ms) AS execution_ms_p95,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY wal_bytes) AS wal_bytes_p50,
            percentile_cont(0.95) WITHIN GROUP (ORDER BY wal_bytes) AS wal_bytes_p95,
            sum(wal_bytes) AS wal_bytes_sum
        FROM penx_index_bench.samples WHERE phase = 'measured'
        GROUP BY mode, operation
    ) s),
    'sizes', (SELECT jsonb_agg(jsonb_build_object(
        'mode', mode, 'before', to_jsonb(b) - 'mode',
        'after', jsonb_build_object('heap_bytes', pg_relation_size(rel),
            'indexes_bytes', pg_indexes_size(rel), 'total_bytes', pg_total_relation_size(rel)),
        'history_index_bytes', CASE WHEN mode = 'indexed'
            THEN pg_relation_size('penx_index_bench.penx_index_bench_chat_id_idx') ELSE 0 END
    ) ORDER BY mode) FROM penx_index_bench.sizes_before b
    CROSS JOIN LATERAL (SELECT ('penx_index_bench.' || mode)::regclass AS rel) t)
);
