import { e, lines, icon } from './helpers.mjs';

/** Safely embed JSON without allowing text to close a script element. */
const json = value => JSON.stringify(value).replaceAll('<', '\u003c').replaceAll('>', '\u003e').replaceAll('&', '\u0026');

/** A full-window world and real HTML panels share one portable, accessible shell. */
export function layout({ page, body, site, pages, experience, classroom, gallery, resources, urls }) {
  const nav = pages.filter(item => item.navLabel).sort((a, b) => (a.navOrder ?? 100) - (b.navOrder ?? 100));
  const stationNav = nav.filter((item, index) => nav.findIndex(other => other.station === item.station) === index);
  const home = pages.find(item => item.slug === '');
  const title = `${page.title} · ${site.name}`;
  const canonical = site.siteUrl ? new URL(urls.page(page.slug), site.siteUrl).href : '';
  const palette = experience.palettes.find(item => item.id === experience.defaultPalette);
  const config = {
    experience, classroom, resources: resources.resources,
    gallery: { ...gallery, photos: gallery.photos.map(photo => ({ ...photo, src: urls.asset(photo.src) })) },
    sceneStyles: urls.asset('styles/scenes.css'),
    initialPage: page.slug, basePath: urls.base, name: site.name,
    pages: pages.map(({slug,station,title,eyebrow,navLabel,scene = 'launch',view}) => ({slug,station,title,eyebrow,scene,view,label:navLabel || title,url:urls.page(slug)}))
  };
  const themeStyle = ['background', 'ground', 'ink', 'accent', 'secondary', 'glow'].map(key => `--scene-${key}:${palette[key]}`).join(';');
  return `<!doctype html>
<html lang="en" data-motion="reduced" data-palette="${e(palette.id)}" style="${e(themeStyle)}">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="${e(palette.background)}">
  <title>${e(title)}</title><meta name="description" content="${e(page.description || site.description)}">
  ${canonical ? `<link rel="canonical" href="${e(canonical)}">` : ''}
  <meta property="og:type" content="website"><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(page.description || site.description)}">
  <link rel="icon" href="${urls.asset(site.logo)}" type="image/png">
  <link rel="preload" href="${urls.asset('fonts/display-bold.woff')}" as="font" type="font/woff" crossorigin>
  <link rel="stylesheet" href="${urls.asset('styles/main.css')}">
  <script type="importmap">${json({imports:{three:urls.asset('vendor/three.module.js')}})}</script>
  <script id="site-config" type="application/json">${json(config)}</script>
  <script type="module" src="${urls.asset('scripts/main.js')}"></script>
</head>
<body class="world-page${page.slug ? ' panel-open' : ''}">
  <a class="skip-link" href="#main">Skip to content</a>
  <div class="world" data-world>
    <canvas data-world-canvas tabindex="0" aria-label="Interactive rocket landscape. Drag to orbit, scroll to zoom. Arrow keys rotate; plus and minus zoom; R resets. Use the navigation to visit every station."></canvas>
    <div class="world-labels" data-world-labels aria-label="Explore the launch site" hidden>
      ${stationNav.map(item => `<a class="station-label" href="${urls.page(item.slug)}" data-station="${e(item.station)}" data-route="${e(item.slug)}"><span class="station-dot" aria-hidden="true"></span><span class="station-text">${e(item.navLabel)}</span></a>`).join('')}
    </div>
    <span class="world-loading" data-loading>Setting the scene<span aria-hidden="true">…</span></span>
  </div>
  <header class="site-header">
    <a class="brand" href="${urls.page()}" data-route="" aria-label="${e(site.name)}, home"><img src="${urls.asset(site.logo)}" alt="" width="50" height="50"><span>${e(site.shortName)}<small>${e(site.brandSubtitle)}</small></span></a>
    <nav class="site-nav" aria-label="Main navigation">${nav.map(item => `<a href="${urls.page(item.slug)}" data-route="${e(item.slug)}"${page.slug === item.slug ? ' aria-current="page"' : ''}>${e(item.navLabel)}</a>`).join('')}</nav>
  </header>
  <main id="main" tabindex="-1">
    <section class="world-heading" aria-label="${e(site.name)}"><span class="eyebrow">${e(home.eyebrow)}</span><h1>${lines(home.heading)}</h1><p>${e(experience.labels.subtitle)}</p><span class="heading-star" aria-hidden="true">✳</span></section>
    <div class="panel-region" data-panels>${body}</div>
    <noscript><style>[data-loading]{display:none}</style><div class="no-script"><p>The interactive world needs JavaScript. All club pages and resources are available in the navigation.</p></div></noscript>
  </main>
  <div class="scene-interface" data-scene-interface hidden></div>
  <div class="scene-transition" data-scene-transition hidden role="status" aria-live="polite"><span data-transition-label>Preparing the scene</span></div>
  <div class="world-interface" data-world-interface hidden>
    <div class="explore-hint">${icon('hand')}<span>${e(experience.labels.hint)}</span></div>
    <div class="control-bar" role="group" aria-label="Scene controls"><button class="launch-button" data-launch>${icon('rocket')}<span>${e(experience.labels.launch)}</span></button><button class="tool-button" data-reset aria-label="Reset view" title="Reset view">${icon('reset')}</button><button class="tool-button" data-settings-open aria-label="Display settings" title="Display settings">${icon('sliders')}<span>${e(experience.labels.display)}</span></button></div>
    <div class="palette-control" role="group" aria-label="World color palette"><span class="palette-label" data-palette-label>${e(palette.label)}</span><div class="palette-swatches">${experience.palettes.map(item => `<button class="palette-swatch" data-palette-choice="${e(item.id)}" aria-label="${e(item.label)} palette" aria-pressed="${item.id === palette.id}" title="${e(item.label)}" style="--swatch:${e(item.ground)};--swatch-secondary:${e(item.glow)}"></button>`).join('')}</div></div>
  </div>
  <div class="scene-announcement sr-only" data-announcement role="status" aria-live="polite"></div>
  ${settingsDialog()}
  <dialog class="photo-dialog" data-photo-dialog aria-labelledby="photo-caption"><button class="icon-button photo-close" data-photo-close aria-label="Close photo">${icon('close')}</button><img data-photo-image alt=""><p id="photo-caption" data-photo-caption></p><div class="photo-navigation"><button class="text-button" data-photo-previous>Previous</button><button class="text-button" data-photo-next>Next</button></div></dialog>
</body></html>`;
}

/** Native dialog provides focus trapping and Escape without a modal dependency. */
function settingsDialog() {
  const options = [['auto','Auto','Adapts to your device.'],['low','Low','A lighter scene.'],['high','High','More detail and effects.'],['still','Still','Move only when you interact.']];
  return `<dialog class="settings-dialog" data-settings-dialog aria-labelledby="settings-title"><div class="dialog-top"><span class="eyebrow">Make it yours</span><button class="icon-button" data-settings-close aria-label="Close display settings">${icon('close')}</button></div><h2 id="settings-title">SET THE<br>ATMOSPHERE.</h2><fieldset><legend>Graphics</legend><div class="quality-options">${options.map(([value,label,description]) => `<label><input type="radio" name="quality" value="${value}"${value === 'auto' ? ' checked' : ''}><span><strong>${label}</strong><small>${description}</small></span></label>`).join('')}</div></fieldset><label class="motion-setting"><input type="checkbox" data-reduced-motion><span>Reduce motion</span></label><p class="settings-note">Your system’s reduced-motion preference is always respected. Saved on this device.</p><div class="settings-footer"><span data-renderer-status>Preparing the scene</span><button class="text-button" data-settings-reset>Reset</button></div></dialog>`;
}
