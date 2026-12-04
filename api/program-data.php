<?php
declare(strict_types=1);

/** Validate the portable model and pose data before storing an account submission. */
final class VLProgramData {
    public static function fields(mixed $value, array $fields): void {
        if (!is_array($value) || count($value) !== count($fields) || array_diff($fields, array_keys($value))) self::invalid();
    }

    public static function invalid(): never {
        vl_fail('invalid_program_data', 'The routine or motion data is incomplete or incompatible.');
    }

    public static function list(mixed $value, int $min, int $max): array {
        if (!is_array($value) || !array_is_list($value) || count($value) < $min || count($value) > $max) self::invalid();
        return $value;
    }

    public static function number(mixed $value, float $min, float $max): void {
        if ((!is_float($value) && !is_int($value)) || !is_finite((float)$value) || $value < $min || $value > $max) self::invalid();
    }

    public static function token(mixed $value, string $pattern = '/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/D'): void {
        if (!is_string($value) || !preg_match($pattern, $value)) self::invalid();
    }

    public static function channel(string $kind, mixed $channel): ?string {
        if ($kind === 'hand' ? !in_array($channel, ['left', 'right', 'both'], true) : $kind !== 'body' || $channel !== null) self::invalid();
        return $channel;
    }

    private static function extractor(mixed $value, bool $body): void {
        $required = ['name','version','model','adapter'];
        if ($body && is_array($value) && isset($value['hands'])) {
            self::extractor($value['hands'], false);
            $required[] = 'hands';
        }
        self::fields($value, $required);
        foreach (['name','version','model','adapter'] as $key) {
            if ($body) self::token($value[$key], '~^[A-Za-z0-9_.:+/-]{1,160}$~D');
            else vl_text($value[$key], 160, 'extractor name');
        }
    }

    public static function model(string $kind, ?string $channel, mixed $model): array {
        $hand = $kind === 'hand';
        $fields = ['contract','model_id','source','extractor','labels','training'];
        self::fields($model, array_merge($fields, $hand ? ['profile_id','created_at','threshold','margin','feature_version'] : ['algorithm','settings']));
        if ($model['source'] !== 'camera') self::invalid();
        self::extractor($model['extractor'], !$hand);
        self::token($model['model_id'], $hand ? '/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/D' : '/^custom-body-fnv1a64-[a-f0-9]{16}$/D');
        if ($hand) {
            if ($model['contract'] !== 'pinch.hand-training.recognizer.v1' || $model['feature_version'] !== 'hand-local-shape-path-roll-dtw-v1') self::invalid();
            self::token($model['profile_id']);
            self::token($model['created_at'], '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/D');
            $settings = $model;
        } else {
            if ($model['contract'] !== 'pinch.body.custom-recognizer.v1' || $model['algorithm'] !== 'pose33-custom-shape-path-dtw-v1') self::invalid();
            $settings = $model['settings'];
            self::fields($settings, ['threshold','margin','frames']);
            if ($settings['frames'] !== 32) self::invalid();
        }
        self::number($settings['threshold'], .5, .99);
        self::number($settings['margin'], 0, .3);
        $labels = [];
        $ids = [];
        $geometry = [];
        foreach (self::list($model['training'], 1, 100) as $template) {
            self::fields($template, $hand ? ['sample_id','label','control_id','hand','fingerprint','geometry_fingerprint','features'] : ['sample_id','label','fingerprint','geometry','features']);
            self::token($template['sample_id']);
            if (isset($ids[$template['sample_id']])) self::invalid();
            $ids[$template['sample_id']] = true;
            vl_text($template['label'], 80, 'movement name');
            $features = $template['features'];
            self::fields($features, $hand ? ['sides','duration_ms','frames'] : ['duration_ms','frames']);
            if ($hand) {
                self::token($template['control_id']);
                if (!in_array($template['hand'], ['left','right','both'], true)) self::invalid();
                $sides = $template['hand'] === 'both' ? ['left','right'] : [$template['hand']];
                if ($features['sides'] !== $sides) self::invalid();
                self::token($template['fingerprint'], '/^hand-v1-[a-f0-9]{16}-\d+$/D');
                self::token($template['geometry_fingerprint'], '/^hand-v1-[a-f0-9]{16}-\d+$/D');
                $width = 50 * count($sides);
            } else {
                self::token($template['fingerprint'], '/^fnv1a64-[a-f0-9]{16}$/D');
                self::token($template['geometry'], '/^fnv1a64-[a-f0-9]{16}$/D');
                if (isset($geometry[$template['geometry']])) self::invalid();
                $geometry[$template['geometry']] = true;
                $width = 29;
            }
            self::number($features['duration_ms'], $hand ? 1000 : 2000, $hand ? 8000 : 15000);
            foreach (self::list($features['frames'], 32, 32) as $frame) {
                $bound = $hand ? 512 : 100;
                foreach (self::list($frame, $width, $width) as $point) self::number($point, -$bound, $bound);
            }
            if (!$hand || $template['hand'] === $channel) $labels[] = $template['label'];
        }
        $all = array_values(array_unique(array_column($model['training'], 'label')));
        $declared = self::list($model['labels'], 1, 32);
        foreach ($declared as $label) vl_text($label, 80, 'movement name');
        sort($all, SORT_STRING);
        sort($declared, SORT_STRING);
        if ($all !== $declared) self::invalid();
        return array_values(array_unique($labels));
    }

    public static function steps(mixed $steps, array $labels): array {
        $result = [];
        $total = 0;
        foreach (self::list($steps, 1, 12) as $step) {
            self::fields($step, ['label','reps']);
            if (!in_array($step['label'], $labels, true) || !is_int($step['reps']) || $step['reps'] < 1 || $step['reps'] > 30) self::invalid();
            $total += $step['reps'];
            $result[] = ['label'=>$step['label'], 'reps'=>$step['reps']];
        }
        if ($total > 120) self::invalid();
        return $result;
    }

    public static function clip(mixed $clip, string $kind, ?string $channel, array $labels): array {
        self::fields($clip, ['id','label','origin','aspect','frames']);
        self::token($clip['id'], '/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D');
        if (!in_array($clip['label'], $labels, true) || !in_array($clip['origin'], ['workout','teaching'], true)) self::invalid();
        self::number($clip['aspect'], .25, 4);
        $hand = $kind === 'hand';
        $length = $hand ? ($channel === 'both' ? 42 : 21) : 33;
        $maxTime = $hand ? 8000 : 15000;
        $last = null;
        foreach (self::list($clip['frames'], 5, 380) as $frame) {
            self::fields($frame, ['t','points']);
            self::number($frame['t'], 0, $maxTime);
            if ($last === null ? (float)$frame['t'] !== 0.0 : $frame['t'] <= $last || $frame['t'] - $last > 250) self::invalid();
            $last = $frame['t'];
            foreach (self::list($frame['points'], $length, $length) as $point) {
                if (!$hand && $point === null) continue;
                $point = self::list($point, $hand ? 2 : 4, $hand ? 2 : 4);
                self::number($point[0], $hand ? 0 : -4, $hand ? 1 : 4);
                self::number($point[1], $hand ? 0 : -4, $hand ? 1 : 4);
                if (!$hand) {
                    self::number($point[2], 0, 1);
                    self::number($point[3], 0, 1);
                }
            }
        }
        if ($last < ($hand ? 1000 : 2000)) self::invalid();
        return ['id'=>$clip['id'], 'label'=>$clip['label'], 'origin'=>$clip['origin'], 'aspect'=>$clip['aspect'], 'frames'=>$clip['frames']];
    }
}
