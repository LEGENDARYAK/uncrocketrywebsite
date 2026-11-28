# Development instructions for Rocketry at UNC

This is the UNC–Chapel Hill Rocketry Club website. Read `README.md`, `package.json`, and the affected source/content before changing it. Follow the user's current request, preserve unrelated work, and keep routine content editable by future officers.

## Current design direction

The current iteration keeps the Monolith-inspired launch landscape, independently loaded classroom, and an in-world gallery television. Preserve the playful full-viewport exploration, procedural geometry, shaders, hover lighting, and brief content. The default is purple **After hours**, with Daydream, Sundown, and navy Deep space alternatives. Keep these as live palettes within the 3D experience.

The launch site's astronaut is visibly gray across palettes. Club connects to that astronaut, Contact to the left satellite dish, and Learn to the right launch controller. Learn's **Board the classroom** action launches before entering the classroom. Gallery approaches a television already in the launch world, locks the camera, and powers its screen on after arrival. Do not replace that journey with a separate gallery scene or renderer. The TVs stay dark in the normal launch view, with no projected gallery HTML. Keep the classroom's real route without adding a redundant top-navigation item unless requested.

The scene is built from Three.js geometry. **Do not introduce AI-generated scene artwork, backgrounds, models, or textures.** The user allowed only very small components as exceptions; use code-native geometry, procedural effects, the supplied club logo, and authorized photographs for the current site. Reference inspiration does not authorize copying Monolith assets, code, models, or screenshots.

Body copy is deliberately brief lorem ipsum until the user supplies the details. Keep essential headings, the club identity, resource titles, and supplied contact links. Do not expand the site with unsolicited marketing copy or invent club achievements to fill space.

## Content principles

- The club primarily focuses on high-power rocketry; model rocketry remains an important educational entry point.
- Keep officer-editable text, links, photo metadata, and page definitions in `content/`. Shared identity/contact data belongs in `content/site.json`; resources in `content/resources.json`; photos in `content/gallery.json`; classroom lesson copy/order/resource references in `content/classroom.json`.
- JSON values are plain text, not trusted HTML or Markdown. A different content format requires deliberate parsing, escaping, validation, and documentation.
- Never invent flight records, dates, meeting locations, officers, sponsors, certifications, competition results, or contact addresses. Optional email and meeting fields remain absent until supplied.
- Resource URLs and titles are meaningful even while body copy is placeholder text. Retain providers, source titles, and verification notes. Prefer primary NASA, NAR, manufacturer, and OpenRocket sources; verify changed video links.
- Model-rocketry guidance should support commercial kits, certified motors, and appropriate supervision. Do not add motor-making instructions or imply that a simulation grants launch authorization.
- Distinguish visual scene objects from real club photography. An empty gallery must remain honest and functional.
- The gallery has one scrollable HTML page on the main TV. Render the complete photo array without a six-item limit or wall paging. Support a larger on-screen selection, captions/credits, Previous/Next, and Back to photos with preserved grid scroll. Missing images need an honest unavailable state.
- Classroom topics currently cover anatomy, stability, recovery, and launch day. Preserve commercial-kit/certified-motor safety boundaries when replacing placeholder lesson copy.

## Architecture

