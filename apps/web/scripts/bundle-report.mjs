// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/**
 * The first-route budget of the first-load requirement in docs/NON_FUNCTIONAL_REQUIREMENTS.md, in
 * compressed KB.
 */
export const BUDGET_KB = 350;

/** The value of one attribute of a tag, in any attribute order. */
const attribute = (/** @type {string} */ tag, /** @type {string} */ name) =>
  // eslint-disable-next-line security/detect-non-literal-regexp -- the names are fixed words of this file
  new RegExp(`\\s${name}="([^"]+)"`).exec(tag)?.[1];

/** A path of `index.html` as a file of the build folder (the base `/` dropped). */
const local = (/** @type {string} */ path) => path.replace(/^\.?\//, '');

const gzipBytes = (/** @type {string} */ dist, /** @type {string} */ file) =>
  gzipSync(readFileSync(join(dist, file)), { level: 9 }).length;

/**
 * The JavaScript the first route loads: the entry script of `index.html` and every chunk it
 * preloads, each gzip-compressed as a server would send it. A build without an entry script is an
 * error, never an empty pass.
 * @param {string} dist the build folder
 * @param {number} [budgetKb]
 * @param {string[]} [alsoLoaded] chunks the first render loads on its own (the start part of the
 *   device language's catalogue, docs/ui/I18N.md), named by their module
 */
export function measureFirstRoute(dist, budgetKb = BUDGET_KB, alsoLoaded = []) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const entries = [...html.matchAll(/<script\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => attribute(tag, 'type') === 'module')
    .map((tag) => attribute(tag, 'src'))
    .filter((src) => src !== undefined);
  if (entries.length === 0)
    throw new Error(`no module entry script in ${join(dist, 'index.html')}`);
  const preloads = [...html.matchAll(/<link\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => attribute(tag, 'rel') === 'modulepreload')
    .map((tag) => attribute(tag, 'href'))
    .filter((href) => href !== undefined);
  const assets = alsoLoaded.length > 0 ? readdirSync(join(dist, 'assets')) : [];
  const extra = alsoLoaded.map((name) => {
    const file = assets.find((f) => f.startsWith(`${name}-`) && f.endsWith('.js'));
    if (!file) throw new Error(`no chunk named ${name} in ${join(dist, 'assets')}`);
    return `assets/${file}`;
  });
  const files = [...new Set([...entries, ...preloads].map(local).concat(extra))]
    .map((file) => ({ file, bytes: gzipBytes(dist, file) }))
    .sort((a, b) => a.bytes - b.bytes);
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  return { files, totalBytes, budgetKb, withinBudget: totalBytes <= budgetKb * 1024 };
}

/** The chunks a chunk imports statically, as files of the build folder. */
const importsOf = (/** @type {string} */ dist, /** @type {string} */ file) =>
  [...readFileSync(join(dist, file), 'utf8').matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map(
    (m) => join('assets', /** @type {string} */ (m[1])).replaceAll('\\', '/'),
  );

/**
 * The files a lazy page adds on top of the first route when it is not cached yet: its route chunks
 * (named by their module, such as `AppShell`) and everything they import statically, the largest
 * first.
 * @param {string} dist
 * @param {string[]} chunks
 */
export function addedFiles(dist, chunks) {
  const assets = readdirSync(join(dist, 'assets'));
  const first = new Set(measureFirstRoute(dist).files.map((f) => f.file));
  const seen = new Set();
  const visit = (/** @type {string} */ file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const next of importsOf(dist, file)) visit(next);
  };
  for (const name of chunks) {
    const file = assets.find((f) => f.startsWith(`${name}-`) && f.endsWith('.js'));
    if (!file) throw new Error(`no chunk named ${name} in ${join(dist, 'assets')}`);
    visit(`assets/${file}`);
  }
  for (const file of first)
    for (const loaded of [file, ...importsOf(dist, file)]) seen.delete(loaded);
  return [...seen]
    .map((file) => ({ file, bytes: gzipBytes(dist, file) }))
    .sort((a, b) => b.bytes - a.bytes);
}

/**
 * What a lazy page adds on top of the first route when it is not cached yet, in compressed bytes.
 * @param {string} dist
 * @param {string[]} chunks
 */
export const measureAddedRoute = (dist, chunks) =>
  addedFiles(dist, chunks).reduce((sum, f) => sum + f.bytes, 0);

/**
 * The volunteer's path on a phone after the sign-in, each page with the route chunks it opens; the
 * rest of the language's catalogue comes with whichever of them is opened first.
 */
export const VOLUNTEER_PAGES = [
  { name: 'the home', chunks: ['AppShell', 'MyWorkPage', 'bn-rest'] },
  { name: 'my projects', chunks: ['AppShell', 'MyProjectsPage', 'bn-rest'] },
  { name: "the day's distribution", chunks: ['AppShell', 'TodayPage', 'bn-rest'] },
  { name: 'the application form', chunks: ['AppShell', 'ApplicationFormPage', 'bn-rest'] },
];

/**
 * The calendar of the date fields, loaded by the first date field a page draws (on the volunteer's
 * path: a row of the day's distribution and a date question of the application form), so no page's
 * own figure above holds it.
 */
export const DATE_FIELD_CHUNKS = ['pickers'];

const kb = (/** @type {number} */ bytes) => (bytes / 1024).toFixed(1);

// `node scripts/bundle-report.mjs [dist]`: prints the files and fails over the budget
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ?? 'dist';
  // the start part of the default language's catalogue is part of the first render; its rest
  // comes with the first page after the login (docs/ui/I18N.md, "Typed keys and loading")
  const report = measureFirstRoute(dist, BUDGET_KB, ['bn-start']);
  const lines = report.files.map((f) => `${kb(f.bytes).padStart(8)} KB  ${f.file}`);
  lines.push(
    `first route (login, with the bn start part): ${kb(report.totalBytes)} KB gzip of ${report.budgetKb} KB (${report.files.length} files)`,
    `the rest of the bn catalogue: ${kb(measureAddedRoute(dist, ['bn-rest']))} KB gzip`,
  );
  for (const route of VOLUNTEER_PAGES) {
    const added = addedFiles(dist, route.chunks);
    const largest = added
      .slice(0, 3)
      .map((f) => `${f.file.replace(/^assets\//, '')} ${kb(f.bytes)}`)
      .join(', ');
    lines.push(
      `${route.name} adds: ${kb(added.reduce((sum, f) => sum + f.bytes, 0))} KB gzip when not cached (largest: ${largest})`,
    );
  }
  lines.push(
    `the first date field adds: ${kb(measureAddedRoute(dist, DATE_FIELD_CHUNKS))} KB gzip when not cached, on top of its page`,
  );
  process.stdout.write(`${lines.join('\n')}\n`);
  if (!report.withinBudget) {
    console.error('over the first-route budget');
    process.exit(1);
  }
}
