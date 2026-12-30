/**
 *   npm run build        write dist/splyce.js
 *   npm run check:dist   fail if the committed file is not what the sources produce
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { bundle } from './bundle.js';

const OUTPUT = new URL('../dist/splyce.js', import.meta.url);
const code = await bundle();

if (process.argv.includes('--check')) {
  if ((await readFile(OUTPUT, 'utf8').catch(() => '')) !== code) {
    console.error('dist/splyce.js is not up to date. Run: npm run build');
    process.exit(1);
  }
  console.log('dist/splyce.js matches the sources.');
} else {
  await mkdir(new URL('.', OUTPUT), { recursive: true });
  await writeFile(OUTPUT, code);
  console.log(`dist/splyce.js written (${(code.length / 1024).toFixed(0)} KB)`);
}
