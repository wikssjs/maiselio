# Safe Empire content import

From the Maiselio directory, import one Empire JSON or CSV source with:

```powershell
node --experimental-strip-types scripts/import-empire-content.ts --source ../engine_qc/city_content_decontamination.json --service decontamination --out src/content/imported/decontamination.json
```

The importer accepts UTF-8 and UTF-8-SIG JSON/CSV files. It reads the Empire
checkout only and writes a sanitized JSON document only below
`src/content/imported/`. Source files and `engine_qc/` are never modified.

`--source` must resolve inside `engine_qc/`, `--service` must be a lowercase
slug, and `--out` must resolve to a `.json` file inside
`src/content/imported/`. Paths that merely share the directory prefix (for
example `src/content/imported-sibling/`) are rejected as outside the import
directory.
