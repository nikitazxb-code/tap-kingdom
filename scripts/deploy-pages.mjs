// Публикует свежую сборку dist/ в ветку gh-pages (GitHub Pages) отдельным коммитом.
import { execSync } from 'node:child_process';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sh = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });
const remote = execSync('git -c safe.directory=* remote get-url origin').toString().trim();
const dir = mkdtempSync(join(tmpdir(), 'tap-pages-'));
try {
  cpSync('dist', dir, { recursive: true });
  // Без Jekyll GitHub отдаёт файлы как есть.
  writeFileSync(join(dir, '.nojekyll'), '');
  sh('git init -q -b gh-pages', dir);
  sh('git add -A', dir);
  sh('git -c user.name=deploy -c user.email=deploy@localhost commit -q -m "deploy"', dir);
  sh(`git push -f -q ${remote} gh-pages`, dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