- Node.js 22+, ES modules. Three.js `0.187.0` is the single pinned npm dependency. Use `npm ci` for a clean installation; commit the lockfile when intentionally changing dependencies.
- `scripts/build.mjs` discovers `content/pages/*.json`, ignores `_`-prefixed filenames, and creates `dist/`. It also makes the pinned Three module available locally through the site's import map. Keep runtime loading independent of external CDNs.
- All current pages use `template: "world"` with a `station`, headings, and reusable sections. Optional `scene` is `launch` or `classroom`; omission means `launch`. Gallery uses `scene: "launch"` with `view: "gallery"`. The only supported view is currently Gallery within launch. Navigation derives from `navLabel` and `navOrder`; do not maintain a duplicate list.
- `sceneLink: { page, label, transition? }` creates a real link to an existing page slug. `launch` is the supported transition value. The Learn page links to `classroom` this way; the classroom page omits `navLabel`. Keep `_example.json` a copyable ordinary page that needs no scene code changes.
- Supported sections are `prose`, `links`, `resources`, `image`, `faq`, and `cta`. Link items accept `title` or `label` plus `url`; resource sections reference central catalog IDs. Keep `_example.json`, validation, rendering, and README examples synchronized when the schema changes.
- Pages use launch-site station IDs `rocket`, `club`, `projects`, `learn`, `gallery`, and `join`. Classroom lesson hotspots are separately validated as `lesson-anatomy`, `lesson-stability`, `lesson-recovery`, and `lesson-launch`. Lessons have unique IDs/hotspots, plain paragraphs, and `resourceIds` referencing the central catalog. A new physical station requires geometry, picking/target configuration, validation, and a visible navigation alternative.
- `src/components/` owns helpers, layout, and section rendering. `src/pages/index.mjs` assembles content pages. Avoid duplicated HTML or one-off renderers where a reusable section is sufficient.
- `src/scripts/world.js` owns the launch landscape and its named Gallery view. `models/television.js` builds reusable TV geometry and power state. `src/scripts/scenes/classroom.js` owns the classroom model, material behavior, views, and surface definitions. Keep neutral astronaut materials fixed when recoloring palettes.
- `classroom-ui.js` owns the HTML lesson board, tabs, source links, and requested video players. `gallery-ui.js` owns the projected scrolling photo page, captions, selection, and detail controls. These modules use `scene-dom.js` for safe element creation, surface homographies, hotspot placement, and the YouTube embed allowlist.
- `postprocess.js` owns GPU shimmer and the finishing pass. `experience.js` owns renderer/camera/input/lifecycle and accepts a `worldFactory`. `software-renderer.js` draws that same scene in Canvas2D. Do not place classroom/gallery imports or content routing in the engine.
- `main.js` owns routes/history, cancellable entry transitions, lazy imports, active UI/world disposal, preferences, and global controls. Exactly one world/renderer may be active. Launch↔classroom changes construct a fresh canvas/engine and dispose the old world; launch↔Gallery changes reuse the existing launch renderer and canvas. `activeScene` is the physical world, `activeView` the optional Gallery view. `body.dataset.world` records the physical world; `body.dataset.scene` selects interface styles.
- Classroom model/UI and Gallery UI load only when requested. The TV geometry is part of launch. `scenes.css` loads on the first classroom/Gallery visit and imports `classroom.css` and `gallery.css`. Keep rules scoped; do not eagerly import these styles into the launch stylesheet or assume each has an independent CSS network request.
- `content/experience.json` centralizes experience and palette configuration. Palette IDs are unique, the default resolves to one of them, and each color is a six-digit `#RRGGBB` value. `src/styles/tokens.css` centralizes interface tokens. Prefer configurable values over repeating hardcoded palette colors across modules.
- The v3 preference key is `unc-rocketry-world-v3`. If it is absent, migrate only quality/reduced-motion choices from v2; start with the revised default palette. Honor a saved v3 palette thereafter. Storage failure must not block visiting or changing settings.
- `public/` is copied as static assets. It contains the uploaded logo, manually added photos, fonts, and their licenses.
- Never treat a direct edit to `dist/` as the source of a change. Modify source and rebuild.

Use clear function names and comment lifecycle, coordinate-system, shader, performance, and accessibility decisions that are not obvious from the code. Keep modules small enough to follow. A new dependency should meet a concrete requirement and reduce total complexity; document its impact and update installation/build instructions.

### Scene and surface contracts

- `worldFactory({ palette })` is synchronous after the caller resolves its dynamic import. It returns `scene`, `targets`, `hotspots`, `update`, `setPalette`, and `dispose`; optional `cameraConfig`, `views`, and `surfaces` configure the shared engine.
- `update(dt, time, { hovered, launchProgress, reducedMotion, pointer, focused, viewSettled })` describes the scene's pose without starting its own recurring animation loop. Its settled value describes the frame being drawn. `dispose()` releases geometry, materials, textures, and shadow targets.
- `cameraConfig` supports a target array, yaw/polar/zoom, `viewHeight`, `minWidth`, min/max yaw/polar/zoom, and horizontal/vertical shifts. Angles are radians; positive screen-shift fractions move the model right/down. `resetView()` restores these defaults.
- Named `views` provide `{ target, yaw, polar, zoom?, frame?, distance?, lockControls? }`; `frame: [width, height]` fits within responsive safe margins. `distance` moves the orthographic camera physically closer while preserving frame size. Gallery uses this to keep other landscape objects behind the camera. `lockControls` blocks canvas gestures, camera keys, and picking; semantic controls and native scrolling remain usable. Reset/ordinary focus must unlock and restore the normal distance. Explicit named views and `focus(id, { zoom })` may exceed manual orbit limits.
- `getState()` supplies `controlsLocked` and `viewSettled`; `onState` reports arrival only after rendering and projecting the destination frame. Focus/reset/resize invalidate arrival. Gate the gallery's physical power and HTML visibility on `focused === 'gallery' && viewSettled`, never on a guessed timeout.
- A surface is `{ id, object, width, height }`, centered in local XY with +Z normal. `onSurfaces` sends full-precision TL/TR/BR/BL screen corners, visibility, and average NDC depth. UI uses `applySurface()` rather than reconstructing camera math or rounding corners. Invalid, back-facing, tiny, and offscreen surfaces remain hidden/inert.
- The focused mobile blackboard and gallery TV may use deliberate flat reading layouts. Preserve CSS overrides and accessible HTML instead of forcing tiny perspective text on phones. Classroom labels and the board have separate stacking contexts: Room view puts labels above the board; Blackboard view raises the board and hides those labels. Keep navigation above both.
- `onLaunchComplete` runs once after the lifted pose has rendered, or after stationary ignition for reduced motion, before reset. Engine reset, destruction, or motion-policy cancellation must not fire a stale completion. Root routing owns any decision to continue a requested trip after an animation is cancelled.
- UI modules must dispose listeners, pending work, DOM surfaces, and iframes. Navigation abort/generation guards prevent an outdated load or callback from mounting an old room.

