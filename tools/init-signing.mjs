// Run locally with Node.js and the JDK. keytool reads passwords directly.
import { existsSync, mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = join(homedir(), '.rezonans');
const exe = process.platform === 'win32' ? 'keytool.exe' : 'keytool';
const keytool = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', exe) : exe;
process.umask(0o077);
mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const app of ['player', 'tv']) {
  const file = join(dir, app + '-v2.p12');
  if (existsSync(file)) {
    console.log('Уже существует, пропускаю', file);
    continue;
  }
  console.log('Создаю', file, '— задай уникальный пароль из 20+ символов.');
  execFileSync(keytool, ['-genkeypair', '-keystore', file, '-storetype', 'PKCS12',
    '-alias', 'rezonans-' + app + '-v2', '-keyalg', 'RSA', '-keysize', '3072',
    '-sigalg', 'SHA256withRSA', '-validity', '12000', '-dname', 'CN=Rezonans ' + app],
    { stdio: 'inherit' });
  if (!existsSync(file)) throw new Error('Хранилище не создано. Проверь пароль.');
  if (process.platform !== 'win32') chmodSync(file, 0o600);
}
console.log('Сохрани резервные копии ключей и пароли отдельно от проекта.');
