# School Quality Indicators Library

A Tamil and English document library organised around eight school quality indicators. Browse the indicator dashboard, search the catalogue, and open uploaded PDFs in the book reader. Administrators can manage topics, titles and uploads. PHP maintains catalogue state and Supabase Storage hosts the PDFs.

## Run on a Mac with MAMP

1. Extract these files together into a new folder named `quality-library` under MAMP’s `htdocs`. Choose PHP 8.1 or later and start the server. PHP needs write access to the included `data` directory.
2. Open the MAMP local web address and add `/quality-library/` (for example, `http://localhost:8888/quality-library/`). The dashboard opens with the built-in topic structure and an empty document collection.
3. For administration, copy `settings.example.php` to `settings.local.php`. Set `setup_key` to a new random string of at least 24 characters. On macOS, `openssl rand -hex 24` can generate one. Reload the dashboard, select administrator setup, and enter that key to create your own account. Use a username of 3–32 letters, numbers, underscores, dots or hyphens and a password of 14–72 bytes.
4. To demonstrate uploads, use a separate Supabase project and a public Storage bucket for fictional PDFs. In the local settings file, set `project_url`, `bucket`, and the backend `secret_key` for that project. Enable PHP cURL. The original reader uses public PDF URLs and loads PDF.js from a CDN. Upload a fictional PDF to try the reader.

## Portfolio sharing

Publish the fresh source archive’s extracted contents to a new repository. Keep local settings and generated records on the host. The supplied Git ignore rules cover both. GitHub can display the source; run the application on a PHP host to demonstrate it.

This copy retains the original dashboard, administration interface, bilingual topic template, and book reader. It starts with zero documents and zero accounts.
