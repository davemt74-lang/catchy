<?php
declare(strict_types=1);
require_once __DIR__.'/program-data.php';
require_once __DIR__.'/program-revisions.php';

final class VLTrainingPrograms {
    use VLProgramRevisions;
    public const READS = ['program_list','program_load','program_access','program_review','program_example','program_submissions','program_revisions','program_draft_model'];
    public const WRITES = ['program_save','program_assign','program_unassign','program_contribute','program_remove_example','program_share_result','program_unshare_result',
        'program_keep_example','program_prepare_draft','program_pair_take','program_publish_draft','program_choose_revision'];

    public static function migrate(PDO $db): void {
        $db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS training_programs (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('hand','body'))
);
CREATE INDEX IF NOT EXISTS programs_owner ON training_programs(owner_id, kind);
CREATE TABLE IF NOT EXISTS training_program_versions (
  id TEXT PRIMARY KEY, program_id TEXT NOT NULL REFERENCES training_programs(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL, name TEXT NOT NULL, channel TEXT, steps TEXT NOT NULL, model TEXT NOT NULL,
  created_at INTEGER NOT NULL, UNIQUE(program_id, revision)
);
CREATE TABLE IF NOT EXISTS training_program_assignments (
  id TEXT PRIMARY KEY, program_id TEXT NOT NULL REFERENCES training_programs(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES training_program_versions(id), trainer_id TEXT NOT NULL,
  customer_id TEXT NOT NULL, assigned_at INTEGER NOT NULL, UNIQUE(program_id, customer_id),
  FOREIGN KEY(trainer_id, customer_id) REFERENCES connections(trainer_id, customer_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS programs_customer ON training_program_assignments(customer_id, assigned_at DESC);
CREATE TABLE IF NOT EXISTS training_program_examples (
  id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES training_program_versions(id) ON DELETE CASCADE,
  contributor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payload TEXT NOT NULL, label TEXT NOT NULL, origin TEXT NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE(version_id, contributor_id, id)
);
CREATE INDEX IF NOT EXISTS program_examples_version ON training_program_examples(version_id, created_at DESC);
CREATE INDEX IF NOT EXISTS program_examples_contributor ON training_program_examples(contributor_id, created_at DESC);
CREATE TABLE IF NOT EXISTS training_program_results (
  assignment_id TEXT NOT NULL REFERENCES training_program_assignments(id) ON DELETE CASCADE,
  entry_id INTEGER NOT NULL REFERENCES training_sessions(id) ON DELETE CASCADE,
  PRIMARY KEY(assignment_id, entry_id)
);
SQL);
        self::migrateRevisions($db);
    }

    public function __construct(private PDO $db, private array $actor, private int $now) {}

    private function query(string $sql, array $args): PDOStatement {
        $statement = $this->db->prepare($sql);
        $statement->execute($args);
        return $statement;
    }

    private function row(string $sql, array $args): ?array {
        return $this->query($sql,$args)->fetch() ?: null;
    }

    private function owner(mixed $program): array {
        $row = $this->row('SELECT * FROM training_programs WHERE id=? AND owner_id=?', [vl_reference($program), $this->actor['id']]);
        if (!$row) $this->missing();
        return $row;
    }

    private function missing(): never {
        vl_fail('program_unavailable', 'This routine or shared item is unavailable to your account.', 404);
    }

    private static function decode(string $value): array { return json_decode($value, true, 32, JSON_THROW_ON_ERROR); }
    private static function encode(array $value): string { return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE); }

    private function version(mixed $id): array {
        $row = $this->row(<<<'SQL'
SELECT v.*,p.kind,p.owner_id,a.id AS assignment_id
FROM training_program_versions v JOIN training_programs p ON p.id=v.program_id
JOIN users owner ON owner.id=p.owner_id AND owner.active=1
LEFT JOIN training_program_assignments a ON a.version_id=v.id AND a.customer_id=?
WHERE v.id=? AND (p.owner_id=? OR a.id IS NOT NULL)
SQL, [$this->actor['id'], vl_reference($id), $this->actor['id']]);
        if (!$row) $this->missing();
        return $row;
    }

    private function card(array $row): array {
        return [
            'id'=>$row['program_id'], 'version_id'=>$row['id'], 'revision'=>(int)$row['revision'], 'name'=>$row['name'],
            'kind'=>$row['kind'], 'channel'=>$row['channel'], 'owner'=>$row['owner_id'] === $this->actor['id'],
            'assignment_id'=>$row['assignment_id'] ?? null, 'steps'=>self::decode($row['steps']),
        ];
    }

    private function offset(mixed $value): int {
        if (!is_string($value) || !preg_match('/^(?:0|[1-9]\d{0,6})$/D', $value)) vl_fail('invalid_page','Refresh the list and try again.');
        return (int)$value;
    }

    private function list(mixed $kind, int $offset): array {
        if (!in_array($kind,['hand','body'],true)) VLProgramData::invalid();
        $rows = $this->query(<<<'SQL'
SELECT v.id,v.program_id,v.name,v.revision,v.steps,v.channel,p.kind,p.owner_id,a.id AS assignment_id
FROM training_programs p JOIN users owner ON owner.id=p.owner_id AND owner.active=1
LEFT JOIN training_program_assignments a ON a.program_id=p.id AND a.customer_id=?
LEFT JOIN training_program_active active ON active.program_id=p.id
JOIN training_program_versions v ON v.program_id=p.id AND (
  (p.owner_id=? AND v.id=COALESCE(active.version_id,(SELECT x.id FROM training_program_versions x WHERE x.program_id=p.id ORDER BY x.revision DESC LIMIT 1)))
  OR v.id=a.version_id
)
WHERE p.kind=?
ORDER BY v.created_at DESC,v.id LIMIT 31 OFFSET ?
SQL, [$this->actor['id'],$this->actor['id'],$kind,$offset])->fetchAll();
        return ['programs'=>array_map($this->card(...),array_slice($rows,0,30)), 'next_offset'=>count($rows)>30?(string)($offset+30):null];
    }

    private function save(array $input): array {
        $version = vl_reference($input['version_id'] ?? null);
        $kind = $input['kind'] ?? null;
        if (!in_array($kind,['hand','body'],true)) VLProgramData::invalid();
        $channel = VLProgramData::channel($kind,$input['channel'] ?? null);
        $name = vl_text($input['name'] ?? null,80,'routine name');
        $model = $input['model'] ?? null;
        $labels = VLProgramData::model($kind,$channel,$model);
        $modelJson = self::encode($model);
        $steps = self::encode(VLProgramData::steps($input['steps'] ?? null,$labels));
        $program = isset($input['program_id']) ? $this->owner($input['program_id']) : null;
        if ($program && $program['kind'] !== $kind) VLProgramData::invalid();
        $existing = $this->row('SELECT v.*,p.kind,p.owner_id FROM training_program_versions v JOIN training_programs p ON p.id=v.program_id WHERE v.id=?', [$version]);
        if ($existing) {
            if ($existing['owner_id'] !== $this->actor['id'] || ($program && $existing['program_id'] !== $program['id'])
                || $existing['kind'] !== $kind || $existing['channel'] !== $channel || $existing['name'] !== $name
                || $existing['model'] !== $modelJson || $existing['steps'] !== $steps) vl_fail('program_conflict','Save this routine again with a fresh version.',409);
            return ['program'=>$this->card($existing)];
        }
        if ($program) {
            $last = $this->active($program['id']);
            if ($last['id'] !== ($input['base_version_id'] ?? null)) vl_fail('program_changed','Reload the latest routine before publishing a revision.',409);
            if (self::decode($last['model'])!=$model || $last['channel']!==$channel) vl_fail('validation_required','Prepare and compare a draft to publish new recognition templates.',409);
        } else {
            $program = ['id'=>vl_id()];
            $this->query('INSERT INTO training_programs (id,owner_id,kind) VALUES (?,?,?)', [$program['id'],$this->actor['id'],$kind]);
        }
        return ['program'=>$this->insertRevision($program['id'],$version,$name,$channel,$steps,$modelJson)];
    }

    private function assign(array $input): array {
        $version = $this->version($input['version_id'] ?? null);
        $customer = vl_reference($input['customer_id'] ?? null);
        if ($version['owner_id'] !== $this->actor['id'] || !$this->actor['verified_at'] || !$this->row(<<<'SQL'
SELECT c.customer_id FROM connections c JOIN users u ON u.id=c.customer_id AND u.active=1
JOIN roles r ON r.user_id=c.trainer_id AND r.role='trainer'
WHERE c.trainer_id=? AND c.customer_id=?
SQL, [$this->actor['id'],$customer])) $this->missing();
        $this->query(<<<'SQL'
INSERT INTO training_program_assignments(id,program_id,version_id,trainer_id,customer_id,assigned_at)
VALUES(?,?,?,?,?,?) ON CONFLICT(program_id,customer_id) DO UPDATE SET version_id=excluded.version_id,assigned_at=excluded.assigned_at
SQL, [vl_id(),$version['program_id'],$version['id'],$this->actor['id'],$customer,$this->now]);
        return [];
    }

    private function review(array $input): array {
        $program = $this->owner($input['program_id'] ?? null);
        $offset = $this->offset($input['offset'] ?? '0');
        $resultsOffset = $this->offset($input['results_offset'] ?? ($input['offset'] ?? '0'));
        $label = isset($input['label']) ? vl_text($input['label'],80,'movement name') : null;
        $contributor = isset($input['contributor_id']) ? vl_reference($input['contributor_id']) : null;
        $customers = $this->query(<<<'SQL'
SELECT u.id,u.name FROM connections c JOIN users u ON u.id=c.customer_id AND u.active=1
WHERE c.trainer_id=? ORDER BY u.name,u.id
SQL, [$this->actor['id']])->fetchAll();
        $assigned = $this->query(<<<'SQL'
SELECT a.id,a.customer_id,u.name,v.revision FROM training_program_assignments a JOIN users u ON u.id=a.customer_id
JOIN training_program_versions v ON v.id=a.version_id WHERE a.program_id=? ORDER BY u.name,u.id
SQL, [$program['id']])->fetchAll();
        $examples = $this->query(<<<'SQL'
SELECT e.id,e.label,e.origin,e.created_at,e.contributor_id,u.name,v.revision,m.reviewed_at FROM training_program_examples e
JOIN training_program_versions v ON v.id=e.version_id JOIN users u ON u.id=e.contributor_id
LEFT JOIN training_program_memory m ON m.example_id=e.id
WHERE v.program_id=? AND (? IS NULL OR e.label=?) AND (? IS NULL OR e.contributor_id=?)
ORDER BY e.created_at DESC,e.id LIMIT 21 OFFSET ?
SQL, [$program['id'],$label,$label,$contributor,$contributor,$offset])->fetchAll();
        $labels = $this->query(<<<'SQL'
SELECT DISTINCT e.label FROM training_program_examples e
JOIN training_program_versions v ON v.id=e.version_id WHERE v.program_id=? ORDER BY e.label
SQL, [$program['id']])->fetchAll(PDO::FETCH_COLUMN);
        $contributors = $this->query(<<<'SQL'
SELECT DISTINCT u.id,u.name FROM training_program_examples e JOIN users u ON u.id=e.contributor_id
JOIN training_program_versions v ON v.id=e.version_id WHERE v.program_id=? ORDER BY u.name,u.id
SQL, [$program['id']])->fetchAll();
        $shared = $this->query(<<<'SQL'
SELECT s.summary,u.name FROM training_program_results r JOIN training_program_assignments a ON a.id=r.assignment_id
JOIN training_sessions s ON s.id=r.entry_id JOIN users u ON u.id=a.customer_id AND u.active=1
WHERE a.program_id=? ORDER BY r.entry_id DESC LIMIT 21 OFFSET ?
SQL, [$program['id'],$resultsOffset])->fetchAll();
        return ['customers'=>$customers, 'assignments'=>$assigned, 'examples'=>array_slice($examples,0,20),
            'labels'=>$labels, 'contributors'=>$contributors,
            'results'=>array_map(fn($row)=>['name'=>$row['name'],'summary'=>self::decode($row['summary'])],array_slice($shared,0,20)),
            'next_examples'=>count($examples)>20?(string)($offset+20):null,
            'next_results'=>count($shared)>20?(string)($resultsOffset+20):null,
            'next_offset'=>max(count($examples),count($shared))>20?(string)($offset+20):null];
    }

    private function submissions(mixed $kind, int $offset): array {
        if (!in_array($kind,['hand','body'],true)) VLProgramData::invalid();
        $rows=$this->query(<<<'SQL'
SELECT e.id,e.label,e.origin,e.created_at,v.name AS routine,v.revision FROM training_program_examples e
JOIN training_program_versions v ON v.id=e.version_id JOIN training_programs p ON p.id=v.program_id
WHERE e.contributor_id=? AND p.kind=? ORDER BY e.created_at DESC,e.id LIMIT 21 OFFSET ?
SQL, [$this->actor['id'],$kind,$offset])->fetchAll();
        return ['examples'=>array_slice($rows,0,20), 'next_offset'=>count($rows)>20?(string)($offset+20):null];
    }

    private function contribute(array $input): array {
        $version = $this->version($input['version_id'] ?? null);
        if (($input['consent'] ?? false) !== true) vl_fail('consent_required','Choose to share this motion example with the routine owner.',403);
        $sample = VLProgramData::clip($input['example'] ?? null,$version['kind'],$version['channel'],array_column(self::decode($version['steps']),'label'));
        $payload = self::encode($sample);
        $row = $this->row('SELECT version_id,contributor_id,payload FROM training_program_examples WHERE id=?', [$sample['id']]);
        if ($row) {
            if ($row['version_id'] !== $version['id'] || $row['contributor_id'] !== $this->actor['id'] || $row['payload'] !== $payload) {
                vl_fail('program_conflict','This motion example already has a different submission.',409);
            }
        } else {
            $this->query('INSERT INTO training_program_examples (id,version_id,contributor_id,payload,label,origin,created_at) VALUES(?,?,?,?,?,?,?)',
                [$sample['id'],$version['id'],$this->actor['id'],$payload,$sample['label'],$sample['origin'],$this->now]);
        }
        return ['example_id'=>$sample['id']];
    }

    private function example(mixed $id): array {
        VLProgramData::token($id, '/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D');
        $row = $this->row(<<<'SQL'
SELECT e.*,p.owner_id,p.kind,v.channel,v.model,v.program_id FROM training_program_examples e
JOIN training_program_versions v ON v.id=e.version_id JOIN training_programs p ON p.id=v.program_id
WHERE e.id=? AND (e.contributor_id=? OR p.owner_id=?)
SQL, [$id,$this->actor['id'],$this->actor['id']]);
        if (!$row) $this->missing();
        return $row;
    }

    private function share(array $input, bool $enable): array {
        $id = vl_reference($input['assignment_id'] ?? null);
        $session = $input['session_id'] ?? null;
        VLProgramData::token($session,'/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D');
        $assignment = $this->row('SELECT a.* FROM training_program_assignments a JOIN users u ON u.id=a.trainer_id AND u.active=1 WHERE a.id=? AND a.customer_id=?', [$id,$this->actor['id']]);
        $entry = $this->row('SELECT id,summary FROM training_sessions WHERE user_id=? AND session_id=?', [$this->actor['id'],$session]);
        if (!$assignment || !$entry) $this->missing();
        $result = self::decode($entry['summary']);
        if (($result['program']['assignment_id'] ?? null) !== $id || $result['status'] !== 'completed') $this->missing();
        $program = $this->row('SELECT v.*,p.kind FROM training_program_versions v JOIN training_programs p ON p.id=v.program_id WHERE v.id=? AND v.program_id=?', [$result['program']['version_id'],$assignment['program_id']]);
        $steps = array_map(fn($s)=>['label'=>$s['label'],'reps'=>$s['reps']], $result['routine']);
        if (!$program || self::decode($program['steps']) !== $steps || $result['channel'] !== $program['channel'] || $result['kind'] !== $program['kind']
            || $result['program']['name'] !== $program['name'] || $result['program']['revision'] !== (int)$program['revision']) $this->missing();
        $sql = $enable ? 'INSERT OR IGNORE INTO training_program_results(assignment_id,entry_id) VALUES(?,?)' : 'DELETE FROM training_program_results WHERE assignment_id=? AND entry_id=?';
        $this->query($sql, [$id,$entry['id']]);
        return ['shared'=>$enable];
    }

    public function handle(string $action, array $input): array {
        switch ($action) {
            case 'program_list': return $this->list($input['kind'] ?? null,$this->offset($input['offset'] ?? '0'));
            case 'program_load':
                $version = $this->version($input['version_id'] ?? null);
                return ['program'=>$this->card($version)+['model'=>self::decode($version['model'])]];
            case 'program_access': return ['version_id'=>$this->version($input['version_id'] ?? null)['id']];
            case 'program_save': return $this->save($input);
            case 'program_assign': return $this->assign($input);
            case 'program_unassign':
                $this->query('DELETE FROM training_program_assignments WHERE id=? AND (trainer_id=? OR customer_id=?)', [vl_reference($input['assignment_id'] ?? null),$this->actor['id'],$this->actor['id']]);
                return [];
            case 'program_review': return $this->review($input);
            case 'program_submissions': return $this->submissions($input['kind'] ?? null,$this->offset($input['offset'] ?? '0'));
            case 'program_contribute': return $this->contribute($input);
            case 'program_example':
                $row = $this->example($input['example_id'] ?? null);
                return ['example'=>self::decode($row['payload']),'extractor'=>self::decode($row['model'])['extractor'],'kind'=>$row['kind'],'channel'=>$row['channel']];
            case 'program_remove_example':
                $row = $this->example($input['example_id'] ?? null);
                $this->invalidateExample($row['id']);
                $this->query('DELETE FROM training_program_examples WHERE id=?', [$row['id']]);
                return [];
            case 'program_share_result': return $this->share($input,true);
            case 'program_unshare_result': return $this->share($input,false);
            case 'program_revisions': return $this->revisionState($input['program_id']??null);
            case 'program_keep_example': return $this->changeMemory($input);
            case 'program_prepare_draft': return $this->stageRevision($input);
            case 'program_draft_model':
                [, $draft]=$this->draftFor($input);
                return ['model'=>self::decode($draft['model'])];
            case 'program_pair_take': return $this->pairedTake($input);
            case 'program_publish_draft': return $this->publishRevision($input);
            case 'program_choose_revision': return $this->chooseRevision($input);
            default: $this->missing();
        }
    }
}
