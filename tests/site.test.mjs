import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUrls, escapeHtml } from '../src/components/helpers.mjs';
import { loadContent, PROJECT_ROOT, validateContent } from '../scripts/validation.mjs';
import { buildSite } from '../scripts/build.mjs';
import { checkSite } from '../scripts/check.mjs';
import { startServer } from '../scripts/serve.mjs';

/** Isolate build fixtures and always remove them, including after a failed test. */
async function temporary(testContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'unc-rocketry-test-'));
  testContext.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('host-independent page and asset URLs work at a root and repository path', () => {
  const root = createUrls('');
  const project = createUrls('/club-website/');
  assert.equal(root.page(), '/');
  assert.equal(root.page('learn'), '/learn/');
  assert.equal(project.page(), '/club-website/');
  assert.equal(project.page('learn'), '/club-website/learn/');
  assert.equal(project.asset('images/club-logo.png'), '/club-website/images/club-logo.png');
  assert.equal(project.asset('vendor/three.module.js'), '/club-website/vendor/three.module.js');
  assert.equal(project.href('/learn/#heading-learn'), '/club-website/learn/#heading-learn');
  assert.equal(project.href('https://example.org/resource'), 'https://example.org/resource');
  assert.equal(project.href('#main'), '#main');
  assert.throws(() => createUrls('/../elsewhere'), /BASE_PATH/);
  assert.throws(() => project.asset('../README.md'), /Invalid local asset/);
  assert.throws(() => project.href('javascript:alert(1)'), /Unsupported link/);
});

test('plain content cannot introduce HTML elements or attribute delimiters', () => {
  const escaped = escapeHtml('<img src=x onerror="alert(1)"> & \'');
  assert.equal(escaped, '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;');
  assert.ok(!escaped.includes('<'));
});

test('validation accepts the shipped world content and rejects executable source URLs', () => {
  const content = loadContent();
  assert.doesNotThrow(() => validateContent(content));
  content.resources.resources[0].url = 'javascript:alert(1)';
  assert.throws(() => validateContent(content), /resources\.resources\[0\]\.url/);
});

test('validation rejects duplicate, traversing, reserved, and unknown-station routes', () => {
  const duplicate = loadContent();
  duplicate.pages.push({ ...duplicate.pages.find(page => page.slug === 'learn') });
  assert.throws(() => validateContent(duplicate), /duplicate route/);
  const content = loadContent();
  const page = content.pages.find(item => item.slug === 'club');
  page.slug = '../outside';
  assert.throws(() => validateContent(content), /lowercase words/);
  page.slug = 'vendor';
  assert.throws(() => validateContent(content), /reserved/);
  page.slug = 'club';
  page.station = 'unimplemented-observatory';
  assert.throws(() => validateContent(content), /unknown station/);
});

