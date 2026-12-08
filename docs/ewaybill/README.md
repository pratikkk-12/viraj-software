# E-way bill file format

Downloaded on 8 December 2026 from the government e-way bill site:
ewaybillgst.gov.in > Bulk Generation Tools > "E-Waybill Attributes, JSON Schema & Sample JSON File" (attributes version 1.1.1026, updated 23/11/2026).

- `EWB_Attributes_new1.xlsx`: the original file, unchanged (sheets: EWB Attributes, Schema, Validations, Sample JSON, Master Codes).
- `sample.json`: the "Sample JSON" sheet, as a JSON file.
- `schema.json`: the "Schema" sheet, as a JSON file.

The app's "Download e-way bill file" (lib/ewaybill-file.ts) builds against these. `tests/ewaybill.db.test.ts` checks a generated file has the sample's fields and value types.
When the site publishes a new version, download it again, replace these files and run the tests.
