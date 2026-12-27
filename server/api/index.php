<?php
/*
 * Yard Master leaderboard API.
 *
 *   GET  ?action=ping
 *   GET  ?action=board&level=<level id | overall>&period=<week | all>&player=<id>
 *   GET  ?action=replay&id=<score id>
 *   POST ?action=submit     (JSON body – see ym_submit)
 *   POST ?action=link_create { playerId }        → { code }
 *   POST ?action=link_use    { code, playerId }  → { playerId, name }
 */

declare(strict_types=1);
require __DIR__ . '/lib.php';

$action = $_GET['action'] ?? '';

try {
    switch ($action) {
        case 'ping':
            $version = (string) ym_db()->query('SELECT VERSION()')->fetchColumn();
            ym_json(['ok' => true, 'week' => ym_week(), 'today' => ym_today(), 'db' => $version, 'php' => PHP_VERSION]);
        case 'board':
            ym_board_action();
        case 'replay':
            ym_replay_action();
        case 'submit':
            ym_submit();
        case 'link_create':
            ym_link_create();
        case 'link_use':
            ym_link_use();
        default:
            ym_json(['ok' => false, 'error' => 'unknown_action'], 404);
    }
} catch (Throwable $e) {
    error_log('Yard Master API error: ' . $e->getMessage());
    ym_json(['ok' => false, 'error' => 'server_error'], 500);
}

function ym_valid_player(?string $id): ?string
{
    return ($id !== null && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id)) ? $id : null;
}

/** Level ids the server accepts: campaign levels, or today's / yesterday's Daily Yard. */
function ym_valid_level(string $id): bool
{
    if (isset(ym_levels()[$id])) {
        return true;
    }
    if (preg_match('/^daily-(\d{4}-\d{2}-\d{2})$/', $id, $m)) {
        $yesterday = (new DateTimeImmutable('yesterday', new DateTimeZone(YM_TZ)))->format('Y-m-d');
        return $m[1] === ym_today() || $m[1] === $yesterday;
    }
    return false;
}

function ym_board_action(): void // never returns: always ends the request
{
    $level = (string) ($_GET['level'] ?? '');
    $period = ($_GET['period'] ?? 'week') === 'all' ? 'all' : 'week';
    $player = ym_valid_player($_GET['player'] ?? null);
    $isDaily = strncmp($level, 'daily-', 6) === 0;
    if ($level !== 'overall' && !isset(ym_levels()[$level]) && !($isDaily && preg_match('/^daily-\d{4}-\d{2}-\d{2}$/', $level))) {
        ym_json(['ok' => false, 'error' => 'unknown_level'], 400);
    }
    ym_rate_limit('board', 240, 600);
    // A Daily Yard only exists for one day, so it has a single board.
    $week = ($period === 'week' && !$isDaily) ? ym_week() : null;
    $board = ym_board($level, $week, $player);
    ym_json(['ok' => true, 'level' => $level, 'period' => $isDaily ? 'day' : $period, 'week' => ym_week()] + $board);
}

