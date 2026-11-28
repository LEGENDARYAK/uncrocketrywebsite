import { createReadStream } from 'node:fs';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { normalizeBase } from '../src/components/helpers.mjs';
import { loadContent, PROJECT_ROOT, validateContent } from './validation.mjs';

/** Walk generated files only; this checker never contacts remote websites. */
async function filesBelow(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesBelow(file));
    else if (entry.isFile()) files.push(file);
  }
  return files;
}

function decodeEntities(value) {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (_, entity) => {
    if (entity.startsWith('#')) return String.fromCodePoint(entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
    return named[entity.toLowerCase()];
  });
}

function attributes(tag) {
  const result = new Map();
  const pattern = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(pattern)) result.set(match[1].toLowerCase(), decodeEntities(match[2] ?? match[3] ?? match[4]));
  return result;
}

/**
 * Collect normal import/export declarations line by line, including multiline
 * named imports. Vendor bundles contain huge shader strings: never run a broad
 * cross-file import regex over them. The pinned Three modules only use static
 * declarations, which this bounded scanner reads without parsing shader text.
 */
async function moduleSpecifiers(file, { vendor = false } = {}) {
  const found = new Set();
  const source = vendor ? null : await readFile(file, 'utf8');
  const lines = vendor ? createInterface({ input: createReadStream(file), crlfDelay: Infinity }) : source.split('\n');
  let declaration = '';
  for await (const line of lines) {
    if (!declaration && !/^[ \t]*(?:import(?=[\s'"])|export\s+(?:\*|\{))/.test(line)) continue;
    declaration += `${line}\n`;
    const match = declaration.match(/^\s*import\s*(['"])([^'"\r\n]+)\1/)
      || declaration.match(/\bfrom\s*(['"])([^'"\r\n]+)\1/);
    if (match) { found.add(match[2]); declaration = ''; }
    else if (declaration.includes(';') || declaration.length > 65536) declaration = '';
  }
  if (!vendor) {
    // Literal dynamic imports in our small source modules also enter the graph.
    for (const match of source.matchAll(/\bimport\s*\(\s*(['"])([^'"\r\n]+)\1\s*\)/g)) found.add(match[2]);
  }
  return [...found];
}

/** Resolve exact and prefix import-map entries without assuming one global map. */
function mappedSpecifier(specifier, imports) {
  if (imports.has(specifier)) return imports.get(specifier);
  const prefixes = [...imports.keys()].filter(key => key.endsWith('/') && specifier.startsWith(key)).sort((a, b) => b.length - a.length);
  return prefixes.length ? imports.get(prefixes[0]) + specifier.slice(prefixes[0].length) : undefined;
}

/**
 * Check generated HTML, local assets, and each page's browser-module graph at a
 * root or GitHub project path. Import maps are resolved in their HTML context,
 * while relative vendor imports are resolved from the module itself.
 */
export async function checkSite({ root = PROJECT_ROOT, outputDir = path.join(root, 'dist'), basePath = process.env.BASE_PATH || '' } = {}) {
  validateContent(loadContent(root), { root });
  const output = path.resolve(outputDir);
  const base = normalizeBase(basePath);
  let files;
  try { files = await filesBelow(output); }
  catch (error) { throw new Error(`Cannot inspect ${output}. Run npm run build first.`, { cause: error }); }
  const physicalOutput = await realpath(output);
  const errors = [];
  const documents = new Map();
  const modules = new Map();
  const references = [];
  const referenceTargets = new Map();
  let referenceCount = 0;
  const relative = file => path.relative(output, file).split(path.sep).join('/');
  const fail = (file, message) => errors.push(`${relative(file)}: ${message}`);
  const bare = value => !value.startsWith('.') && !value.startsWith('/') && !/^[a-z][a-z\d+.-]*:/i.test(value);
  if (!files.includes(path.join(output, 'index.html'))) errors.push('dist/index.html is missing.');

  for (const file of files) {
    const extension = path.extname(file);
    if (!['.html', '.css', '.js', '.mjs'].includes(extension)) continue;
    if (['.js', '.mjs'].includes(extension)) {
      const specifiers = await moduleSpecifiers(file, { vendor: relative(file).startsWith('vendor/') });
      modules.set(file, specifiers);
      for (const value of specifiers) if (!bare(value)) references.push({ file, value });
      continue;
    }
    const source = await readFile(file, 'utf8');
    if (extension === '.css') {
      for (const match of source.matchAll(/url\(\s*['"]?([^)'"\s]+)['"]?\s*\)|@import\s+['"]([^'"]+)['"]/g)) {
        const value = match[1] || match[2];
        if (!value.startsWith('#')) references.push({ file, value });
      }
      continue;
    }
    const ids = new Set();
    const imports = new Map();
    const entries = [];
    const localReferences = [];
    let h1Count = 0;
    for (const match of source.matchAll(/<([a-zA-Z][\w:-]*)\b[^>]*>/g)) {
      const tag = match[1].toLowerCase();
      const attrs = attributes(match[0]);
      if (tag === 'h1') h1Count += 1;
      if (attrs.has('id')) {
        if (ids.has(attrs.get('id'))) fail(file, `duplicate id="${attrs.get('id')}"`);
        ids.add(attrs.get('id'));
      }
      if (tag === 'img' && !attrs.has('alt')) fail(file, 'an image is missing its alt attribute');
      for (const name of ['src', 'href', 'xlink:href', 'poster']) if (attrs.get(name)) references.push({ file, value: attrs.get(name) });
      for (const name of ['aria-controls', 'aria-labelledby', 'aria-describedby', 'for']) if (attrs.get(name)) localReferences.push(...attrs.get(name).split(/\s+/));
      if (tag === 'script' && attrs.get('type') === 'module' && attrs.get('src')) entries.push(attrs.get('src'));
    }
    for (const match of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      const scriptAttributes = attributes(match[1]);
      if (scriptAttributes.get('id') === 'site-config' && scriptAttributes.get('type') === 'application/json') {
        // Lazy scene styles and photo sources are data-driven local dependencies.
        // They must be checked even though no eager <link> or <img> loads them.
        try {
          const configuration = JSON.parse(match[2]);
          if (configuration.sceneStyles) references.push({ file, value: configuration.sceneStyles });
          for (const photo of configuration.gallery?.photos || []) references.push({ file, value: photo.src });
        } catch { fail(file, 'site configuration must contain valid JSON'); }
      }
      if (scriptAttributes.get('type') !== 'importmap') continue;
      let map;
      try { map = JSON.parse(match[2]); }
      catch { fail(file, 'import map must contain valid JSON'); continue; }
      if (!map || typeof map !== 'object' || !map.imports || typeof map.imports !== 'object' || Array.isArray(map.imports)) { fail(file, 'import map needs an imports object'); continue; }
      if (map.scopes !== undefined) fail(file, 'scoped import maps are not supported by this checker');
      for (const [specifier, target] of Object.entries(map.imports)) {
        if (!specifier || /\s/.test(specifier) || typeof target !== 'string' || !(target.startsWith('./') || target.startsWith('../') || (target.startsWith('/') && !target.startsWith('//')))) {
          fail(file, `import map target for ${specifier || '(empty name)'} must be a local module path`);
          continue;
        }
        if (imports.has(specifier)) fail(file, `duplicate import map entry: ${specifier}`);
        if (specifier.endsWith('/') && !target.endsWith('/')) { fail(file, `import map prefix ${specifier} must map to a directory ending in /`); continue; }
        imports.set(specifier, target);
        references.push({ file, value: target, directory: specifier.endsWith('/') });
      }
    }
    if (h1Count !== 1) fail(file, `expected exactly one h1, found ${h1Count}`);
    for (const id of localReferences) if (!ids.has(id)) fail(file, `accessibility reference points to missing id="${id}"`);
    documents.set(file, { ids, imports, entries });
  }

  /** Cache shared references; nested pages may each use the same vendor bundle. */
  async function destinationFor(file, value, { directory = false } = {}) {
    const key = `${file}\0${value}\0${directory}`;
    if (referenceTargets.has(key)) return referenceTargets.get(key);
    const reject = message => { fail(file, message); referenceTargets.set(key, null); return null; };
    if (/^(https?:|mailto:|tel:)/i.test(value)) { referenceTargets.set(key, null); return null; }
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)) return reject(`unsupported generated URL: ${value}`);
    referenceCount += 1;
    let url;
    let pathname;
    try {
      url = new URL(value, `https://local.invalid${base}/${relative(file)}`);
      pathname = decodeURIComponent(url.pathname);
    } catch { return reject(`malformed local URL: ${value}`); }
    if (base && pathname !== base && !pathname.startsWith(`${base}/`)) return reject(`local URL escapes BASE_PATH ${base}: ${value}`);
    let destination = path.resolve(output, `.${pathname.slice(base.length)}`);
    if (destination !== output && !destination.startsWith(`${output}${path.sep}`)) return reject(`local URL escapes the output directory: ${value}`);
    try {
      if (directory) {
        if (!(await stat(destination)).isDirectory()) throw new Error('not a directory');
      } else {
        if ((await stat(destination)).isDirectory()) destination = path.join(destination, 'index.html');
        if (!(await stat(destination)).isFile()) throw new Error('not a file');
      }
      const physical = await realpath(destination);
      if (physical !== physicalOutput && !physical.startsWith(`${physicalOutput}${path.sep}`)) return reject(`local URL resolves outside the output directory: ${value}`);
    } catch { return reject(`missing local destination: ${value}`); }
    if (url.hash && documents.has(destination)) {
      let id;
      try { id = decodeURIComponent(url.hash.slice(1)); }
      catch { return reject(`malformed fragment: ${value}`); }
      if (id && !documents.get(destination).ids.has(id)) return reject(`missing target #${id} in ${relative(destination)}`);
    }
    referenceTargets.set(key, destination);
    return destination;
  }
  for (const { file, value, directory } of references) await destinationFor(file, value, { directory });

  const reachedModules = new Set();
  for (const [file, document] of documents) {
    const pending = [];
    const visited = new Set();
    for (const entry of document.entries) {
      const target = await destinationFor(file, entry);
      if (target) pending.push(target);
    }
    while (pending.length) {
      const module = pending.pop();
      if (visited.has(module)) continue;
      visited.add(module);
      reachedModules.add(module);
      if (!modules.has(module)) { fail(file, `module entry is not a JavaScript module: ${relative(module)}`); continue; }
      for (const specifier of modules.get(module)) {
        let target;
        if (bare(specifier)) {
          const mapped = mappedSpecifier(specifier, document.imports);
          if (mapped === undefined) { fail(file, `unmapped browser module import ${specifier} in ${relative(module)}`); continue; }
          target = await destinationFor(file, mapped);
        } else target = await destinationFor(module, specifier);
        if (target) pending.push(target);
      }
    }
  }
  // Also reject unknown bare imports in copied modules not reached by a page yet.
  for (const [file, specifiers] of modules) {
    if (reachedModules.has(file)) continue;
    for (const specifier of specifiers) {
      if (bare(specifier) && ![...documents.values()].some(document => mappedSpecifier(specifier, document.imports) !== undefined)) fail(file, `unmapped browser module import: ${specifier}`);
    }
  }
  for (const file of files) {
    if (/(^|\/)(README\.md|AGENTS\.md|\.env(?:\..*)?|\.git|content\/)/i.test(relative(file))) fail(file, 'source documentation or private configuration must not be deployed');
  }
  if (errors.length) throw new Error(`Site checks failed:\n${errors.map(message => `  • ${message}`).join('\n')}`);
  return { pages: documents.size, files: files.length, localReferences: referenceCount, basePath: base };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = await checkSite();
    console.log(`Checked ${result.pages} HTML pages, ${result.files} files, and ${result.localReferences} local references (base: ${result.basePath || '/'}).`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
