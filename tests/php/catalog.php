<?php
declare(strict_types=1);

require __DIR__ . '/../../hosting/update-catalog.php';

function check(bool $condition, string $label): void
{
    if (!$condition) throw new RuntimeException('Failed ' . $label);
}

function rejects(callable $operation, string $reason): void
{
    try {
        $operation();
    } catch (RuntimeException $error) {
        check(strpos($error->getMessage(), $reason) !== false, $error->getMessage());
        return;
    }
    throw new RuntimeException('Expected rejection for ' . $reason);
}

function fixture(int $count): string
{
    [$header, $row] = explode("\n", trim(file_get_contents(__DIR__ . '/../fixtures/denver.csv')));
    $rows = [$header];
    for ($i = 0; $i < $count; $i++) $rows[] = str_replace('48274', (string) (100000 + $i), $row);
    return implode("\r\n", $rows);
}

function gpDirectory(int $updatedAt): array
{
    $entry = ['FILE_NAME' => 'gp-data.csv', 'FILE_MTIME' => gmdate('Y-m-d H:i:s', $updatedAt) . ' UTC'];
    return [200, json_encode([$entry], JSON_THROW_ON_ERROR)];
}

// Each run must make exactly the listed requests, in order, including on failure.
function runRefresh(string $directory, int $now, array $responses): string
{
    $download = function (string $url) use (&$responses): array {
        check(array_key_first($responses) === $url, 'unexpected request to ' . $url);
        [$status, $body] = array_shift($responses);
        return [$status, $body, $body === false ? 'fixture transfer error' : ''];
    };
    try {
        return refreshCatalog($directory, $directory, $now, $download);
    } finally {
        check(!$responses, 'missing request to ' . array_key_first($responses));
    }
}

$epoch = epochMillis('2026-12-19T06:16:59.164896');
$cases = json_decode(file_get_contents(__DIR__ . '/../fixtures/catalog-limits.json'), true, 512, JSON_THROW_ON_ERROR);
foreach ($cases as $case) {
    $previous = ['count' => $case['previous'], 'epoch' => $epoch - $case['hours'] * 3600000];
    $accept = fn() => inspectCatalog(fixture($case['count']), $previous);
    if ($case['accepted']) check($accept()['epoch'] === $epoch, 'median');
    else rejects($accept, $case['hours'] === -7 ? 'older' : 'Truncated');
}
$valid = fixture(1200);
foreach ([
    ['100001', '100000', 'duplicate'],
    ['2026-12-19', '2026-02-30', 'date'],
    ['.0005354', '1', 'elements'],
    ['.11909E-3', '1e999', 'BSTAR'],
    ['MEAN_MOTION_DDOT', 'UNKNOWN', 'columns'],
] as [$before, $after, $failure]) {
    rejects(fn() => inspectCatalog(str_replace($before, $after, $valid)), $failure);
}

foreach ([
    'bad JSON',
    '[]',
    '[{"FILE_NAME":"other.csv","FILE_MTIME":"2026-12-22 00:00:00 UTC"}]',
    '[{"FILE_NAME":"gp-data.csv","FILE_MTIME":"2026-02-30 00:00:00 UTC"}]',
    '[{"FILE_NAME":"gp-data.csv","FILE_MTIME":"2026-12-22 00:00:00 PST"}]',
] as $invalid) {
    rejects(fn() => gpUpdatedAt($invalid), 'GP update time');
}

