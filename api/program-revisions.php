<?php
declare(strict_types=1);

/** Owner-only teaching memory, paired validation, and published routine selection. */
trait VLProgramRevisions {
    private static function migrateRevisions(PDO $db): void {
        $db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS training_program_memory (
  example_id TEXT PRIMARY KEY REFERENCES training_program_examples(id) ON DELETE CASCADE,
  reviewed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS training_program_active (
  program_id TEXT PRIMARY KEY REFERENCES training_programs(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES training_program_versions(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS training_revision_drafts (
  id TEXT PRIMARY KEY, program_id TEXT NOT NULL UNIQUE REFERENCES training_programs(id) ON DELETE CASCADE,
  base_version_id TEXT NOT NULL REFERENCES training_program_versions(id) ON DELETE CASCADE,
  model TEXT NOT NULL, examples TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS training_revision_trials (
  id TEXT PRIMARY KEY, draft_id TEXT NOT NULL REFERENCES training_revision_drafts(id) ON DELETE CASCADE,
  geometry TEXT NOT NULL, label TEXT, expected INTEGER NOT NULL,
  current_detected INTEGER NOT NULL, current_wrong INTEGER NOT NULL,
  candidate_detected INTEGER NOT NULL, candidate_wrong INTEGER NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE(draft_id, geometry)
);
CREATE TABLE IF NOT EXISTS training_revision_reports (
  version_id TEXT PRIMARY KEY REFERENCES training_program_versions(id) ON DELETE CASCADE,
  base_version_id TEXT NOT NULL REFERENCES training_program_versions(id),
  report TEXT NOT NULL
);
SQL);
    }

    private function active(string $program): array {
        return $this->row(<<<'SQL'
SELECT v.* FROM training_program_versions v LEFT JOIN training_program_active a ON a.program_id=v.program_id
WHERE v.program_id=? ORDER BY CASE WHEN v.id=a.version_id THEN 1 ELSE 0 END DESC,v.revision DESC LIMIT 1
SQL, [$program]) ?? throw new LogicException('Routine has no version.');
    }

    private function setActive(string $program, string $version): void {
        $this->query('INSERT INTO training_program_active(program_id,version_id) VALUES(?,?) ON CONFLICT(program_id) DO UPDATE SET version_id=excluded.version_id',[$program,$version]);
    }

    private function insertRevision(string $program, string $id, string $name, ?string $channel, string $steps, string $model): array {
        $revision=1+(int)$this->query('SELECT COALESCE(MAX(revision),0) FROM training_program_versions WHERE program_id=?',[$program])->fetchColumn();
        $this->query('INSERT INTO training_program_versions(id,program_id,revision,name,channel,steps,model,created_at) VALUES(?,?,?,?,?,?,?,?)',
            [$id,$program,$revision,$name,$channel,$steps,$model,$this->now]);
        $this->setActive($program,$id);
        return $this->card($this->version($id));
    }

    private function changeMemory(array $input): array {
        $owner=$this->owner($input['program_id']??null);
        $example=$this->example($input['example_id']??null);
        if ($example['owner_id']!==$owner['owner_id'] || $example['program_id']!==$owner['id']) $this->missing();
        if (!is_bool($input['keep']??null)) VLProgramData::invalid();
        if ($input['keep']) {
            $this->query('INSERT OR IGNORE INTO training_program_memory(example_id,reviewed_at) VALUES(?,?)',[$example['id'],$this->now]);
        } else {
            $this->invalidateExample($example['id']);
            $this->query('DELETE FROM training_program_memory WHERE example_id=?',[$example['id']]);
        }
        return ['kept'=>$input['keep']];
    }

    private function invalidateExample(string $example): void {
        $row=$this->row(<<<'SQL'
SELECT d.id,d.examples FROM training_revision_drafts d
JOIN training_program_versions v ON v.program_id=d.program_id
JOIN training_program_examples e ON e.version_id=v.id WHERE e.id=?
SQL,[$example]);
        if ($row && in_array($example,self::decode($row['examples']),true)) {
            $this->query('DELETE FROM training_revision_drafts WHERE id=?',[$row['id']]);
        }
    }

    private function draft(string $program): ?array {
        return $this->row('SELECT * FROM training_revision_drafts WHERE program_id=?',[$program]);
    }

    private function draftFor(array $input): array {
        $program=$this->owner($input['program_id']??null);
        $draft=$this->draft($program['id']);
        if (!$draft || $draft['id']!==($input['draft_id']??null) || $draft['base_version_id']!==$this->active($program['id'])['id']) {
            vl_fail('draft_changed','Refresh the routine and prepare a draft from its current revision.',409);
        }
        return [$program,$draft];
    }

    private function stageRevision(array $input): array {
        $program=$this->owner($input['program_id']??null);
        $base=$this->active($program['id']);
        $id=vl_reference($input['draft_id']??null);
        $previous=$this->draft($program['id']);
        if ($base['id']!==($input['base_version_id']??null)) vl_fail('draft_changed','Reload the current routine before preparing a draft.',409);
        $model=$input['model']??null;
        VLProgramData::model($program['kind'],$base['channel'],$model);
        $ids=VLProgramData::list($input['examples']??null,1,100);
        foreach ($ids as $example) VLProgramData::token($example,'/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D');
        if (count(array_unique($ids))!==count($ids)) VLProgramData::invalid();
        $modelJson=self::encode($model);
        $exampleJson=self::encode($ids);
        if ($previous && $previous['id']===$id) {
            if ($previous['model']!==$modelJson || $previous['examples']!==$exampleJson) vl_fail('draft_changed','Prepare a new draft for changed examples.',409);
            return ['draft_id'=>$id];
        }
        if (($previous['id']??null)!==($input['replace_draft_id']??null)) vl_fail('draft_changed','Refresh the current draft before replacing it.',409);

        $baseline=self::decode($base['model']);
        $modelHeader=$model;$baseHeader=$baseline;
        unset($modelHeader['model_id'],$modelHeader['training'],$baseHeader['model_id'],$baseHeader['training']);
        if ($baseHeader!=$modelHeader || $model['model_id']===$baseline['model_id']) VLProgramData::invalid();
        $members=array_column($model['training'],null,'sample_id');
        foreach ($baseline['training'] as $template) {
            $key=$template['sample_id'];
            if (($members[$key]??null)!=$template) VLProgramData::invalid();
            unset($members[$key]);
        }
        if (count($members)!==count($ids)) VLProgramData::invalid();
        $movements=array_column(self::decode($base['steps']),'label');
        foreach ($ids as $example) {
            $row=$this->row(<<<'SQL'
SELECT e.label,v.channel FROM training_program_memory m JOIN training_program_examples e ON e.id=m.example_id
JOIN training_program_versions v ON v.id=e.version_id WHERE e.id=? AND v.program_id=?
SQL,[$example,$program['id']]);
            if (!$row || !isset($members[$example]) || $members[$example]['label']!==$row['label'] || !in_array($row['label'],$movements,true) || $row['channel']!==$base['channel']
                || ($program['kind']==='hand'&&$members[$example]['hand']!==$base['channel'])) {
                vl_fail('unreviewed_example','Keep and select reviewed examples for this routine and channel.',409);
            }
        }
        if ($previous) $this->query('DELETE FROM training_revision_drafts WHERE id=?',[$previous['id']]);
        $this->query('INSERT INTO training_revision_drafts (id,program_id,base_version_id,model,examples,created_at) VALUES(?,?,?,?,?,?)',
            [$id,$program['id'],$base['id'],$modelJson,$exampleJson,$this->now]);
        return ['draft_id'=>$id];
    }

    private function pairedTake(array $input): array {
        [$program,$draft]=$this->draftFor($input);
        $baseline=$this->active($program['id']);
        $model=self::decode($draft['model']);
        $id=vl_reference($input['take_id']??null);
        $geometry=$input['geometry']??null;
        $pattern=$program['kind']==='hand'?'/^hand-v1-[a-f0-9]{16}-\d+$/D':'/^fnv1a64-[a-f0-9]{16}$/D';
        VLProgramData::token($geometry,$pattern);
        if (in_array($geometry,array_column($model['training'],$program['kind']==='hand'?'geometry_fingerprint':'geometry'),true)) {
            vl_fail('used_for_teaching','Record a fresh test take. This motion was used for teaching.',409);
        }
        $label=$input['label']??null;
        $expected=$input['expected']??null;
        if (!is_int($expected) || $expected<0 || $expected>30 ||
            ($label===null ? $expected!==0 : $expected<1||!in_array($label,array_column(self::decode($baseline['steps']),'label'),true))) VLProgramData::invalid();
        $counts=[];
        foreach (['current','candidate'] as $key) {
            $value=$input[$key]??null;
            VLProgramData::fields($value,['detected','wrong']);
            foreach (['detected','wrong'] as $metric) {
                if (!is_int($value[$metric]) || $value[$metric]<0 || $value[$metric]>500) VLProgramData::invalid();
                $counts[]=$value[$metric];
            }
            if ($value['detected']+$value['wrong']>500 || ($label===null && $value['wrong']!==0)) VLProgramData::invalid();
        }
        $existing=$this->row('SELECT * FROM training_revision_trials WHERE id=? OR (draft_id=? AND geometry=?)',[$id,$draft['id'],$geometry]);
        if ($existing) {
            $prior=array_map('intval',[$existing['current_detected'],$existing['current_wrong'],$existing['candidate_detected'],$existing['candidate_wrong']]);
            if ($existing['id']!==$id || $existing['draft_id']!==$draft['id'] || $existing['geometry']!==$geometry || $existing['label']!==$label ||
                (int)$existing['expected']!==$expected || $counts!==$prior) vl_fail('duplicate_take','Record a different fresh take for this draft.',409);
        } else {
            $this->query('INSERT INTO training_revision_trials VALUES(?,?,?,?,?,?,?,?,?,?)',[$id,$draft['id'],$geometry,$label,$expected,...$counts,$this->now]);
        }
        return ['comparison'=>$this->comparison($draft)];
    }

    private function comparison(array $draft): array {
        $trials=$this->query(<<<'SQL'
SELECT label,COUNT(*) AS takes,SUM(expected) AS expected,
  SUM(MAX(expected-current_detected,0)) AS current_missed,SUM(MAX(current_detected-expected,0)) AS current_extra,SUM(current_wrong) AS current_wrong,
  SUM(MAX(expected-candidate_detected,0)) AS candidate_missed,SUM(MAX(candidate_detected-expected,0)) AS candidate_extra,SUM(candidate_wrong) AS candidate_wrong
FROM training_revision_trials WHERE draft_id=? GROUP BY label ORDER BY label IS NULL,label
SQL,[$draft['id']])->fetchAll();
        $ids=self::decode($draft['examples']);
        $labels=[];
        foreach (self::decode($draft['model'])['training'] as $row) {
            if(in_array($row['sample_id'],$ids,true))$labels[]=$row['label'];
        }
        return ['rows'=>$trials,'remaining'=>array_values(array_diff(array_unique($labels),array_column($trials,'label')))];
    }

    private function revisionState(mixed $id): array {
        $program=$this->owner($id);
        $base=$this->active($program['id']);
        $draft=$this->draft($program['id']);
        $versions=$this->query('SELECT id,revision,name FROM training_program_versions WHERE program_id=? ORDER BY revision DESC',[$program['id']])->fetchAll();
        $published=$this->row('SELECT report FROM training_revision_reports WHERE version_id=?',[$base['id']]);
        return ['active_id'=>$base['id'],'versions'=>$versions,'published'=>$published?self::decode($published['report']):null,
            'draft'=>$draft?['id'=>$draft['id'],'base_version_id'=>$draft['base_version_id'],'examples'=>self::decode($draft['examples']),
                'comparison'=>$this->comparison($draft)]:null];
    }

    private function publishRevision(array $input): array {
        $program=$this->owner($input['program_id']??null);
        $id=vl_reference($input['draft_id']??null);
        $published=$this->row(<<<'SQL'
SELECT r.version_id FROM training_revision_reports r JOIN training_program_versions v ON v.id=r.version_id
WHERE r.version_id=? AND v.program_id=?
SQL,[$id,$program['id']]);
        if ($published) return ['program'=>$this->card($this->version($id))];
        [, $draft]=$this->draftFor($input);
        $comparison=$this->comparison($draft);
        if ($comparison['remaining']) vl_fail('validation_required','Compare a fresh take for each movement receiving new teaching before publishing.',409);
        $base=$this->active($program['id']);
        $new=$this->insertRevision($program['id'],$id,$base['name'],$base['channel'],$base['steps'],$draft['model']);
        $this->query('INSERT INTO training_revision_reports(version_id,base_version_id,report) VALUES(?,?,?)',[$id,$base['id'],
            self::encode($comparison+['base_revision'=>(int)$base['revision']])]);
        $this->query('DELETE FROM training_revision_drafts WHERE id=?',[$id]);
        return ['program'=>$new];
    }

    private function chooseRevision(array $input): array {
        $program=$this->owner($input['program_id']??null);
        $chosen=$this->row('SELECT id FROM training_program_versions WHERE id=? AND program_id=?',[vl_reference($input['version_id']??null),$program['id']]);
        if (!$chosen) $this->missing();
        $active=$this->active($program['id'])['id'];
        if ($active!==$chosen['id'] && $active!==($input['base_version_id']??null)) vl_fail('program_changed','Refresh the current published revision before switching.',409);
        $this->setActive($program['id'],$chosen['id']);
        return ['program'=>$this->card($this->version($chosen['id']))];
    }
}
