// Turns the schema that scripts/export_schema.py writes into src/api/generated/models.ts.
import { readFile, writeFile } from "node:fs/promises";
import { compile } from "json-schema-to-typescript";

const generated = new URL("../src/api/generated/", import.meta.url);
const { $defs: models } = JSON.parse(await readFile(new URL("schema.json", generated), "utf8"));

const parts = [
  "/* Generated from nikon_tracker.models. Do not edit: run scripts/export_schema.py, then npm run types. */\n",
];
for (const [name, model] of Object.entries(models)) {
  for (const field of Object.values(model.properties)) {
    delete field.title; // A titled field would be exported as a type of its own.
    delete field.default;
  }
  parts.push(await compile({ ...model, additionalProperties: false }, name, { bannerComment: "" }));
}
await writeFile(new URL("models.ts", generated), parts.join("\n"));
