<?php
declare(strict_types=1);

// Install this file outside public_html. It is also loaded by the offline CLI tests.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

const MIN_RECORDS = 1000;
const MIN_RETAINED = 0.90;
const MAX_ROLLBACK_MS = 6 * 3600 * 1000;
const REFRESH_INTERVAL = 2 * 3600;
const GP_DIRECTORY_URL = 'https://celestrak.org/NORAD/elements/jsonDir.php';
const ACTIVE_CSV_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=csv';
const ORBIT_FIELDS = [
    'MEAN_MOTION', 'INCLINATION', 'ECCENTRICITY', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER',
    'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT',
];

function epochMillis(string $value): int
{
    if (!preg_match('/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?Z?$/D', $value, $parts)) {
        throw new RuntimeException('Malformed orbit epoch.');
    }
    $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s', $parts[1], new DateTimeZone('UTC'));
    if (!$date || $date->format('Y-m-d\TH:i:s') !== $parts[1]) {
        throw new RuntimeException('Invalid orbit date.');
    }
    return $date->getTimestamp() * 1000 + (int) substr(($parts[2] ?? '') . '000', 0, 3);
}

/** @return array{count:int,epoch:int} */
function inspectCatalog(string $csv, ?array $previous = null): array
{
    $lines = explode("\n", trim($csv));
    $header = str_getcsv(trim(array_shift($lines)), ',', '"', '');
    $required = array_merge(['OBJECT_NAME', 'OBJECT_ID', 'NORAD_CAT_ID', 'EPOCH'], ORBIT_FIELDS);
    if ($header[0] !== 'OBJECT_NAME' || array_diff($required, $header) || count(array_unique($header)) !== count($header)) {
        throw new RuntimeException('Unrecognized catalog columns.');
    }
    $epochs = [];
    foreach ($lines as $line) {
        if (trim($line) === '') continue;
        $values = str_getcsv(trim($line), ',', '"', '');
        if (count($values) !== count($header)) throw new RuntimeException('Incomplete orbital record.');
        $row = array_combine($header, $values);
        $id = (int) $row['NORAD_CAT_ID'];
        if (!ctype_digit($row['NORAD_CAT_ID']) || $id <= 0 || $id > 9007199254740991 || isset($epochs[$id]) || trim($row['OBJECT_NAME']) === '') {
            throw new RuntimeException('Invalid satellite name or duplicate or invalid ID.');
        }
        foreach (ORBIT_FIELDS as $field) {
            if (!is_numeric($row[$field]) || !is_finite((float) $row[$field])) {
                throw new RuntimeException('Invalid value for ' . $field . '.');
            }
        }
        if ($row['MEAN_MOTION'] <= 0 || $row['ECCENTRICITY'] < 0 || $row['ECCENTRICITY'] >= 1 ||
            $row['INCLINATION'] < 0 || $row['INCLINATION'] > 180) {
            throw new RuntimeException('Invalid orbital elements.');
        }
        $epochs[$id] = epochMillis($row['EPOCH']);
    }
    $count = count($epochs);
    if ($count < MIN_RECORDS || ($previous && $count < $previous['count'] * MIN_RETAINED)) {
        throw new RuntimeException('Truncated catalog.');
    }
    sort($epochs, SORT_NUMERIC);
    $epoch = $epochs[intdiv($count, 2)];
    if ($previous && $epoch < $previous['epoch'] - MAX_ROLLBACK_MS) {
        throw new RuntimeException('Catalog is older than the published copy.');
    }
    return compact('count', 'epoch');
}

function publishFile(string $target, string $contents, int $mode): void
{
    $temporary = tempnam(dirname($target), 'catalog-');
    if (!$temporary) throw new RuntimeException('Unable to create catalog file.');
    try {
        if (file_put_contents($temporary, $contents) !== strlen($contents) ||
            !chmod($temporary, $mode) || !rename($temporary, $target)) {
            throw new RuntimeException('Could not publish ' . basename($target));
        }
    } finally {
        if (is_file($temporary)) unlink($temporary);
    }
}

function fetchCelesTrak(string $url): array
{
    if (!function_exists('curl_init')) throw new RuntimeException('Enable PHP cURL for the scheduled job.');
    $client = curl_init($url);
    curl_setopt_array($client, [
        CURLOPT_CONNECTTIMEOUT => 12, CURLOPT_TIMEOUT => 60,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_RETURNTRANSFER => true,
        CURLOPT_ENCODING => '', CURLOPT_USERAGENT => 'NoradTrack/4 catalog updater',
    ]);
    $body = curl_exec($client);
    return [curl_getinfo($client, CURLINFO_RESPONSE_CODE), $body, curl_error($client)];
}

