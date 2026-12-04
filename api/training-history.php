<?php
declare(strict_types=1);

/** Personal practice summaries stored in the private accounts database. */
final class VLTrainingHistory {
    public static function migrate(PDO $db): void {
        $db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS training_sessions (
    id INTEGER PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('hand', 'body')),
    channel TEXT NOT NULL CHECK (channel IN ('', 'left', 'right', 'both')),
    summary TEXT NOT NULL,
    UNIQUE (user_id, session_id)
);
CREATE INDEX IF NOT EXISTS training_sessions_history ON training_sessions(user_id, kind, id DESC);
CREATE TABLE IF NOT EXISTS training_movements (
    entry_id INTEGER NOT NULL REFERENCES training_sessions(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    detections INTEGER NOT NULL,
    counted_reps INTEGER NOT NULL,
    target_reps INTEGER NOT NULL,
    PRIMARY KEY (entry_id, label)
);
SQL);
    }

    public function __construct(private PDO $db, private string $owner) {}

    private function query(string $sql, array $params): PDOStatement {
        $statement = $this->db->prepare($sql);
        $statement->execute($params);
        return $statement;
    }

    private static function kind(mixed $kind): string {
        if (!in_array($kind, ['hand', 'body'], true)) vl_fail('invalid_training_kind', 'Choose hand or body training.');
        return $kind;
    }

    private static function integer(mixed $value, int $min, int $max): int {
        if (!is_int($value) || $value < $min || $value > $max) self::invalid();
        return $value;
    }

    private static function invalid(): never {
        vl_fail('invalid_training_summary', 'The training summary is incomplete or invalid.');
    }

    private static function fields(mixed $value, array $expected): void {
        if (!is_array($value) || count($value) !== count($expected) || array_diff($expected, array_keys($value))) self::invalid();
    }

    private static function label(mixed $value): string {
        // Keep the exact taught name so progress uses the same movement identity as the editor.
        vl_text($value, 80, 'movement name');
        return $value;
    }

    public function save(mixed $input): array {
        $fields = ['session_id', 'kind', 'channel', 'mode', 'status', 'started_at', 'elapsed_ms', 'interruptions', 'recognized', 'routine'];
        $program = null;
        if (is_array($input) && array_key_exists('program',$input)) {
            $fields[] = 'program';
            $ref = $input['program'];
            self::fields($ref,['name','revision','version_id','assignment_id']);
            $program = ['name'=>vl_text($ref['name'],80,'routine name'),'revision'=>self::integer($ref['revision'],1,PHP_INT_MAX),
                'version_id'=>vl_reference($ref['version_id']),'assignment_id'=>$ref['assignment_id']===null?null:vl_reference($ref['assignment_id'])];
        }
        self::fields($input, $fields);
        $id = $input['session_id'];
        if (!is_string($id) || !preg_match('/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D', $id)) self::invalid();
        $kind = self::kind($input['kind']);
        $channel = $input['channel'];
        if ($kind === 'hand' ? !in_array($channel, ['left', 'right', 'both'], true) : $channel !== null) self::invalid();
        $mode = $input['mode'];
        $status = $input['status'];
        if (!in_array($mode, ['free', 'routine'], true) || !in_array($status, ['completed', 'ended'], true)) self::invalid();
        $started = $input['started_at'];
        $format = 'Y-m-d\TH:i:s.v\Z';
        if (!is_string($started) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/D', $started)) self::invalid();
        $date = DateTimeImmutable::createFromFormat('!'.$format, $started, new DateTimeZone('UTC'));
        if (!$date || $date->format($format) !== $started) self::invalid();
        $elapsed = self::integer($input['elapsed_ms'], 0, 1800000);
        $interruptions = self::integer($input['interruptions'], 0, 10000);

        $recognized = $input['recognized'];
        if (!is_array($recognized) || !array_is_list($recognized) || count($recognized) > 32) self::invalid();
        $detections = 0;
        $movements = [];
        foreach ($recognized as $item) {
            self::fields($item, ['label', 'detections']);
            $label = self::label($item['label']);
            if (isset($movements[$label])) self::invalid();
            $count = self::integer($item['detections'], 1, 500);
            $movements[$label] = ['label' => $label, 'detections' => $count, 'counted_reps' => 0, 'target_reps' => 0];
            $detections += $count;
        }
        if ($detections > 500) self::invalid();

        $routine = $input['routine'];
        if (!is_array($routine) || !array_is_list($routine) || count($routine) > 12 || ($mode === 'routine') !== (bool)$routine) self::invalid();
        $steps = [];
        $targets = 0;
        $incomplete = false;
        foreach ($routine as $item) {
            self::fields($item, ['label', 'reps', 'counted']);
            $label = self::label($item['label']);
            $reps = self::integer($item['reps'], 1, 30);
            $counted = self::integer($item['counted'], 0, $reps);
            if ($incomplete && $counted) self::invalid();
            $incomplete = $incomplete || $counted < $reps;
            $targets += $reps;
            $movements[$label] ??= ['label' => $label, 'detections' => 0, 'counted_reps' => 0, 'target_reps' => 0];
            $movements[$label]['counted_reps'] += $counted;
            $movements[$label]['target_reps'] += $reps;
            if ($movements[$label]['counted_reps'] > $movements[$label]['detections']) self::invalid();
            $steps[] = ['label' => $label, 'reps' => $reps, 'counted' => $counted];
        }
        if ($targets > 120 || ($status === 'completed') !== ($mode === 'routine' && !$incomplete)) self::invalid();

        ksort($movements, SORT_STRING);
        $observations = [];
        foreach ($movements as $row) {
            if ($row['detections']) $observations[] = ['label' => $row['label'], 'detections' => $row['detections']];
        }
        $summary = json_encode([
            'session_id' => $id, 'kind' => $kind, 'channel' => $channel, 'mode' => $mode, 'status' => $status,
            'started_at' => $started, 'elapsed_ms' => $elapsed, 'interruptions' => $interruptions,
            'detections' => $detections, 'recognized' => $observations, 'routine' => $steps,
        ] + ($program ? ['program'=>$program] : []), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);

        // Account requests already hold a write transaction. A lost response can be
        // retried without inserting a second session or counting those reps again.
        $existing = $this->query('SELECT summary FROM training_sessions WHERE user_id = ? AND session_id = ?', [$this->owner, $id])->fetchColumn();
        if ($existing !== false) {
            if ($existing !== $summary) vl_fail('training_session_conflict', 'This training session was already saved with different results.', 409);
            return ['saved_session_id' => $id];
        }
        $this->query('INSERT INTO training_sessions (user_id, session_id, kind, channel, summary) VALUES (?, ?, ?, ?, ?)',
            [$this->owner, $id, $kind, $channel ?? '', $summary]);
        $entry = $this->db->lastInsertId();
        foreach ($movements as $row) {
            $this->query('INSERT INTO training_movements (entry_id, label, detections, counted_reps, target_reps) VALUES (?, ?, ?, ?, ?)',
                [$entry, $row['label'], $row['detections'], $row['counted_reps'], $row['target_reps']]);
        }
        return ['saved_session_id' => $id];
    }

    public function history(mixed $kind, mixed $before): array {
        $kind = self::kind($kind);
        $sql = 'SELECT id, summary, EXISTS(SELECT 1 FROM training_program_results r WHERE r.entry_id=training_sessions.id) AS shared FROM training_sessions WHERE user_id = ? AND kind = ?';
        $params = [$this->owner, $kind];
        if ($before !== null) {
            if (!is_string($before) || !preg_match('/^[1-9][0-9]{0,17}$/D', $before)) vl_fail('invalid_training_cursor', 'Reload training history to continue.');
            $sql .= ' AND id < ?';
            $params[] = $before;
        }
        $rows = $this->query($sql.' ORDER BY id DESC LIMIT 11', $params)->fetchAll();
        $more = count($rows) > 10;
        if ($more) array_pop($rows);
        return [
            'sessions' => array_map(function(array $row): array {
                $summary=json_decode($row['summary'],true,16,JSON_THROW_ON_ERROR);
                if(isset($summary['program']))$summary['shared']=(bool)$row['shared'];
                return $summary;
            }, $rows),
            'next_before' => $more ? (string)$rows[9]['id'] : null,
        ];
    }

    public function progress(mixed $kind, mixed $offset): array {
        $kind = self::kind($kind);
        if (!is_string($offset) || !preg_match('/^(?:0|[1-9][0-9]{0,8})$/D', $offset)) vl_fail('invalid_training_cursor', 'Reload movement progress to continue.');
        $rows = $this->query(<<<'SQL'
SELECT s.channel, m.label, COUNT(*) AS sessions, SUM(m.detections) AS detections,
       SUM(m.counted_reps) AS counted_reps, SUM(m.target_reps) AS target_reps
FROM training_sessions s JOIN training_movements m ON m.entry_id = s.id
WHERE s.user_id = ? AND s.kind = ?
GROUP BY s.channel, m.label
ORDER BY MAX(s.id) DESC, m.label, s.channel
LIMIT 21 OFFSET ?
SQL, [$this->owner, $kind, $offset])->fetchAll();
        $more = count($rows) > 20;
        if ($more) array_pop($rows);
        return ['movements' => $rows, 'next_offset' => $more ? (string)((int)$offset + 20) : null];
    }
}
