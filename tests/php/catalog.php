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
$directory = __DIR__ . '/noradtrack-' . bin2hex(random_bytes(6));
mkdir($directory);
try {
    $start = 1800000000;
    $attempts = 0;
    /** @param string|false $body */
    $run = function (int $slot, int $status, $body) use ($directory, $start, &$attempts): string {
        return refreshCatalog($directory, $directory, $start + $slot * 7200, function () use ($status, $body, &$attempts) {
            $attempts++;
            return [$status, $body, 'fixture'];
        });
    };
    rejects(fn() => $run(0, 0, false), 'retry');
    $run(0, 200, $valid);
    check($attempts === 1, 'cooldown after transport failure');
    $run(1, 200, $valid);
    $saved = $directory . '/catalog-latest.csv';
    $target = $directory . '/active.csv';
    check(file_get_contents($saved) === $valid, 'private catalog copy');
    file_put_contents($target, str_replace('2026-12-19', '2026-12-18', $valid));
    $run(1, 200, false);
    check(file_get_contents($target) === $valid && $attempts === 2, 'restore after Git deployment during cooldown');
    unlink($target);
    $run(1, 200, false);
    check(file_get_contents($target) === $valid && $attempts === 2, 'restore missing file during cooldown');
    $stamp = file_get_contents($directory . '/catalog-success.json');
    check(json_decode($stamp, true)['updatedAt'] === gmdate('c', $start + 7200), 'success time');
    rejects(fn() => $run(2, 200, fixture(1000)), 'Truncated');
    rejects(fn() => $run(3, 200, str_replace('2026-12-19', '2026-12-18', $valid)), 'older');
    rejects(fn() => $run(4, 503, false), 'HTTP 503');
    file_put_contents($target, 'corrupt seed');
    rejects(fn() => $run(5, 200, $valid), 'Review');
    check($attempts === 5, 'provider hold');
    check(file_get_contents($directory . '/active.csv') === $valid, 'preserved catalog');
    check(file_get_contents($directory . '/catalog-success.json') === $stamp, 'preserved success time');
    $newer = str_replace('2026-12-19', '2026-12-20', $valid);
    file_put_contents($target, $newer);
    rejects(fn() => $run(5, 200, false), 'Review');
    check(file_get_contents($saved) === $newer && file_get_contents($target) === $newer, 'keep a newer public catalog');
    check($attempts === 5, 'local recovery does not contact the provider');
    echo "Catalog validation, atomic publishing, cooldown and recovery passed.\n";
} finally {
    foreach (glob($directory . '/*') as $file) unlink($file);
    rmdir($directory);
}
