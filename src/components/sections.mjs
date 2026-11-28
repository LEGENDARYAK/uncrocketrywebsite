import { e, lines, icon, externalAttrs } from './helpers.mjs';

/** Render small, editable field-note sections; all authored strings stay plain text. */
export function standardSections(sections, { urls, resources }) {
  const byId = new Map(resources.resources.map(resource => [resource.id, resource]));
  return sections.map(section => {
    const heading = section.title ? `<h3>${lines(section.title)}</h3>` : '';
    switch (section.type) {
      case 'prose': return `<section class="note-section">${heading}${section.paragraphs.map(text => `<p>${e(text)}</p>`).join('')}</section>`;
      case 'links': return `<section class="note-section">${heading}<div class="link-list">${section.items.map(item => `<a href="${e(urls.href(item.url))}"${externalAttrs(item.url)}><span>${e(item.label || item.title)}</span>${icon('orbit')}</a>`).join('')}</div></section>`;
      case 'resources': return `<section class="note-section">${heading}<div class="resource-list">${section.ids.map(id => byId.get(id)).filter(Boolean).map(item => `<a class="resource-row" href="${e(item.url)}" target="_blank" rel="noopener noreferrer"><span class="resource-symbol">${icon(item.type === 'Video' ? 'play' : 'book')}</span><span><strong>${e(item.title)}</strong><small>${e(item.provider)} · ${e(item.type)}</small></span><span class="sr-only"> (opens in a new tab)</span></a>`).join('')}</div></section>`;
      case 'image': return `<figure class="note-image"><a href="${urls.asset(section.src)}" data-gallery-photo data-caption="${e(section.caption || '')}"><img src="${urls.asset(section.src)}" alt="${e(section.alt)}" loading="lazy" decoding="async"></a>${section.caption ? `<figcaption>${e(section.caption)}</figcaption>` : ''}</figure>`;
      case 'faq': return `<section class="note-section">${heading}${section.items.map(item => `<details><summary>${e(item.question)}${icon('plus')}</summary><p>${e(item.answer)}</p></details>`).join('')}</section>`;
      case 'cta': return `<section class="note-section">${heading}<p>${e(section.description)}</p><a class="solid-button" href="${e(urls.href(section.url))}"${externalAttrs(section.url)}>${e(section.linkLabel || 'Explore')}</a></section>`;
      default: throw new Error(`Unknown section type: ${section.type}`);
    }
  }).join('');
}

/** Real club photographs are opt-in; an empty collection never fabricates events. */
export function galleryGrid(photos, urls) {
  if (!photos.length) return '<div class="gallery-empty"><span aria-hidden="true">✳</span><h3>Photos coming soon.</h3><p>Lorem ipsum dolor sit amet.</p></div>';
  return `<div class="gallery-grid">${photos.map(photo => `<figure><a href="${urls.asset(photo.src)}" data-gallery-photo data-caption="${e(photo.caption || '')}" aria-label="View photo: ${e(photo.alt)}"><img src="${urls.asset(photo.src)}" alt="${e(photo.alt)}" loading="lazy" decoding="async" width="960" height="720"></a>${photo.caption || photo.credit ? `<figcaption>${e(photo.caption || '')}${photo.credit ? `<small>${e(photo.credit)}</small>` : ''}</figcaption>` : ''}</figure>`).join('')}</div>`;
}

/** Contact values have one source of truth and disappear cleanly when left blank. */
export function contactLinks(site) {
  return `<div class="contact-links">${site.socials.map(item => `<a href="${e(item.url)}" target="_blank" rel="noopener noreferrer">${icon(item.icon)}<span>${e(item.label)}</span><span class="sr-only"> (opens in a new tab)</span></a>`).join('')}${site.email ? `<a href="mailto:${e(site.email)}">${icon('mail')}<span>${e(site.email)}</span></a>` : ''}</div>${site.meetingDetails ? `<section class="note-section"><h3>Meet up</h3><p>${e(site.meetingDetails)}</p></section>` : ''}`;
}