## Navigation and portable hosting

- Preserve the full-viewport world and panel experience while generating actual HTML routes for each content page. A direct visit, refresh, browser history action, or JavaScript failure must not require an unavailable server rewrite.
- The same source must work at `/` and a GitHub project prefix such as `/rocketry-site/`.
- `/classroom/` and `/gallery/` must support direct visits, refresh, and Back/Forward independently of departure animations. Generate lesson/resource and photo HTML fallbacks for unavailable JavaScript or failed optional scene loading.
- Use the shared base-path helper for local page URLs, images, fonts, CSS, modules, vendor imports, and requests. Do not hardcode the preview hostname or manually prefix content links.
- Preserve `BASE_PATH` and `SITE_URL` as separate path-prefix and origin settings. Avoid double-prefixing already transformed URLs.
- Keep the GitHub Pages workflow aligned with the real install/build/check/test commands and `dist/` output. A backend must not become necessary for ordinary text/photo edits.
- Preserve existing host metadata and Site identity when updating a deployment. Hosting configuration is separate from content and scene behavior.

## Safe rendering and validation

- Escape all content text and attributes through shared helpers. Validate protocols and local paths before rendering links. Do not permit executable URL schemes from content.
- Validate page slugs, duplicate IDs/routes, section/template/station values, resource references, required alt text, and paths that escape asset locations.
- Validate scene values, sceneLink destinations/transitions, lesson IDs/hotspots/resource references, and palette IDs/colors. Keep plain text escaping at both generated-HTML and runtime-DOM boundaries.
- Prefer text nodes and DOM properties for visitor-controlled values. Do not use raw `innerHTML` for user input or unescaped captions.
- Keep secrets, credentials, arbitrary evaluation, and private data out of static output.
- Retain normal source links for educational resources. Classroom YouTube embeds are requested functionality: create a privacy-enhanced iframe only after Watch, using `safeYouTubeEmbed()`'s exact-host/video-ID allowlist. Keep Open on YouTube available, and remove the player on lesson change, room reset, or scene exit. Do not eagerly load players or permit arbitrary iframe URLs.

## Graphics, accessibility, and performance

