# School Quality Indicators Library

Developed during my ICT volunteering, this bilingual web application helps school staff find supporting documents for eight school quality indicators. Staff can browse from an indicator to a topic, search the catalogue in Tamil or English, and open a PDF in a page-turning reader.

## Features

- Switch between Tamil and English on the dashboard and in the topic catalogue.
- Browse numbered indicators and follow nested topics to their supporting documents.
- Sign in as an administrator to organise topics, edit labels, and manage PDF uploads.

## How it works

PHP manages administrator sessions and saves catalogue changes in local files. Supabase Storage holds the PDFs. The browser reader uses PDF.js to display them.

The repository includes the indicator template and starts with an empty document collection. School records, administrator accounts, and production credentials are excluded.

## Local setup with MAMP

1. Place the project in a folder named `quality-library` under MAMP’s `htdocs`. Choose PHP 8.1 or later and start the server. PHP needs write access to the included `data` directory.
2. Open the MAMP local web address and add `/quality-library/` (for example, `http://localhost:8888/quality-library/`). The dashboard opens with the built-in topic structure and an empty document collection.
3. For administration, copy `settings.example.php` to `settings.local.php`. Set `setup_key` to a new random string of at least 24 characters. On macOS, `openssl rand -hex 24` can generate one. Reload the dashboard, select administrator setup, and enter that key to create your own account. Use a username of 3–32 letters, numbers, underscores, dots or hyphens and a password of 14–72 bytes.
4. To demonstrate uploads, use a separate Supabase project and a public Storage bucket for fictional PDFs. In the local settings file, set `project_url`, `bucket`, and the backend `secret_key` for that project. Enable PHP cURL. The reader uses public PDF URLs and loads PDF.js from a CDN. Upload a fictional PDF to try the reader.