function ym_replay_action(): void // never returns: always ends the request
{
    $id = (int) ($_GET['id'] ?? 0);
    $q = ym_db()->prepare('SELECT s.*, p.name FROM ym_scores s JOIN ym_players p ON p.player_id = s.player_id
                           WHERE s.id = ? AND s.hidden = 0 AND p.banned = 0');
    $q->execute([$id]);
    $r = $q->fetch();
    if (!$r) {
        ym_json(['ok' => false, 'error' => 'not_found'], 404);
    }
    ym_json([
        'ok' => true,
        'name' => $r['name'],
        'levelId' => $r['level_id'],
        'stars' => (int) $r['stars'],
        'totalMs' => (int) $r['total_ms'],
        'timeMs' => (int) $r['time_ms'],
        'shunts' => (int) $r['shunts'],
        'contacts' => (int) $r['contacts'],
        'fp' => (int) $r['fp'] === 1,
        'tp' => (int) $r['fp'] === 2,
        'replay' => json_decode($r['replay'], true),
    ]);
}

function ym_int(array $a, string $k, int $min, int $max): int
{
    $v = $a[$k] ?? null;
    if (!is_int($v) || $v < $min || $v > $max) {
        ym_json(['ok' => false, 'error' => 'bad_' . $k], 400);
    }
    return $v;
}

/**
 * Record a finished run. Keeps each player's best run per level per week.
 * Body: { playerId, name, levelId, stars, timeMs, shunts, contacts, steps, replay }
 */
function ym_submit(): void // never returns: always ends the request
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        ym_json(['ok' => false, 'error' => 'post_only'], 405);
    }
    $raw = file_get_contents('php://input', false, null, 0, YM_MAX_BODY + 1);
    if ($raw === false || strlen($raw) > YM_MAX_BODY) {
        ym_json(['ok' => false, 'error' => 'too_large'], 413);
    }
    $in = json_decode($raw, true);
    if (!is_array($in)) {
        ym_json(['ok' => false, 'error' => 'bad_json'], 400);
    }

    $player = ym_valid_player($in['playerId'] ?? null) ?? ym_json(['ok' => false, 'error' => 'bad_player'], 400);
    $name = ym_clean_name((string) ($in['name'] ?? '')) ?? ym_json(['ok' => false, 'error' => 'bad_name'], 400);
    $levelId = (string) ($in['levelId'] ?? '');
    if (!ym_valid_level($levelId)) {
        ym_json(['ok' => false, 'error' => 'bad_level'], 400);
    }
    $steps = ym_int($in, 'steps', 1, YM_MAX_STEPS);
    $timeMs = ym_int($in, 'timeMs', 0, YM_MAX_STEPS * 9);
    $shunts = ym_int($in, 'shunts', 0, 99);
    $contacts = ym_int($in, 'contacts', 0, 99);

    // Plausibility checks. The clock starts at the first pedal press, so it can't exceed the run length.
    if ($timeMs > $steps * YM_STEP_MS + 50) {
        ym_json(['ok' => false, 'error' => 'bad_time'], 400);
    }
    $level = ym_levels()[$levelId] ?? null;
    $minMs = $level['minTimeMs'] ?? 8000;
    if ($timeMs < $minMs) {
        ym_json(['ok' => false, 'error' => 'too_fast'], 400);
    }
    $totalMs = $timeMs + $contacts * YM_PENALTY_MS;
    // Campaign stars are worked out here; Daily Yard targets are generated in the game.
    $stars = $level ? ym_stars($level, $totalMs, $shunts, $contacts) : ym_int($in, 'stars', 1, 3);

    $replay = $in['replay'] ?? null;
    if (!is_array($replay) || ($replay['v'] ?? 0) !== 1 || ($replay['levelId'] ?? '') !== $levelId
        || ($replay['steps'] ?? -1) !== $steps || !is_array($replay['inputs'] ?? null) || !is_array($replay['checkpoints'] ?? null)
        || count($replay['checkpoints']) < intdiv($steps, 120)) {
        ym_json(['ok' => false, 'error' => 'bad_replay'], 400);
    }

    ym_rate_limit('submit', 30, 600);
    $db = ym_db();
    $now = ym_now();

    $q = $db->prepare('SELECT banned FROM ym_players WHERE player_id = ?');
    $q->execute([$player]);
    $existing = $q->fetch();
    if ($existing && (int) $existing['banned'] === 1) {
        ym_json(['ok' => false, 'error' => 'banned'], 403);
    }
    if ($existing) {
        $db->prepare('UPDATE ym_players SET name = ?, updated_at = ? WHERE player_id = ?')->execute([$name, $now, $player]);
    } else {
        $db->prepare('INSERT INTO ym_players (player_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
           ->execute([$player, $name, $now, $now]);
    }

    // Which view? The game tags the replay; the board shows an (FP) or (3P) badge.
    // The fp column holds 0 overhead, 1 first person, 2 third person.
    $view = $replay['view'] ?? null;
    $fp = $view === 'fpv' ? 1 : ($view === 'tpv' ? 2 : 0);

    // Keep the better of this run and any earlier one this week, in the same view.
    $week = ym_week();
    $q = $db->prepare('SELECT id, stars, total_ms, shunts FROM ym_scores WHERE player_id = ? AND level_id = ? AND week = ? AND fp = ?');
    $q->execute([$player, $levelId, $week, $fp]);
    $prev = $q->fetch();
    $better = !$prev
        || $stars > (int) $prev['stars']
        || ($stars === (int) $prev['stars'] && ($totalMs < (int) $prev['total_ms']
            || ($totalMs === (int) $prev['total_ms'] && $shunts < (int) $prev['shunts'])));
    $replayJson = json_encode($replay, JSON_UNESCAPED_SLASHES);
    if (!$prev) {
        $db->prepare('INSERT INTO ym_scores (player_id, level_id, week, stars, total_ms, time_ms, shunts, contacts, replay, fp, created_at, ip_hash)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
           ->execute([$player, $levelId, $week, $stars, $totalMs, $timeMs, $shunts, $contacts, $replayJson, $fp, $now, ym_ip_hash()]);
    } elseif ($better) {
        $db->prepare('UPDATE ym_scores SET stars = ?, total_ms = ?, time_ms = ?, shunts = ?, contacts = ?, replay = ?, fp = ?, created_at = ?, ip_hash = ?
                      WHERE id = ?')
           ->execute([$stars, $totalMs, $timeMs, $shunts, $contacts, $replayJson, $fp, $now, ym_ip_hash(), $prev['id']]);
    }

    $isDaily = strncmp($levelId, 'daily-', 6) === 0;
    $weekBoard = ym_board($levelId, $isDaily ? null : $week, $player, $fp);
    $allBoard = $isDaily ? $weekBoard : ym_board($levelId, null, $player, $fp);
    ym_json([
        'ok' => true,
        'improved' => $better,
        'stars' => $stars,
        'week' => ['pos' => $weekBoard['you']['pos'] ?? null, 'total' => $weekBoard['total'], 'best' => $weekBoard['you']],
        'all' => ['pos' => $allBoard['you']['pos'] ?? null, 'total' => $allBoard['total']],
    ]);
}

// ---- Linking devices ---------------------------------------------------------------
//
// A driver is a random id kept in the browser, so each browser starts as a new
// driver. To join them up, the device that has posted shows a short code, and
// the other device enters it: it takes on the same driver id, and any runs it
// had already posted are merged in (keeping the better run per board).

function ym_post_json(): array
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        ym_json(['ok' => false, 'error' => 'post_only'], 405);
    }
    $in = json_decode((string) file_get_contents('php://input', false, null, 0, 4096), true);
    return is_array($in) ? $in : ym_json(['ok' => false, 'error' => 'bad_json'], 400);
}