- Preserve quality modes **Auto, Low, High, Still**, stored preferences, and reduced-motion support. The system reduced-motion preference must be respected.
- Still/reduced-motion modes must stop continuous idle animation while leaving deliberate controls and content navigation usable. Avoid merely hiding an active render loop.
- Classroom entry, lessons, and gallery navigation must remain usable in these modes. Shorten scene transitions and use stationary ignition; do not strand a visitor waiting for a disabled animation.
- Bound pixel density, total canvas resolution, frame rate, shadow/postprocessing cost, and geometry complexity. Pause rendering when the document is hidden. Dispose of replaced GPU resources and event listeners.
- Review large floors, solid screen frames, and overlapping triangles in the software renderer: its painter sorting can expose geometry artifacts even when WebGL depth testing looks correct. Fix model topology/subdivision where appropriate; do not replace the scene with a poster or substitute artwork for photos.
- Auto should use a conservative budget for constrained environments. Do not force maximum quality on phones or low-power devices.
- Handle WebGL unavailability, compilation failure, context loss, resizing, and blocked local storage gracefully. The software fallback should use the same scene geometry and preserve interaction with simpler shading.
- Shader callbacks mark GPU failure; recovery happens outside compilation/rendering through the shared canvas replacement path. Do not dispose the renderer from inside its shader callback, or catch software errors into an endless retry loop.
- Navigation and essential information cannot exist only inside the canvas. Keep real anchors, semantic headings/landmarks, visible focus, a skip link, useful labels, and meaningful no-JavaScript content.
- Make scene destinations reachable by the visible navigation. Hover effects are enhancements; touch users and keyboard users need equivalent ways to act.
- Preserve mouse/one-finger orbit, wheel/two-finger zoom, and focused-canvas arrow-key, `+`/`-`, and `R` controls outside locked views. Manual zoom-out stops at 0.86 in launch and 0.90 in classroom; keep some exploration room and preserve independent named-view fitting. Pointer cancellation or a pinch must not accidentally activate a station.
- UI owns contextual controls: lesson-tab arrows/Home/End; native gallery scrolling and detail controls; Escape from video to lesson, lesson to room, or photo to grid, then launch site. Global Reset and canvas R leave Gallery and unlock the camera. Preserve native scrolling/editable controls and remove event handlers on exit; do not install gallery-wide wheel paging.
- Use buttons for actions and anchors for destinations. Panels/dialogs need accessible names, Escape behavior, sensible focus entry, and focus return on dismissal. Avoid keyboard traps and hidden focusable content.
- Do not rely only on color, animation, or tiny floating labels to communicate state. Check text contrast in every palette and retain usable touch targets at narrow widths.
- Do not add strobing, autoplay audio, scroll hijacking, or a blocking cinematic intro.
- Gallery empty and populated states must both work. Additional content pages and longer resource titles must not break the panel layout.
- Photos and lessons remain semantic HTML attached to projected surfaces. Hidden surfaces and hotspots must not remain keyboard-focusable. Preserve image alt text, caption/credit access, and usable focused layouts at mobile widths.
- Keep the launch animation clearly an expressive interaction, not an engineering simulation or prediction of a real club rocket.

Shader source checks, software fallback, and screenshots do not establish frame rate or battery life on untested hardware. The review environment has no WebGL context; its visual review does not verify GPU shader appearance or actual context-loss recovery. In-board video playback also requires a real playback check, beyond URL validation and iframe creation. Describe verification accurately and use a WebGL-capable browser and real devices for substantial graphics changes.

## Verification and handoff

Use the commands in `package.json`:

```bash
npm ci
npm run build
npm run check
npm test
```

Do not rerun dependency installation unnecessarily when the lockfile is unchanged. Keep testing proportionate to the remaining risk.

- Focus automated tests on meaningful regressions: base-path behavior, validation, escaping, content references, and interaction logic. Do not add tests that merely mirror an implementation.
- After layout, rendering, or interaction changes, inspect the production output at desktop and narrow widths. Exercise the affected scene objects, visible navigation, direct nested URLs, browser history, settings, and panel controls.
- Exercise Learn → launch → classroom, Gallery entry/exit without canvas replacement, interrupted travel, direct URLs, browser history, lesson/video reset, and repeated world changes. Confirm changing physical worlds disposes old canvases/media/listeners; confirm exiting Gallery removes its DOM and unlocks the existing engine.
- For routing/import changes, verify root and non-empty base-path builds, including vendor modules, lazy scene/UI imports, interior CSS imports, and nested-page assets.
- For graphics changes, review the actual WebGL path where available, software fallback, Still mode, reduced motion, resize, hidden-document behavior, and keyboard access. Verify interactions as well as screenshots.
- Check external video playback when links change. Be clear when network/tool limitations prevent that check.
- Keep camera/surface regressions meaningful: factory defaults/reset, responsive frame fit, explicit entry zoom, corner order/transforms/subpixel movement, invalid-surface hiding, safe media URLs, and completion/cancellation behavior. Do not substitute geometry-count assertions for functional coverage.
- Update README paths, schemas, controls, architecture notes, and hosting instructions whenever implementation changes them.
- Report the result, what was checked, and material limitations. Follow the user's authorization and active hosting workflow; this file imposes no additional approval gate.

## Attribution and future features

Preserve Three.js and font licenses with redistributed files. The user-supplied club logo and future photographs are not automatically covered by a source-code license.

Keep future additions tied to the requested scope. A sending form, login, live calendar, analytics, or editing dashboard needs a deliberate product/service choice and real implementation. Do not add decorative controls that falsely appear functional. Keep the core world and manually editable content portable as the site grows.
