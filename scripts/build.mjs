import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createUrls, escapeHtml as e } from '../src/components/helpers.mjs';
import { layout } from '../src/components/layout.mjs';
import { renderPage } from '../src/pages/index.mjs';
import { loadContent, PROJECT_ROOT, validateContent, validateExternalUrl } from './validation.mjs';

/** A standalone static error page works with GitHub Pages' native 404 handling. */
function notFound(site, urls) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page not found · ${e(site.name)}</title><link rel="stylesheet" href="${urls.asset('styles/main.css')}"><link rel="icon" href="${urls.asset(site.logo)}" type="image/png"></head><body class="error-page"><a class="brand" href="${urls.page()}"><img src="${urls.asset(site.logo)}" alt="" width="48" height="48"><span>${e(site.name)}</span></a><main><h1>OFF<br>TRAJECTORY.</h1><p>That page is outside our orbit.</p><a class="solid-button" href="${urls.page()}">Back to the launch site</a></main></body></html>`;
}

/**
 * Generate a portable HTML site. Validation and staging happen before replacement,
 * so a typo in an editable file leaves the previous successful build untouched.
 */
export async function buildSite({ root = PROJECT_ROOT, outputDir = path.join(root, 'dist'), basePath = process.env.BASE_PATH || '', siteUrl = process.env.SITE_URL || '' } = {}) {
  const output = path.resolve(outputDir);
  const sourceRoot = path.resolve(root);
  if (output === sourceRoot || sourceRoot.startsWith(`${output}${path.sep}`)
    || ['src', 'content', 'public', 'scripts', 'tests', 'node_modules', '.git', '.github', '.openai'].includes(path.basename(output))) {
    throw new Error('Build output must be a separate generated directory, normally dist/.');
  }
  const content = validateContent(loadContent(root), { root });
  const urls = createUrls(basePath);
  if (siteUrl && !validateExternalUrl(siteUrl, { originOnly: true })) throw new Error('SITE_URL must be an http(s) origin without a path prefix. Use BASE_PATH for the prefix.');
  const site = siteUrl ? { ...content.site, siteUrl } : content.site;
  const context = { ...content, site, urls };
  await mkdir(path.dirname(output), { recursive: true });
  let existing = [];
  try { existing = await readdir(output); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (existing.length && !existing.includes('.nojekyll') && output !== path.join(sourceRoot, 'dist')) throw new Error('Refusing to replace a nonempty custom output directory without a generated .nojekyll marker.');
  const staging = await mkdtemp(path.join(path.dirname(output), '.unc-build-'));
  try {
    await cp(path.join(root, 'public'), staging, { recursive: true });
    await cp(path.join(root, 'src/styles'), path.join(staging, 'styles'), { recursive: true });
    await cp(path.join(root, 'src/scripts'), path.join(staging, 'scripts'), { recursive: true });
    // Self-host the pinned dependency; no CDN or runtime network request is required.
    const three = path.join(PROJECT_ROOT, 'node_modules/three');
    await mkdir(path.join(staging, 'vendor'));
    for (const file of ['three.module.js', 'three.core.js']) {
      await cp(path.join(three, 'build', file), path.join(staging, 'vendor', file));
    }
    await cp(path.join(three, 'LICENSE'), path.join(staging, 'vendor/three.LICENSE.txt'));
    for (const page of content.pages) {
      const pageContext = { ...context, page };
      const html = layout({ ...pageContext, body: renderPage(pageContext) });
      const directory = path.join(staging, page.slug);
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, 'index.html'), html);
    }
    await writeFile(path.join(staging, '404.html'), notFound(site, urls));
    await writeFile(path.join(staging, '.nojekyll'), '');
    await rm(output, { recursive: true, force: true });
    await rename(staging, output);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  return { outputDir: output, basePath: urls.base, pages: content.pages.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = await buildSite();
    console.log(`Built ${result.pages} pages into ${result.outputDir} (base: ${result.basePath || '/'}).`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
