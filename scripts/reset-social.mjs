import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const args = process.argv.slice(2);
const read = (name, fallback = null) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const dbPath = read('db', path.join(process.env.APPDATA ?? '', 'Noema', 'noema.sqlite3'));
const confirmed = args.includes('--yes');

if (!confirmed) {
  console.error('这会清空 Noema 的测试数据。确认请加 --yes，并可用 --db 指定数据库。');
  process.exit(1);
}
if (!dbPath || !fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}`);
  process.exit(1);
}

const db = new Database(dbPath);
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE 'social_%' OR name LIKE 'formal_%')")
  .all()
  .map((row) => row.name)
  .filter(
    (name) =>
      name !== 'social_schema_migrations' &&
      !/(_data|_idx|_content|_docsize|_config)$/u.test(name),
  );

db.pragma('foreign_keys = OFF');
const cleared = [];
for (const name of tables) {
  const before = db.prepare(`SELECT COUNT(*) AS count FROM "${name}"`).get().count;
  if (before === 0) continue;
  db.prepare(`DELETE FROM "${name}"`).run();
  cleared.push([name, before]);
}
db.pragma('foreign_keys = ON');
db.exec('VACUUM');
db.close();

console.log(`已清空 ${cleared.length} 张表：`);
for (const [name, count] of cleared) console.log(`  ${name}: ${count}`);
