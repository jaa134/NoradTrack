<?php
declare(strict_types=1);

// Run only in the publisher. The scheduled job remains the sole CelesTrak client.
require __DIR__ . '/update-catalog.php';

[, $target, $previous, $live] = $argv;
$seed = $best = (string) file_get_contents($target);
$stamp = inspectCatalog($best);
$header = strtok($seed, "\r\n");
$source = 'bundled snapshot';
foreach (['previous release' => $previous, 'live site' => $live] as $label => $path) {
    if (!is_file($path)) continue;
    $candidate = (string) file_get_contents($path);
    if ($candidate === $best) continue;
    try {
        if (strtok($candidate, "\r\n") !== $header) {
            throw new RuntimeException('Unexpected catalog columns.');
        }
        $next = inspectCatalog($candidate, $stamp);
        // Even a small rollback is unnecessary when we have both copies.
        if ($next['epoch'] < $stamp['epoch']) continue;
        $best = $candidate;
        $stamp = $next;
        $source = $label;
    } catch (RuntimeException $error) {
        echo "::warning::Ignoring catalog from $label. " . $error->getMessage() . PHP_EOL;
    }
}
if ($best !== $seed) publishFile($target, $best, 0644);
echo "Catalog from $source, " . $stamp['count'] . ' records, median ' .
    gmdate('c', intdiv($stamp['epoch'], 1000)) . PHP_EOL;
