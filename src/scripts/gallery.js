/** Enhance normal image links with an accessible dialog; no photos means no work. */
export function initializeGallery() {
  const links = [...document.querySelectorAll('[data-gallery-photo]')];
  const dialog = document.querySelector('[data-photo-dialog]');
  if (!links.length || !dialog || typeof dialog.showModal !== 'function') return;
  const image = dialog.querySelector('[data-photo-image]');
  const caption = dialog.querySelector('[data-photo-caption]');
  const close = dialog.querySelector('[data-photo-close]');
  const previous = dialog.querySelector('[data-photo-previous]');
  const next = dialog.querySelector('[data-photo-next]');
  let active = null;
  let opener = null;
  const visible = () => links.filter(link => !link.closest('[data-panel]')?.hidden);

  /** Preserve author-supplied alt text when showing a full-size photo. */
  function show(link) {
    active = link;
    image.src = link.href;
    image.alt = link.querySelector('img')?.alt || '';
    caption.textContent = link.dataset.caption || image.alt;
    previous.disabled = next.disabled = visible().length <= 1;
  }
  function step(offset) {
    const collection = visible();
    if (collection.length) show(collection[(collection.indexOf(active) + offset + collection.length) % collection.length]);
  }
  for (const link of links) link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    opener = link;
    show(link);
    dialog.showModal();
    close.focus();
  });
  close.addEventListener('click', () => dialog.close());
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  dialog.addEventListener('close', () => opener?.focus());
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowRight' ? 1 : -1);
    }
  });
}
