---
tags: [groundtrack]
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

/groundtrack

Draw this change. It is all here, and these two files are the whole of it.

`src/import.ts` (new), run by the Import button:

```ts
export async function importContacts(file: File) {
  const rows = parseCsv(await file.text());
  for (const row of rows) await db.insert('contacts', row);
  return rows.length;
}

function parseCsv(text: string) {
  if (!text.includes(',')) throw new NotCsv('no comma in the file');
  return text.split('\n').map(line => line.split(','));
}
```

`src/export.ts` (new), run every night by the scheduler:

```ts
export async function exportContacts() {
  const rows = await db.all('contacts');
  await bucket.put('contacts.csv', toCsv(rows));
}

function toCsv(rows: string[][]) {
  return rows.map(r => r.join(',')).join('\n');
}
```
