<?php
declare(strict_types=1);

const PDF_LIMIT = 20 * 1024 * 1024;
const STORAGE = __DIR__ . '/data/';
const PHP_GUARD = "<?php exit; ?>\n";

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; worker-src 'self' blob: https://cdn.jsdelivr.net; connect-src 'self' https:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");

$LANG = (($_GET['lang'] ?? '') === 'en') ? 'en' : 'ta';

function T(string $ta, string $en): string
{
    global $LANG;
    return $LANG === 'en' ? $en : $ta;
}

function reply(array $body, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

function issue(string $message, int $status): never
{
    reply(['error' => $message], $status);
}

function readState(): array
{
    $path = STORAGE . 'library.php';
    if (!is_file($path)) {
        return ['admin' => null, 'labels' => [], 'numbers' => [], 'documents' => [], 'subsections' => [], 'sections' => [], 'hidden_topics' => [], 'hidden_sections' => []];
    }
    $data = file_get_contents($path);
    if ($data === false || !str_starts_with($data, PHP_GUARD)) {
        throw new RuntimeException('Library state is unavailable.');
    }
    return json_decode(substr($data, strlen(PHP_GUARD)), true, 512, JSON_THROW_ON_ERROR);
}

function updateState(callable $change): mixed
{
    $lock = fopen(STORAGE . 'write.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) {
        throw new RuntimeException('Library storage is not writable.');
    }

    $temp = null;
    try {
        $state = readState();
        $result = $change($state);
        $temp = STORAGE . '.write-' . bin2hex(random_bytes(12)) . '.php';
        $content = PHP_GUARD . json_encode($state, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        if (file_put_contents($temp, $content) !== strlen($content) || !rename($temp, STORAGE . 'library.php')) {
            throw new RuntimeException('Could not save the library.');
        }
        return $result;
    } finally {
        if ($temp !== null && is_file($temp)) {
            unlink($temp);
        }
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function assignTopicNumbers(array $topics, string $secPrefix, string $sectionId, array $numbers): array
{
    $childrenByParent = [];
    foreach ($topics as $idx => $topic) {
        $parentKey = $topic[2] ?? '';
        $childrenByParent[$parentKey][] = $idx;
    }

    $computed = [];
    $walk = static function (string $parentKey, string $prefix) use (&$walk, &$computed, $topics, $childrenByParent, $sectionId, $numbers): void {
        $indices = $childrenByParent[$parentKey] ?? [];
        $counter = 1;
        foreach ($indices as $idx) {
            $tid = $topics[$idx][0];
            $autoNum = $prefix . '.' . $counter;
            $custom = $numbers['sub:' . $sectionId . '/' . $tid] ?? '';
            $num = $custom !== '' ? $custom : $autoNum;
            $computed[$idx] = $num;
            $walk($tid, $num);
            $counter++;
        }
    };
    $walk('', $secPrefix);

    foreach ($topics as $idx => &$topic) {
        $topic[2] = $topic[2] ?? null;
        $topic[3] = $topic[3] ?? '';
        $topic[4] = $computed[$idx] ?? ($numbers['sub:' . $sectionId . '/' . $topic[0]] ?? '');
    }
    unset($topic);
    return $topics;
}

function buildCatalog(array $baseCatalog, array $state): array
{
    $hiddenSections = $state['hidden_sections'] ?? [];
    $hiddenTopics = $state['hidden_topics'] ?? [];
    $customSections = $state['sections'] ?? [];
    $numbers = $state['numbers'] ?? [];
    $allSections = array_merge($baseCatalog, $customSections);
    $result = [];
    $secIndex = 1;
    foreach ($allSections as $section) {
        $id = $section['id'];
        if (in_array($id, $hiddenSections, true)) {
            continue;
        }
        $defaultSecNum = $section['number'] ?? str_pad((string)$secIndex, 2, '0', STR_PAD_LEFT);
        $customSecNum = $numbers['sec:' . $id] ?? '';
        $secNum = $customSecNum !== '' ? $customSecNum : $defaultSecNum;
        $section['number'] = $secNum;

        $secPrefix = ltrim($secNum, '0');
        if ($secPrefix === '') {
            $secPrefix = (string)$secIndex;
        }

        $mergedTopics = array_merge($section['topics'] ?? [], $state['subsections'][$id] ?? []);
        $filteredTopics = [];
        foreach ($mergedTopics as $topic) {
            if (!in_array($id . '/' . $topic[0], $hiddenTopics, true)) {
                $topic[2] = $topic[2] ?? null;
                $topic[3] = $topic[3] ?? '';
                $filteredTopics[] = $topic;
            }
        }
        $section['topics'] = assignTopicNumbers($filteredTopics, $secPrefix, $id, $numbers);
        $result[] = $section;
        $secIndex++;
    }
    return $result;
}

function catalogWithLabels(array $catalog, array $labels): array
{
    foreach ($catalog as &$section) {
        $id = $section['id'];
        $section['name'] = $labels['ta/' . $id] ?? $section['name'];
        $section['name_en'] = $labels['en/' . $id] ?? ($section['name_en'] ?? '');
        foreach ($section['topics'] as &$topic) {
            $topic[2] = $topic[2] ?? null;
            $topic[1] = $labels[$id . '/' . $topic[0]] ?? $topic[1];
            $topic[3] = $labels['en:' . $id . '/' . $topic[0]] ?? ($topic[3] ?? '');
        }
        unset($topic);
    }
    unset($section);
    return $catalog;
}

function validLocation(array $catalog, mixed $sectionId, mixed $topicId): bool
{
    foreach ($catalog as $section) {
        if ($section['id'] === $sectionId) {
            return $topicId === null || in_array($topicId, array_column($section['topics'], 0), true);
        }
    }
    return false;
}

function bodyString(array $body, string $key): string
{
    return is_string($body[$key] ?? null) ? $body[$key] : '';
}

function validNumber(string $num): bool
{
    return $num === '' || preg_match('/^[0-9A-Za-z._-]{1,24}$/D', $num) === 1;
}

function pdfStorage(): array
{
    $config = is_file(__DIR__ . '/pdf-storage.php') ? require __DIR__ . '/pdf-storage.php' : [];
    $project = rtrim($config['project_url'] ?? '', '/');
    $bucket = $config['bucket'] ?? '';
    $secret = $config['secret_key'] ?? '';
    if (!preg_match('~^https://[a-z0-9]+[.]supabase[.]co$~D', $project)
        || !preg_match('/^[a-z0-9][a-z0-9_-]{0,62}$/D', $bucket)
        || !preg_match('/^[A-Za-z0-9_.-]{20,}$/D', $secret) || !function_exists('curl_init')) {
        issue(T('PDF சேமிப்பகம் அமைக்கப்படவில்லை. pdf-storage.php கோப்பையும் PHP cURL அமைப்பையும் சரிபார்க்கவும்.', 'PDF storage is not configured. Check pdf-storage.php and the PHP cURL setup.'), 503);
    }
    return [$project . '/storage/v1/object/', $bucket, $secret];
}

function deleteSupabaseObject(string $key): void
{
    $config = is_file(__DIR__ . '/pdf-storage.php') ? require __DIR__ . '/pdf-storage.php' : [];
    $project = rtrim($config['project_url'] ?? '', '/');
    $bucket = $config['bucket'] ?? '';
    $secret = $config['secret_key'] ?? '';
    if ($project === '' || $bucket === '' || $secret === '' || !function_exists('curl_init')) {
        return;
    }
    $endpoint = $project . '/storage/v1/object/' . $bucket . '/' . rawurlencode($key) . '.pdf';
    $headers = ['apikey: ' . $secret];
    if (!str_starts_with($secret, 'sb_secret_')) {
        $headers[] = 'Authorization: Bearer ' . $secret;
    }
    $handle = curl_init($endpoint);
    curl_setopt_array($handle, [
        CURLOPT_CUSTOMREQUEST => 'DELETE',
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_RETURNTRANSFER => true,
    ]);
    curl_exec($handle);
    curl_close($handle);
}

function startPdfUpload(array $catalog, array $body): never
{
    $section = $body['section'] ?? null;
    $topic = $body['topic'] ?? null;
    $title = trim(bodyString($body, 'title'));
    $titleEn = trim(bodyString($body, 'title_en'));
    if ($title === '') {
        $title = $titleEn;
    }
    $size = $body['size'] ?? null;
    if (!is_int($size) || $size < 1 || $size > PDF_LIMIT) {
        issue(T('20 எம்பிக்கு மிகாத PDF ஆவணத்தைத் தெரிவுசெய்யவும்.', 'Choose a PDF no larger than 20 MB.'), 413);
    }
    if ($topic === null || !validLocation($catalog, $section, $topic) || preg_match('/^.{1,120}$/usD', $title) !== 1
        || ($titleEn !== '' && preg_match('/^.{1,120}$/usD', $titleEn) !== 1)) {
        issue(T('உட்பிரிவைத் தெரிவுசெய்து, 120 எழுத்துகளுக்கு மிகாத தலைப்பை உள்ளிடவும்.', 'Choose a subsection and enter a title of up to 120 characters.'), 400);
    }

    [$storage, $bucket, $secret] = pdfStorage();
    $key = bin2hex(random_bytes(16));
    $endpoint = $storage . 'upload/sign/' . $bucket . '/' . $key . '.pdf';
    $headers = ['apikey: ' . $secret, 'Content-Type: application/json'];
    if (!str_starts_with($secret, 'sb_secret_')) {
        $headers[] = 'Authorization: Bearer ' . $secret;
    }
    $handle = curl_init($endpoint);
    curl_setopt_array($handle, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => '{}',
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_RETURNTRANSFER => true,
    ]);
    $response = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_HTTP_CODE);
    curl_close($handle);
    $signed = is_string($response) ? json_decode($response, true) : null;
    $query = [];
    if (is_string($signed['url'] ?? null)) {
        parse_str(parse_url($signed['url'], PHP_URL_QUERY) ?? '', $query);
    }
    $token = $query['token'] ?? '';
    if ($status < 200 || $status >= 300 || !is_string($token) || $token === '') {
        error_log('School PDF signing returned HTTP ' . $status);
        issue(T('PDF பதிவேற்றத்தைத் தொடங்க முடியவில்லை. Supabase இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.', 'Could not start the PDF upload. Check the Supabase connection and try again.'), 502);
    }

    $url = $storage . 'public/' . $bucket . '/' . $key . '.pdf';
    $_SESSION['pdf_upload'] = [
        'expires' => time() + 3600, 'size' => $size,
        'document' => ['key' => $key, 'section' => $section, 'topic' => $topic, 'title' => $title, 'title_en' => $titleEn, 'url' => $url],
    ];
    reply(['key' => $key, 'uploadUrl' => $endpoint . '?token=' . rawurlencode($token)], 201);
}

function verifyPdfObject(string $url, int $size): bool
{
    $prefix = '';
    $headers = [];
    $handle = curl_init($url);
    curl_setopt_array($handle, [
        CURLOPT_RANGE => '0-7',
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use (&$headers): int {
            $pair = explode(':', $line, 2);
            if (count($pair) === 2) {
                $headers[strtolower(trim($pair[0]))] = trim($pair[1]);
            }
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => static function ($handle, string $bytes) use (&$prefix): int {
            $prefix .= substr($bytes, 0, 8 - strlen($prefix));
            return strlen($prefix) >= 8 && strlen($bytes) > 8 ? 0 : strlen($bytes);
        },
    ]);
    curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_HTTP_CODE);
    curl_close($handle);
    $total = $status === 206 && preg_match('/^bytes 0-[0-7]\/([0-9]+)$/D', $headers['content-range'] ?? '', $range)
        ? (int) $range[1]
        : ($status === 200 ? (int) ($headers['content-length'] ?? 0) : 0);
    return $total === $size && $total <= PDF_LIMIT && str_starts_with($prefix, '%PDF-')
        && strtolower(trim(explode(';', $headers['content-type'] ?? '')[0])) === 'application/pdf';
}

function finishPdfUpload(array $body, array $state): never
{
    $key = bodyString($body, 'key');
    if (isset($state['documents'][$key])) {
        reply(['key' => $key]);
    }
    $pending = $_SESSION['pdf_upload'] ?? null;
    if (!$pending || ($pending['document']['key'] ?? null) !== $key || $pending['expires'] < time()) {
        issue(T('பதிவேற்ற அமர்வு காலாவதியானது. கோப்பைத் தெரிவுசெய்து மீண்டும் பதிவேற்றவும்.', 'The upload session expired. Choose the file and upload again.'), 409);
    }
    $document = $pending['document'];
    if (!verifyPdfObject($document['url'], $pending['size'])) {
        issue(T('சேமித்த PDF ஆவணத்தை உறுதிப்படுத்த முடியவில்லை. சேமிப்பகம் பொதுப் பார்வைக்கு உள்ளதா, கோப்பு அளவு வரம்புக்குள் உள்ளதா எனச் சரிபார்க்கவும்.', 'Could not verify the stored PDF. Check that storage is publicly readable and the file is within the size limit.'), 502);
    }
    $document['uploaded'] = gmdate(DATE_ATOM);
    updateState(function (array &$latest) use ($key, $document): void {
        $latest['documents'][$key] ??= $document;
    });
    unset($_SESSION['pdf_upload']);
    reply(['key' => $key], 201);
}

function startAdminSession(string $username): array
{
    session_regenerate_id(true);
    $_SESSION = [
        'admin' => $username,
        'expires' => time() + 28800,
        'csrf' => bin2hex(random_bytes(32)),
    ];
    return ['user' => ['role' => 'admin', 'username' => $username], 'csrf' => $_SESSION['csrf']];
}

$action = $_GET['api'] ?? null;
$method = $_SERVER['REQUEST_METHOD'];
if ($action === null && in_array($method, ['GET', 'HEAD'], true)) {
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    if ($method === 'GET') {
        readfile(__DIR__ . '/page.html');
    }
    exit;
}

try {
    $baseCatalog = require __DIR__ . '/catalog.php';
    $config = require __DIR__ . '/config.php';
    $state = readState();
    $catalog = buildCatalog($baseCatalog, $state);
    $setupKey = $config['setup_key'] ?? '';
    $setupAvailable = !$state['admin'] && strlen($setupKey) >= 24;

    if ($action === 'documents' && $method === 'GET') {
        reply(['documents' => array_reverse(array_values($state['documents'] ?? []))]);
    }

    $secure = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('school_quality_session');
    session_set_cookie_params(['httponly' => true, 'secure' => $secure, 'samesite' => 'Strict']);
    session_start();
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));

    $username = ($_SESSION['expires'] ?? 0) > time() ? ($_SESSION['admin'] ?? null) : null;
    $user = $username === null ? null : ['role' => 'admin', 'username' => $username];
    if ($action === 'session' && $method === 'GET') {
        reply(['user' => $user, 'csrf' => $_SESSION['csrf'], 'setupAvailable' => $setupAvailable,
            'catalog' => catalogWithLabels($catalog, $state['labels'] ?? [])]);
    }

    if ($method !== 'POST') {
        issue(T('பக்கம் கிடைக்கவில்லை.', 'Page not found.'), 404);
    }
    if (!hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')) {
        issue(T('பக்கத்தைப் புதுப்பித்து மீண்டும் முயற்சிக்கவும்.', 'Refresh the page and try again.'), 403);
    }
    $raw = file_get_contents('php://input', false, null, 0, 16385);
    if ($raw === false || strlen($raw) > 16384) {
        issue(T('கோரிக்கையின் அளவு வரம்பை மீறுகிறது.', 'The request is too large.'), 413);
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        issue(T('செல்லுபடியற்ற கோரிக்கை.', 'Invalid request.'), 400);
    }

    if ($action === 'setup' || $action === 'login') {
        $account = trim(bodyString($body, 'username'));
        $password = bodyString($body, 'password');
        if ($action === 'setup') {
            if (!$setupAvailable || !hash_equals($setupKey, bodyString($body, 'setup_key'))) {
                issue(T('அமைப்பைச் செய்ய முடியவில்லை அல்லது அமைப்புச் சாவி தவறானது.', 'Setup is unavailable or the setup key is incorrect.'), 403);
            }
            if (!preg_match('/^[A-Za-z0-9_.-]{3,32}$/D', $account) || strlen($password) < 14 || strlen($password) > 72 || str_contains($password, "\0")) {
                issue(T('பயனர் பெயருக்கு 3–32 ஆங்கில எழுத்துகள், எண்கள், புள்ளி, அடிக்கோடு அல்லது இணைப்புக்கோட்டைப் பயன்படுத்தவும். கடவுச்சொல் 14–72 பைட்டுகளுக்குள் இருக்க வேண்டும்.', 'Username must be 3-32 letters, digits, dots, underscores or hyphens. Password must be 14-72 bytes.'), 400);
            }
            $record = ['username' => $account, 'hash' => password_hash($password, PASSWORD_DEFAULT)];
            $created = updateState(function (array &$latest) use ($record): bool {
                if ($latest['admin'] !== null) {
                    return false;
                }
                $latest['admin'] = $record;
                return true;
            });
            if (!$created) {
                issue(T('நிர்வாகிக் கணக்கு ஏற்கெனவே உள்ளது. உள்நுழையப் பக்கத்தைப் புதுப்பிக்கவும்.', 'An admin account already exists. Refresh the page to sign in.'), 409);
            }
        } else {
            $admin = $state['admin'];
            if (!$admin) {
                issue(T('நிர்வாகிக் கணக்கை முதலில் அமைக்க வேண்டும்.', 'The admin account must be set up first.'), 503);
            }
            if (strlen($password) > 72 || !password_verify($password, $admin['hash']) || $account !== $admin['username']) {
                usleep(350000);
                issue(T('பயனர் பெயர் அல்லது கடவுச்சொல் தவறானது.', 'Incorrect username or password.'), 401);
            }
        }
        reply(startAdminSession($account));
    }

    if ($action === 'logout') {
        $_SESSION = ['csrf' => bin2hex(random_bytes(32))];
        session_regenerate_id(true);
        reply(['csrf' => $_SESSION['csrf']]);
    }
    if ($user === null) {
        issue(T('நிர்வாகி மட்டுமே மாற்றங்களைச் செய்ய முடியும். உள்நுழைந்து மீண்டும் முயற்சிக்கவும்.', 'Only the admin can make changes. Sign in and try again.'), 403);
    }

    if ($action === 'begin-upload') {
        startPdfUpload($catalog, $body);
    }
    if ($action === 'finish-upload') {
        finishPdfUpload($body, $state);
    }

    if ($action === 'sections') {
        $nameTa = trim(bodyString($body, 'name'));
        $nameEn = trim(bodyString($body, 'name_en'));
        $number = trim(bodyString($body, 'number'));
        if (!validNumber($number)) {
            issue(T('செல்லுபடியான பிரிவு எண்ணை உள்ளிடவும் (எ.கா. 09).', 'Enter a valid section number (e.g. 09).'), 400);
        }
        if (($nameTa === '' && $nameEn === '')
            || ($nameTa !== '' && preg_match('/^.{1,200}$/usD', $nameTa) !== 1)
            || ($nameEn !== '' && preg_match('/^.{1,200}$/usD', $nameEn) !== 1)) {
            issue(T('1 முதல் 200 எழுத்துகள் கொண்ட பெயரை உள்ளிடவும்.', 'Enter a name of 1 to 200 characters.'), 400);
        }
        $nextNum = $number !== '' ? $number : str_pad((string)(count($catalog) + 1), 2, '0', STR_PAD_LEFT);
        $secId = 'sec-' . bin2hex(random_bytes(10));
        $newSection = [
            'id' => $secId,
            'name' => $nameTa !== '' ? $nameTa : $nameEn,
            'name_en' => $nameEn,
            'icon' => 'grid',
            'number' => $nextNum,
            'topics' => [],
        ];
        updateState(function (array &$latest) use ($newSection, $secId, $number): void {
            $latest['sections'][] = $newSection;
            if ($number !== '') {
                $latest['numbers']['sec:' . $secId] = $number;
            }
        });
        reply(['section' => $newSection], 201);
    }

    if ($action === 'subsections') {
        $section = $body['section'] ?? null;
        $parent = $body['parent'] ?? null;
        $nameTa = trim(bodyString($body, 'name'));
        $nameEn = trim(bodyString($body, 'name_en'));
        $number = trim(bodyString($body, 'number'));
        if (!validLocation($catalog, $section, $parent)) {
            issue(T('இந்தச் சுட்டி அல்லது மேல் உட்பிரிவு கிடைக்கவில்லை.', 'This indicator or parent subsection was not found.'), 404);
        }
        if (!validNumber($number)) {
            issue(T('செல்லுபடியான உட்பிரிவு எண்ணை உள்ளிடவும் (எ.கா. 1.1).', 'Enter a valid subsection number (e.g. 1.1).'), 400);
        }
        if (($nameTa === '' && $nameEn === '')
            || ($nameTa !== '' && preg_match('/^.{1,200}$/usD', $nameTa) !== 1)
            || ($nameEn !== '' && preg_match('/^.{1,200}$/usD', $nameEn) !== 1)) {
            issue(T('1 முதல் 200 எழுத்துகள் கொண்ட பெயரை உள்ளிடவும்.', 'Enter a name of 1 to 200 characters.'), 400);
        }
        $topicId = 'sub-' . bin2hex(random_bytes(12));
        updateState(function (array &$latest) use ($section, $topicId, $parent, $nameTa, $nameEn, $number): void {
            $latest['subsections'][$section][] = [$topicId, $nameTa !== '' ? $nameTa : $nameEn, $parent, $nameEn];
            if ($number !== '') {
                $latest['numbers']['sub:' . $section . '/' . $topicId] = $number;
            }
        });
        $freshCatalog = catalogWithLabels(buildCatalog($baseCatalog, readState()), readState()['labels'] ?? []);
        $createdTopic = null;
        foreach ($freshCatalog as $s) {
            if ($s['id'] === $section) {
                foreach ($s['topics'] as $t) {
                    if ($t[0] === $topicId) {
                        $createdTopic = $t;
                        break 2;
                    }
                }
            }
        }
        reply(['topic' => $createdTopic, 'catalog' => $freshCatalog], 201);
    }

    if ($action === 'labels') {
        $section = $body['section'] ?? null;
        $topic = $body['topic'] ?? null;
        $nameTa = trim(bodyString($body, 'name'));
        $nameEn = trim(bodyString($body, 'name_en'));
        $number = trim(bodyString($body, 'number'));
        if (!validLocation($catalog, $section, $topic)) {
            issue(T('இந்தப் பிரிவு அல்லது உட்பிரிவு கிடைக்கவில்லை.', 'This section or subsection was not found.'), 404);
        }
        if (!validNumber($number)) {
            issue(T('செல்லுபடியான எண்ணை உள்ளிடவும் (எ.கா. 01 அல்லது 1.1).', 'Enter a valid number (e.g. 01 or 1.1).'), 400);
        }
        if (($nameTa === '' && $nameEn === '')
            || ($nameTa !== '' && preg_match('/^.{1,200}$/usD', $nameTa) !== 1)
            || ($nameEn !== '' && preg_match('/^.{1,200}$/usD', $nameEn) !== 1)) {
            issue(T('1 முதல் 200 எழுத்துகள் கொண்ட பெயரை உள்ளிடவும்.', 'Enter a name of 1 to 200 characters.'), 400);
        }
        $keyTa = $topic === null ? 'ta/' . $section : $section . '/' . $topic;
        $keyEn = $topic === null ? 'en/' . $section : 'en:' . $section . '/' . $topic;
        $numKey = $topic === null ? 'sec:' . $section : 'sub:' . $section . '/' . $topic;
        updateState(function (array &$latest) use ($keyTa, $keyEn, $numKey, $nameTa, $nameEn, $number): void {
            foreach ([$keyTa => $nameTa, $keyEn => $nameEn] as $key => $value) {
                if ($value === '') {
                    unset($latest['labels'][$key]);
                } else {
                    $latest['labels'][$key] = $value;
                }
            }
            if ($number === '') {
                unset($latest['numbers'][$numKey]);
            } else {
                $latest['numbers'][$numKey] = $number;
            }
        });
        reply(['name' => $nameTa, 'name_en' => $nameEn, 'number' => $number]);
    }

    if ($action === 'delete-pdf') {
        $key = trim(bodyString($body, 'key'));
        if ($key === '' || !isset($state['documents'][$key])) {
            issue(T('இந்த PDF ஆவணம் கிடைக்கவில்லை.', 'This PDF document was not found.'), 404);
        }
        updateState(function (array &$latest) use ($key): void {
            unset($latest['documents'][$key]);
        });
        deleteSupabaseObject($key);
        reply(['deleted' => $key]);
    }

    if ($action === 'delete-subsection') {
        $section = $body['section'] ?? null;
        $topic = $body['topic'] ?? null;
        if (!is_string($section) || !is_string($topic) || !validLocation($catalog, $section, $topic)) {
            issue(T('இந்த உட்பிரிவு கிடைக்கவில்லை.', 'This subsection was not found.'), 404);
        }
        $secObj = null;
        foreach ($catalog as $s) {
            if ($s['id'] === $section) {
                $secObj = $s;
                break;
            }
        }
        $toRemove = [$topic];
        $changed = true;
        while ($changed) {
            $changed = false;
            foreach ($secObj['topics'] as $t) {
                if (!in_array($t[0], $toRemove, true) && in_array($t[2] ?? null, $toRemove, true)) {
                    $toRemove[] = $t[0];
                    $changed = true;
                }
            }
        }

        $removedDocKeys = [];
        updateState(function (array &$latest) use ($section, $toRemove, &$removedDocKeys): void {
            if (isset($latest['subsections'][$section])) {
                $latest['subsections'][$section] = array_values(array_filter(
                    $latest['subsections'][$section],
                    static fn(array $t): bool => !in_array($t[0], $toRemove, true)
                ));
            }
            $latest['hidden_topics'] ??= [];
            foreach ($toRemove as $tid) {
                $compound = $section . '/' . $tid;
                if (!in_array($compound, $latest['hidden_topics'], true)) {
                    $latest['hidden_topics'][] = $compound;
                }
                unset($latest['labels'][$compound], $latest['labels']['en:' . $compound], $latest['numbers']['sub:' . $compound]);
            }
            foreach (($latest['documents'] ?? []) as $docKey => $doc) {
                if (($doc['section'] ?? '') === $section && in_array($doc['topic'] ?? '', $toRemove, true)) {
                    $removedDocKeys[] = $docKey;
                    unset($latest['documents'][$docKey]);
                }
            }
        });

        foreach ($removedDocKeys as $docKey) {
            deleteSupabaseObject($docKey);
        }
        reply(['deleted' => $toRemove]);
    }

    issue(T('பக்கம் கிடைக்கவில்லை.', 'Page not found.'), 404);
} catch (Throwable $cause) {
    error_log($cause->getMessage());
    issue(T('கோரிக்கையை நிறைவேற்ற முடியவில்லை. மீண்டும் முயற்சிக்கவும் அல்லது சேவையகப் பிழைப் பதிவைப் பார்க்கவும்.', 'The request could not be completed. Try again or check the server error log.'), 500);
}