$directory = __DIR__ . '/noradtrack-' . bin2hex(random_bytes(6));
mkdir($directory);
try {
    $saved = $directory . '/catalog-latest.csv';
    $target = $directory . '/active.csv';
    $hold = $directory . '/catalog-review.txt';
    $receipt = $directory . '/catalog-success.json';
    $start = 1800000000;
    $time = fn(int $slot) => $start + $slot * 7200;
    $run = fn(int $slot, array $responses = []) => runRefresh($directory, $time($slot), $responses);
    $release = fn(int $slot) => gpDirectory($time($slot) - 60);

    // On upgrade the old timestamp is the only evidence of the previous download.
    file_put_contents($directory . '/catalog-refresh.time', (string) $time(-1));
    $run(0, [GP_DIRECTORY_URL => $release(-1)]);
    rejects(fn() => $run(1, [GP_DIRECTORY_URL => [0, false]]), 'retry');
    check($run(1) === 'Refresh not due.', 'cooldown after transport failure');
    $run(2, [GP_DIRECTORY_URL => $release(1), ACTIVE_CSV_URL => [200, $valid]]);
    check(file_get_contents($saved) === $valid, 'private catalog copy');

    file_put_contents($target, str_replace('2026-12-19', '2026-12-18', $valid));
    $run(2);
    check(file_get_contents($target) === $valid, 'restore after Git deployment during cooldown');
    unlink($target);
    $run(2);
    check(file_get_contents($target) === $valid, 'restore missing file during cooldown');
    $stamp = file_get_contents($receipt);
    check(json_decode($stamp, true)['updatedAt'] === gmdate('c', $time(2)), 'success time');

    $run(3, [GP_DIRECTORY_URL => $release(1)]);
    check($run(3) === 'Refresh not due.', 'cooldown after unchanged release');
    $run(4, [GP_DIRECTORY_URL => $release(0)]);
    rejects(fn() => $run(5, [GP_DIRECTORY_URL => [200, 'invalid']]), 'GP update time');
    rejects(fn() => $run(6, [GP_DIRECTORY_URL => $release(7)]), 'future');
    rejects(fn() => $run(7, [GP_DIRECTORY_URL => $release(7), ACTIVE_CSV_URL => [200, fixture(1000)]]), 'Truncated');
    $run(8, [GP_DIRECTORY_URL => $release(7)]);
    $older = str_replace('2026-12-19', '2026-12-18', $valid);
    rejects(fn() => $run(9, [GP_DIRECTORY_URL => $release(9), ACTIVE_CSV_URL => [200, $older]]), 'older');

    $denied = [403, "<p>GP data has not updated\n since your last download.</p>"];
    rejects(fn() => $run(10, [GP_DIRECTORY_URL => $release(10), ACTIVE_CSV_URL => $denied]), 'HTTP 403');
    $review = file_get_contents($hold);
    check(strpos($review, 'active CSV') !== false, '403 source');
    check(strpos($review, 'GP data has not updated since your last download.') !== false, '403 explanation');
    file_put_contents($target, 'corrupt seed');
    rejects(fn() => $run(11), 'Review');
    check(file_get_contents($target) === $valid, 'preserved catalog');
    check(file_get_contents($receipt) === $stamp, 'preserved success time');
    check(file_get_contents($hold) === $review, 'preserved provider explanation');

    unlink($hold);
    $run(11, [GP_DIRECTORY_URL => $release(10)]);
    rejects(fn() => $run(12, [GP_DIRECTORY_URL => [403, str_repeat('x', 2000)]]), 'HTTP 403');
    check(strpos(file_get_contents($hold), 'GP directory') !== false && filesize($hold) < 1000, 'bounded directory error');
    rejects(fn() => $run(13), 'Review');
    unlink($hold);
    rejects(fn() => $run(13, [GP_DIRECTORY_URL => $release(13), ACTIVE_CSV_URL => [503, false]]), 'HTTP 503');

    $newer = str_replace('2026-12-19', '2026-12-20', $valid);
    file_put_contents($target, $newer);
    rejects(fn() => $run(14), 'Review');
    check(file_get_contents($saved) === $newer && file_get_contents($target) === $newer, 'keep a newer public catalog');

    unlink($hold);
    rejects(fn() => $run(14, [GP_DIRECTORY_URL => $release(14), ACTIVE_CSV_URL => [200, false]]), 'Incomplete');
    $run(15, [GP_DIRECTORY_URL => $release(14)]);
    check(file_get_contents($receipt) === $stamp, 'no success after incomplete download');
    $run(16, [GP_DIRECTORY_URL => $release(16), ACTIVE_CSV_URL => [200, $newer]]);
    check(json_decode(file_get_contents($receipt), true)['updatedAt'] === gmdate('c', $time(16)), 'new release after hold');

    echo "Catalog validation, GP update checks, provider holds and recovery passed.\n";
} finally {
    foreach (glob($directory . '/*') as $file) unlink($file);
    rmdir($directory);
}
