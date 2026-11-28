import { e, lines, icon } from '../components/helpers.mjs';
import { standardSections, galleryGrid, contactLinks } from '../components/sections.mjs';

/** Pre-render every panel so deep links and history do not depend on a server. */
export function renderPage(context) {
  return context.pages.filter(page => page.slug).map(page => {
    const selected = context.page.slug === page.slug;
    return `<article class="content-panel${selected ? ' is-open' : ''}" data-panel="${e(page.slug)}" aria-labelledby="heading-${e(page.slug)}"${selected ? '' : ' hidden'}>
      <div class="panel-top"><span class="eyebrow">${e(page.eyebrow)}</span><a class="icon-button panel-close" href="${context.urls.page()}" data-route="" aria-label="Close ${e(page.title)}">${icon('close')}</a></div>
      <h2 id="heading-${e(page.slug)}" tabindex="-1">${lines(page.heading)}</h2>
      ${page.intro ? `<p class="panel-intro">${e(page.intro)}</p>` : ''}
      ${page.sceneLink ? `<a class="scene-entry" href="${context.urls.page(page.sceneLink.page)}" data-route="${e(page.sceneLink.page)}" data-travel="${e(page.sceneLink.transition || '')}">${icon('rocket')}<span>${e(page.sceneLink.label)}</span><span class="entry-star" aria-hidden="true">✦</span></a>` : ''}
      ${standardSections(page.sections || [], context)}
      ${page.scene === 'classroom' ? context.classroom.lessons.map(lesson => standardSections([{ type: 'prose', title: lesson.title, paragraphs: lesson.paragraphs }, { type: 'resources', title: 'Resources', ids: lesson.resourceIds }], context)).join('') : ''}
      ${page.slug === 'gallery' ? galleryGrid(context.gallery.photos, context.urls) : ''}
      ${page.slug === 'join' ? contactLinks(context.site) : ''}
    </article>`;
  }).join('');
}