function requestCatalogData(callable $download, string $url, string $hold, int $now): string
{
    [$status, $body, $error] = $download($url);
    if ($status !== 0 && $status !== 200) {
        $source = $url === GP_DIRECTORY_URL ? 'GP directory' : 'active CSV';
        $failure = gmdate('c', $now) . " CelesTrak HTTP $status ($source)";

        // Keep the provider's explanation private and bounded, even for HTML error pages.
        $message = is_string($body) && $body !== '' ? $body : $error;
        $text = strip_tags(html_entity_decode(substr($message, 0, 8192), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        $reason = trim(preg_replace('/[\x00-\x20\x7f]+/', ' ', $text));
        publishFile($hold, $failure . "\n" . substr($reason, 0, 800) . "\n", 0600);
        throw new RuntimeException($failure . '. Review catalog-review.txt before resuming.');
    }
    if ($status !== 200 || !is_string($body)) {
        throw new RuntimeException('Incomplete transfer. Will retry the update check in two hours. ' . $error);
    }
    return $body;
}

function gpUpdatedAt(string $json): int
{
    $entries = json_decode($json, true);
    if (!is_array($entries)) throw new RuntimeException('Cannot read GP update time from the directory.');

    foreach ($entries as $entry) {
        if (($entry['FILE_NAME'] ?? '') !== 'gp-data.csv') continue;
        $stamp = $entry['FILE_MTIME'] ?? null;
        if (!is_string($stamp) || !preg_match('/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC$/D', $stamp)) break;

        $date = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s T', $stamp);
        if ($date && $date->format('Y-m-d H:i:s T') === $stamp) return $date->getTimestamp();
        break;
    }
    throw new RuntimeException('Missing or invalid CelesTrak GP update time.');
}

// A Git deployment can replace the public CSV with the build's older seed.
// Reconcile the two copies locally, even during the download cooldown or a hold.
function recoverCatalog(string $target, string $saved): void
{
    if (!is_file($saved)) return;
    $backup = (string) file_get_contents($saved);
    if (is_file($target)) {
        $current = (string) file_get_contents($target);
        if ($current === $backup) return;
    }
    $previous = inspectCatalog($backup);
    if (isset($current)) {
        try {
            $public = inspectCatalog($current);
        } catch (RuntimeException $invalidCatalog) {
            $public = null;
        }
        if ($public && $public['epoch'] >= $previous['epoch'] &&
            $public['count'] >= $previous['count'] * MIN_RETAINED) {
            publishFile($saved, $current, 0600);
            return;
        }
    }
    publishFile($target, $backup, 0644);
}

function refreshCatalog(string $directory, string $private, int $now, callable $download): string
{
    $target = $directory . '/active.csv';
    $saved = $private . '/catalog-latest.csv';
    $hold = $private . '/catalog-review.txt';
    $versionFile = $private . '/catalog-gp.time';
    $lock = fopen($private . '/catalog-refresh.time', 'c+');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) throw new RuntimeException('Could not lock catalog refresh.');
    try {
        recoverCatalog($target, $saved);
        if (is_file($hold)) throw new RuntimeException('Review catalog-review.txt before resuming.');
        $lastCheck = (int) trim(stream_get_contents($lock));
        if ($now - $lastCheck < REFRESH_INTERVAL) return 'Refresh not due.';
        $previous = is_file($target) ? inspectCatalog((string) file_get_contents($target)) : null;

        // Older installations recorded only the time of their last CSV request.
        if (!is_file($versionFile)) publishFile($versionFile, (string) $lastCheck, 0600);
        $lastVersion = trim((string) file_get_contents($versionFile));
        if (!ctype_digit($lastVersion)) throw new RuntimeException('Invalid catalog-gp.time.');

        // Persist the attempt before sending the request, even when the connection fails.
        if (!rewind($lock) || !ftruncate($lock, 0) || fwrite($lock, (string) $now) !== strlen((string) $now) || !fflush($lock)) {
            throw new RuntimeException('Could not record catalog attempt.');
        }

        $listing = requestCatalogData($download, GP_DIRECTORY_URL, $hold, $now);
        $version = gpUpdatedAt($listing);
        if ($version > $now) throw new RuntimeException('CelesTrak GP update time is in the future.');
        if ($version <= (int) $lastVersion) return 'No new CelesTrak GP data.';

        // A second request for the same release can trigger a 403, even after two hours.
        publishFile($versionFile, (string) $version, 0600);
        $body = requestCatalogData($download, ACTIVE_CSV_URL, $hold, $now);
        $stamp = inspectCatalog($body, $previous);

        publishFile($saved, $body, 0600);
        publishFile($target, $body, 0644);
        $success = ['updatedAt' => gmdate('c', $now)] + $stamp;
        publishFile($private . '/catalog-success.json', json_encode($success, JSON_THROW_ON_ERROR) . "\n", 0600);
        return $success['updatedAt'] . ' Updated ' . $stamp['count'] . ' records.';
    } finally {
        fclose($lock);
    }
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    try {
        $directory = realpath($argv[1] ?? (__DIR__ . '/public_html/data'));
        if (!$directory || !is_dir($directory) || !is_writable($directory)) {
            throw new RuntimeException('Expected a writable data directory as the first argument.');
        }
        echo refreshCatalog($directory, __DIR__, time(), 'fetchCelesTrak') . PHP_EOL;
    } catch (Throwable $error) {
        // Keep errors visible in cron dashboards that only show standard output.
        echo 'Catalog update failed. ' . $error->getMessage() . PHP_EOL;
        exit(1);
    }
}