function ym_link_create(): void // never returns: always ends the request
{
    $in = ym_post_json();
    $player = ym_valid_player($in['playerId'] ?? null) ?? ym_json(['ok' => false, 'error' => 'bad_player'], 400);
    ym_rate_limit('link', 20, 600);
    $db = ym_db();
    $q = $db->prepare('SELECT banned FROM ym_players WHERE player_id = ?');
    $q->execute([$player]);
    $p = $q->fetch();
    if (!$p) {
        ym_json(['ok' => false, 'error' => 'no_scores'], 400);
    }
    if ((int) $p['banned'] === 1) {
        ym_json(['ok' => false, 'error' => 'banned'], 403);
    }
    $db->prepare('DELETE FROM ym_links WHERE expires_at < ? OR player_id = ?')->execute([time(), $player]);
    $code = '';
    for ($i = 0; $i < 8; $i++) {
        $code .= YM_CODE_CHARS[random_int(0, strlen(YM_CODE_CHARS) - 1)];
    }
    $db->prepare('INSERT INTO ym_links (code, player_id, expires_at) VALUES (?, ?, ?)')->execute([$code, $player, time() + YM_LINK_SECONDS]);
    ym_json(['ok' => true, 'code' => substr($code, 0, 4) . '-' . substr($code, 4), 'minutes' => intdiv(YM_LINK_SECONDS, 60)]);
}

function ym_link_use(): void // never returns: always ends the request
{
    $in = ym_post_json();
    ym_rate_limit('link_use', 20, 600);
    $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string) ($in['code'] ?? '')) ?? '');
    $old = ym_valid_player($in['playerId'] ?? null);
    $db = ym_db();
    $q = $db->prepare('SELECT player_id FROM ym_links WHERE code = ? AND expires_at >= ?');
    $q->execute([$code, time()]);
    $target = $q->fetchColumn();
    $link = false;
    if (is_string($target)) {
        $q = $db->prepare('SELECT player_id, name, banned FROM ym_players WHERE player_id = ?');
        $q->execute([$target]);
        $link = $q->fetch();
    }
    if (strlen($code) !== 8 || !$link) {
        ym_json(['ok' => false, 'error' => 'bad_code'], 400);
    }
    if ((int) $link['banned'] === 1) {
        ym_json(['ok' => false, 'error' => 'banned'], 403);
    }
    $target = $link['player_id'];
    $db->beginTransaction();
    $db->prepare('DELETE FROM ym_links WHERE code = ?')->execute([$code]);
    $merged = $old !== null && $old !== $target ? ym_merge_player($db, $old, $target) : 0;
    $db->commit();
    ym_json(['ok' => true, 'playerId' => $target, 'name' => $link['name'], 'merged' => $merged]);
}

/** Move $from's runs to $to, keeping the better run on each board; then remove $from. Returns runs moved. */
function ym_merge_player(PDO $db, string $from, string $to): int
{
    $q = $db->prepare('SELECT * FROM ym_scores WHERE player_id = ?');
    $q->execute([$from]);
    $find = $db->prepare('SELECT * FROM ym_scores WHERE player_id = ? AND level_id = ? AND week = ? AND fp = ?');
    $moved = 0;
    foreach ($q->fetchAll() as $r) {
        $find->execute([$to, $r['level_id'], $r['week'], $r['fp']]);
        $mine = $find->fetch();
        if (!$mine) {
            $db->prepare('UPDATE ym_scores SET player_id = ? WHERE id = ?')->execute([$to, $r['id']]);
            $moved++;
        } elseif (ym_cmp($r, $mine) < 0) {
            // The other device's run was better: it replaces this driver's run.
            $db->prepare('DELETE FROM ym_scores WHERE id = ?')->execute([$mine['id']]);
            $db->prepare('UPDATE ym_scores SET player_id = ? WHERE id = ?')->execute([$to, $r['id']]);
            $moved++;
        } else {
            $db->prepare('DELETE FROM ym_scores WHERE id = ?')->execute([$r['id']]);
        }
    }
    $db->prepare('DELETE FROM ym_players WHERE player_id = ?')->execute([$from]);
    $db->prepare('DELETE FROM ym_links WHERE player_id = ?')->execute([$from]);
    return $moved;
}
