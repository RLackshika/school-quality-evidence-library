<?php
return is_file(__DIR__ . '/settings.local.php')
    ? require __DIR__ . '/settings.local.php'
    : [];