test('palette configuration rejects invalid CSS colors and unresolved or duplicate IDs', () => {
  const original = loadContent();
  const color = structuredClone(original);
  color.experience.palettes[0].background = '#fff;display:none';
  assert.throws(() => validateContent(color), /experience\.palettes\[0\]\.background.*#RRGGBB/);
  const duplicate = structuredClone(original);
  duplicate.experience.palettes.push({ ...duplicate.experience.palettes[0] });
  assert.throws(() => validateContent(duplicate), /unique lowercase hyphenated ID/);
  const missing = structuredClone(original);
  missing.experience.defaultPalette = 'missing';
  assert.throws(() => validateContent(missing), /defaultPalette.*existing palette ID/);
});

test('resource sections cannot silently discard an unresolved catalog reference', () => {
  const content = loadContent();
  const section = content.pages.find(page => page.slug === 'learn').sections.find(item => item.type === 'resources');
  const referencedId = section.ids[0];
  content.resources.resources = content.resources.resources.filter(item => item.id !== referencedId);
  assert.throws(() => validateContent(content), /unknown resource ID/);
});

test('scene links and classroom lessons resolve to editable pages, stations, and resources', () => {
  const original = loadContent();
  const missingPage = structuredClone(original);
  missingPage.pages.find(page => page.slug === 'learn').sceneLink.page = 'missing-room';
  assert.throws(() => validateContent(missingPage), /sceneLink.page.*existing page/);
  const unknownScene = structuredClone(original);
  unknownScene.pages.find(page => page.slug === 'classroom').scene = 'unsupported-room';
  assert.throws(() => validateContent(unknownScene), /scene.*launch or classroom/);
  const wrongWorld = structuredClone(original);
  wrongWorld.pages.find(page => page.slug === 'gallery').scene = 'classroom';
  assert.throws(() => validateContent(wrongWorld), /view.*gallery in the launch scene/);
  const unknownView = structuredClone(original);
  unknownView.pages.find(page => page.slug === 'gallery').view = 'unsupported-view';
  assert.throws(() => validateContent(unknownView), /view.*gallery in the launch scene/);
  const missingResource = structuredClone(original);
  missingResource.classroom.lessons[0].resourceIds.push('missing-video');
  assert.throws(() => validateContent(missingResource), /classroom.lessons\[0\].resourceIds.*unknown resource ID/);
  const duplicateStation = structuredClone(original);
  duplicateStation.classroom.lessons[1].hotspot = duplicateStation.classroom.lessons[0].hotspot;
  assert.throws(() => validateContent(duplicateStation), /hotspot.*unique supported classroom station/);
});

test('gallery image descriptions and containment are required', () => {
  const content = loadContent();
  content.gallery.photos.push({ src: 'images/club-logo.png', alt: '' });
  assert.throws(() => validateContent(content), /gallery\.photos\[0\]\.alt/);
  content.gallery.photos[0] = { src: '../README.md', alt: 'A description does not permit a path escape.' };
  assert.throws(() => validateContent(content), /safe path inside public/);
});

test('unsupported sections and nonexistent or traversing internal destinations fail clearly', () => {
  const content = loadContent();
  const page = { slug: 'extra', template: 'world', station: 'club', title: 'Extra', description: 'Extra page.', heading: 'More', intro: '', sections: [{ type: 'iframe' }] };
  content.pages.push(page);
  assert.throws(() => validateContent(content), /unsupported section: iframe/);
  page.sections = [{ type: 'cta', title: 'Next', description: 'Lorem ipsum.', url: '/missing/' }];
  assert.throws(() => validateContent(content), /local destination does not exist/);
  page.sections[0].url = '/%2e%2e/learn/';
  assert.throws(() => validateContent(content), /path traversal/);
  page.sections = [{ type: 'links', title: 'Explore', items: [{ title: 'Field guide', url: '/learn/' }, { label: 'Contact', url: '/join/' }] }];
  assert.doesNotThrow(() => validateContent(content));
});

test('root and GitHub project builds resolve panels, fonts, import maps, and Three modules', async context => {
  const temp = await temporary(context);
  for (const basePath of ['', '/rocketry-site']) {
    const outputDir = path.join(temp, basePath ? 'project-build' : 'root-build');
    const result = await buildSite({ outputDir, basePath });
    assert.equal(result.pages, 7);
    const checked = await checkSite({ outputDir, basePath });
    assert.equal(checked.pages, 8); // Seven content routes and a real static 404 page.
    assert.ok(checked.localReferences > 50);
    const home = await readFile(path.join(outputDir, 'index.html'), 'utf8');
    assert.ok(home.includes(`href="${basePath}/learn/"`));
    assert.ok(home.includes(`src="${basePath}/scripts/main.js"`));
    const importMap = JSON.parse(home.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
    assert.equal(importMap.imports.three, `${basePath}/vendor/three.module.js`);
    assert.ok((await readFile(path.join(outputDir, 'vendor/three.core.js'), 'utf8')).length > 0);
    assert.match(await readFile(path.join(outputDir, 'vendor/three.LICENSE.txt'), 'utf8'), /MIT License/);
    const learn = await readFile(path.join(outputDir, 'learn/index.html'), 'utf8');
    assert.ok(learn.includes('https://www.youtube.com/watch?v='));
    assert.match(learn, /data-panel="learn"/);
    assert.match(learn, /data-route="classroom" data-travel="launch"/);
    const classroom = await readFile(path.join(outputDir, 'classroom/index.html'), 'utf8');
    assert.ok(classroom.includes('Rocket anatomy'));
    const configuration = JSON.parse(home.match(/<script id="site-config" type="application\/json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(configuration.sceneStyles, `${basePath}/styles/scenes.css`);
    assert.equal(configuration.pages.find(page => page.slug === 'classroom').scene, 'classroom');
    assert.equal(configuration.pages.find(page => page.slug === 'gallery').scene, 'launch');
    assert.equal(configuration.pages.find(page => page.slug === 'gallery').view, 'gallery');
    assert.equal(configuration.experience.defaultPalette, 'after-hours');
    assert.ok(!home.includes('<link rel="stylesheet" href="' + basePath + '/styles/scenes.css"')); // Interior CSS is lazy.
    await assert.rejects(readFile(path.join(outputDir, 'README.md')), /ENOENT/);
    await assert.rejects(readFile(path.join(outputDir, 'new-page/index.html')), /ENOENT/);
  }
});

test('a new page, resource section, and populated gallery build without renderer edits', async context => {
  const temp = await temporary(context);
  const fixture = path.join(temp, 'source');
  await mkdir(fixture);
  // Geometry is source code: fixtures no longer depend on the old src/art folder.
  for (const directory of ['content', 'public', 'src/styles', 'src/scripts']) {
    await cp(path.join(PROJECT_ROOT, directory), path.join(fixture, directory), { recursive: true });
  }
  const extra = JSON.parse(await readFile(path.join(fixture, 'content/pages/_example.json'), 'utf8'));
  Object.assign(extra, { slug: 'outreach', title: 'Outreach', navLabel: 'Outreach' });
  extra.sections.push({ type: 'image', src: 'images/club-logo.png', alt: 'The Rocketry at UNC club mark.' });
  extra.sections.push({ type: 'resources', title: 'Try a simulation', ids: ['simulate-first'] });
  await writeFile(path.join(fixture, 'content/pages/outreach.json'), JSON.stringify(extra));
  await writeFile(path.join(fixture, 'content/gallery.json'), JSON.stringify({ photos: [{ src: 'images/club-logo.png', alt: 'The club mark.', caption: 'A test photo entry.', category: 'Club life', credit: 'Club' }] }));
  const siteFile = path.join(fixture, 'content/site.json');
  const site = JSON.parse(await readFile(siteFile, 'utf8'));
  site.socials = site.socials.filter(social => social.label !== 'Instagram');
  await writeFile(siteFile, JSON.stringify(site));
  const outputDir = path.join(temp, 'extended-build');
  const built = await buildSite({ root: fixture, outputDir, basePath: '/club' });
  assert.equal(built.pages, 8);
  await checkSite({ root: fixture, outputDir, basePath: '/club' });
  const outreach = await readFile(path.join(outputDir, 'outreach/index.html'), 'utf8');
  assert.match(outreach, /href="\/club\/outreach\/"/);
  assert.match(outreach, /The field guide/); // A title-based link from the copyable example.
  assert.match(outreach, /Try a simulation/);
  assert.ok(!outreach.includes('https://www.instagram.com/rocketryatunc/'));
  assert.match(await readFile(path.join(outputDir, 'gallery/index.html'), 'utf8'), /A test photo entry\./);
  const configuration = JSON.parse(outreach.match(/<script id="site-config" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(configuration.gallery.photos[0].src, '/club/images/club-logo.png');
});

test('output checks detect missing assets, vendor dependencies, and per-page import mappings', async context => {
  const temp = await temporary(context);
  const outputDir = path.join(temp, 'broken-build');
  await buildSite({ outputDir, basePath: '' });
  for (const relative of ['fonts/display-bold.woff', 'vendor/three.core.js', 'styles/scenes.css', 'scripts/scenes/classroom.js']) {
    const file = path.join(outputDir, relative);
    const original = await readFile(file);
    await rm(file);
    await assert.rejects(checkSite({ outputDir, basePath: '' }), error => error.message.includes('missing local destination') && error.message.includes(path.basename(relative)));
    await writeFile(file, original);
  }
  const homeFile = path.join(outputDir, 'index.html');
  const home = await readFile(homeFile, 'utf8');
  const badTarget = home.replace('"three":"/vendor/three.module.js"', '"three":"/vendor/missing.module.js"');
  assert.notEqual(badTarget, home);
  await writeFile(homeFile, badTarget);
  await assert.rejects(checkSite({ outputDir, basePath: '' }), /missing local destination.*missing\.module\.js/);
  await writeFile(homeFile, home.replace('"three":"/vendor/three.module.js"', ''));
  await assert.rejects(checkSite({ outputDir, basePath: '' }), /index\.html: unmapped browser module import three/);
});

test('the static server respects a project prefix, HEAD, true 404s, and file containment', async context => {
  const temp = await temporary(context);
  const outputDir = path.join(temp, 'served-build');
  await buildSite({ outputDir, basePath: '/test-club' });
  const server = await startServer({ directory: outputDir, basePath: '/test-club', host: '127.0.0.1', port: 0, quiet: true });
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(`${origin}/test-club/learn/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const font = await fetch(`${origin}/test-club/fonts/display-bold.woff`, { method: 'HEAD' });
  assert.equal(font.status, 200);
  assert.equal(await font.text(), '');
  assert.ok(Number(font.headers.get('content-length')) > 0);
  for (const pathname of ['/test-club/missing/', '/learn/', '/test-club/%2e%2e/README.md']) {
    const response = await fetch(origin + pathname);
    assert.equal(response.status, 404, pathname);
    assert.match(await response.text(), /name="robots" content="noindex"/);
  }
  const invalidMethod = await fetch(`${origin}/test-club/`, { method: 'POST' });
  assert.equal(invalidMethod.status, 405);
});
