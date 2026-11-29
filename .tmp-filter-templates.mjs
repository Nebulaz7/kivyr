import { readFileSync } from 'node:fs';

const path =
  'C:/Users/PC/AppData/Local/openmotion/data/template-cache/ba5fa2f9c4200dd8/templates.9c6645554b00d70a.index.jsonl';
const rows = readFileSync(path, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));

const pick = rows
  .filter((r) => r.durationSeconds >= 10 && r.durationSeconds <= 40)
  .sort((a, b) => a.durationSeconds - b.durationSeconds);

console.log('count', pick.length);
for (const r of pick) {
  console.log(
    `${String(Math.round(r.durationSeconds)).padStart(3)}s  ${r.category.padEnd(10)}  ${r.name.slice(0, 52).padEnd(54)}  ${(r.tags || []).join(',')}`
  );
}
