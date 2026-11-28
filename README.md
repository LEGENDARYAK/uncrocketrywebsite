# Rocketry at UNC — launch site, classroom, and gallery TV

An interactive Three.js website for the UNC–Chapel Hill Rocketry Club. The launch landscape leads to concise club panels, a separate rocket classroom, and a television with a scrollable photo gallery. Geometry, lighting, and hover effects give the site its exploratory retro science-fiction character. The initial **After hours** palette uses purple terrain, warm cream, and bright accents; three other palettes are available.

**This iteration deliberately uses brief lorem ipsum body copy.** The club name, main headings, supplied contact links, and educational resource titles are real; descriptions are placeholders for officers to replace later. No AI-generated artwork is used in the scene, and the supplied club logo is preserved.

Content remains in ordinary JSON files. The build produces static HTML, CSS, JavaScript, fonts, and images, suitable for GitHub Pages. Three.js is the only npm dependency, pinned to **0.187.0** and served locally with the fonts. The classroom model/UI and gallery UI load only when entered. The gallery TV itself belongs to the launch world. There is no database, content-management service, or application server to maintain. YouTube players are requested only after a visitor chooses a Watch action.

## Run locally

Install **Node.js 22 or newer**, open a terminal in this project, and run:

```bash
npm ci
npm run dev
```

Open the local URL printed in the terminal. The development command watches `content/`, `src/`, and `public/`, rebuilds after changes, and reports errors. Refresh the browser after a successful rebuild.

For a production build and local preview:

```bash
npm run build
npm run check
npm test
npm run preview
```

Use the local HTTP server; opening `dist/index.html` directly does not provide the URL and module behavior the site expects. `dist/` is generated output. **Edit source files and rebuild; direct changes to `dist/` are overwritten.**

`npm ci` installs the exact versions in the lockfile. Use `npm install` only when intentionally changing dependencies, then commit the updated `package.json` and `package-lock.json` together.

## What visitors see

The opening is a full-viewport launch landscape. The gray astronaut opens Club, the workshop opens Build, the left satellite dish opens Contact, and the physical launch controller on the right opens Learn. The astronaut's neutral suit stays gray across palettes. Navigation links provide the same destinations without requiring object discovery.

Club, Build, Learn, and Contact use short panels over the landscape. **Board the classroom** in Learn plays a launch and enters the separate classroom. Gallery approaches the main television in that same landscape, locks the camera, and turns on its scrollable screen after arriving. The TVs stay dark in the normal launch view. Direct `/classroom/` visits open the classroom without a departure; direct `/gallery/` visits load the launch world and approach its TV. These are expressive visual transitions, not flight simulations.

| Destination | Purpose | Content file |
| --- | --- | --- |
| Home | The rocket and interactive world | `content/pages/home.json` |
| Club | Club overview and rocketry interests | `content/pages/club.json` |
| Build | Airframe, simulation, and recovery headings | `content/pages/projects.json` |
| Learn | Introductory references and classroom entrance | `content/pages/learn.json` |
| Classroom | Four model-rocketry lessons on a real HTML blackboard | `content/pages/classroom.json` and `content/classroom.json` |
| Gallery | One scrollable TV screen for all manually added photos | `content/pages/gallery.json` and `content/gallery.json` |
| Contact | Supplied social links and optional contact details | `content/pages/join.json` and `content/site.json` |

Every destination has a real generated HTML route. The classroom intentionally has no additional main-navigation item: it is reached from Learn or its direct URL. Lesson text/resources and gallery content also have generated HTML fallbacks. Direct links, refreshes, and no-JavaScript access do not require a server rewrite.

### Controls

| Context | Controls |
| --- | --- |
| Scene canvas | Mouse/one-finger drag to orbit; wheel/two-finger pinch to zoom; focused-canvas arrows rotate and `+`/`-` zoom. Gallery locks these camera controls while its screen is open. |
| Launch site | Select the rocket or **Liftoff** for a launch; **Reset view** or `R` restores the starting view |
| Classroom | Select a book, desk object, blackboard, or lesson button; lesson tabs support left/right arrows and Home/End; **Room view** restores the room |
| Classroom video | **Watch on the board** loads a player; **Back to lesson** removes it; the original source link remains available |
| Gallery | Scroll through all photos on the TV; select a photo for a larger view, caption, credit, and Previous/Next controls; **Back to photos** returns to the grid |
| Escape | With focus on the site's controls, leave the current video, lesson, or selected photo first; another Escape returns from the room to the launch site. The embedded player's own keyboard controls remain separate. |

The global Reset control and focused-canvas `R` restore Classroom's room view, or leave Gallery and unlock the launch camera. **Return to launch site** is also always available. Native scrolling and form controls keep their normal behavior. Display and palette controls remain available. Manual zoom-out is modestly bounded: the launch scene stops at `0.86` times its home scale and the classroom at `0.90`; named screen views fit independently. Phones use readable flat lesson/gallery screens while retaining the surrounding world.

## Where to make changes

| Change | Edit |
| --- | --- |
| Club name, logo path, email, meeting details, social links | `content/site.json` |
| Page headings, body copy, sections, navigation labels/order | `content/pages/*.json` |
| Video and educational resource details | `content/resources.json` |
| Classroom headings, lesson order, paragraphs, resource references | `content/classroom.json` |
| Photo files | `public/images/` |
| Photo captions, alt text, credits, order | `content/gallery.json` |
| World palette presets and experience configuration | `content/experience.json` |
| Interface colors, typography, shared sizing | `src/styles/tokens.css` |
| Interface layout and responsive styles | `src/styles/main.css` |
| Launch geometry, astronaut, dish, controller, launch animation | `src/scripts/world.js` |
| Classroom geometry and camera views | `src/scripts/scenes/classroom.js` |
| Gallery television geometry and camera view | `src/scripts/world.js` and `src/scripts/models/television.js` |
| Classroom board, tabs, video controls, keyboard behavior | `src/scripts/classroom-ui.js` |
| Gallery images, scrolling, selection, photo navigation | `src/scripts/gallery-ui.js` |
| Interior shared / classroom / gallery appearance | `src/styles/scenes.css`, `classroom.css`, `gallery.css` |
| DOM surface projection and safe scene element/media helpers | `src/scripts/scene-dom.js` |
| Hover shimmer, print grain, screen-space effects | `src/scripts/postprocess.js` |
| Rendering lifecycle, input, quality modes | `src/scripts/experience.js` |
| Canvas rendering when WebGL is unavailable | `src/scripts/software-renderer.js` |
| Routes, scene loading/disposal, transitions, saved preferences | `src/scripts/main.js` |
| Shared HTML layout and reusable content sections | `src/components/` |
| Page assembly | `src/pages/index.mjs` |
| Content validation and static build | `scripts/validation.mjs` and `scripts/build.mjs` |

### Edit text without changing code

JSON values are plain text, not Markdown or HTML. Preserve property names, double quotation marks, and commas between entries. JSON does not allow comments or trailing commas. Existing headings use `\n` to create intentional line breaks.

Keep the important headings short. Replace a lorem ipsum sentence with the club's approved description when ready. The current sparse content is intentional; there is no need to fill every available section before the visual experience can work.

For a small edit, GitHub's web editor is sufficient. For larger changes, use VS Code and the local preview. Run the build and content checks before publishing.

### Contact information

`email` and `meetingDetails` in `content/site.json` start empty. Their optional content appears when those values are supplied. Add an approved club address and accurate meeting information when available.

The `socials` array stores the supplied Heel Life, Instagram, and LinkedIn links centrally. Each entry has a `label`, `url`, and `icon`. Update a URL here instead of editing templates. The Contact page uses these shared values automatically.

## Add or remove photos

1. Export a JPEG, PNG, WebP, or AVIF at an appropriate size. Around 1,600–2,000 pixels on the long edge is a useful starting point; review quality and file size.
2. Place it in `public/images/`, with a descriptive filename such as `build-night-airframe.webp`.
3. Add metadata to the `photos` array in `content/gallery.json`:

```json
{
  "photos": [
    {
      "src": "images/build-night-airframe.webp",
      "alt": "Two club members aligning fins on a rocket airframe at a workbench",
      "caption": "Fin alignment at build night.",
      "category": "Build nights",
      "credit": "Photo: club photographer"
    }
  ]
}
```

The path begins with `images/`, not `public/images/`: the build copies the contents of `public/` to the site root. `src` and `alt` are required; `caption`, `category`, and `credit` are optional. The array order controls the photo order. Remove an entry to remove its photo, then remove the unused file if appropriate.

The interactive gallery places ordinary HTML on the main television's physical screen. Entering Gallery moves the existing camera up to that TV and locks orbit/zoom. The screen powers on only when the camera has arrived. The other launch-world objects and renderer stay in place. Returning home removes the HTML screen, switches the TV off, and restores the camera controls.

Every photo entry appears in one scrolling grid; there is no six-photo slot limit or wall paging. Select a photo to view it larger on the same screen, then use Previous/Next or return to the grid. The grid remembers its scroll position. Images load lazily and use `object-fit: contain`, preserving portrait and landscape composition. The gallery page supplies its general headings; metadata belongs in this central array. Categories are labels, not filters. Keep uploads reasonably sized: a large collection still has real image-transfer and DOM costs.

An empty array shows **Photos coming soon** on the powered-on TV. Missing/unloadable files show **Photo unavailable**. The generated HTML gallery remains a separate fallback, with its existing photo dialog enhancement where available.

Give informative photos descriptive alt text. Use captions for useful context and `credit` when attribution is needed. The build copies images unchanged, so resize/compress images and review metadata before adding them. Use photos the club has permission to publish. The initial gallery intentionally contains no club photos; scene objects must not be presented as documentary photographs of club launches.

## Update the educational resources

Resource details live once in `content/resources.json`. Pages reference entries by ID, so a corrected URL updates every place that uses it.

To add a video or reference, copy an object in the `resources` array and give it a unique ID:

```json
{
  "id": "new-resource-slug",
  "title": "A useful resource title",
  "sourceTitle": "The creator's original title",
  "provider": "Resource creator",
  "type": "Video",
  "topic": "Recovery",
  "level": "Beginner",
  "url": "https://example.org/a-verified-resource",
  "description": "Lorem ipsum dolor sit amet, consectetur adipiscing elit."
}
```

Replace the example URL with a checked destination. Current formats are `Video`, `Guide`, `Tool guide`, and `Reference`. Use clear provider and topic labels. Then add the new ID to the intended page's `resources` section:

```json
{
  "type": "resources",
  "title": "Watch",
  "ids": ["build-a-rocket", "new-resource-slug"]
}
```

Removing an ID from a section hides that resource there. Before deleting the resource itself, remove references from both page sections and classroom lessons; validation catches unresolved references. Normal resource links open at their source. The classroom also offers a player for recognized YouTube URLs, but creates its iframe only after a Watch action.

The starting catalog includes Estes videos and references from NASA, the National Association of Rocketry, and OpenRocket. `verifiedOn` records source review; change it only after review. `editorNotes` preserves that context. A reviewed destination or valid video ID does not prove that an embedded player will play: provider restrictions, availability, and browser/network policy can still affect it.

`flightPrimer` and `highPower` retain source-backed content slots for future expansion; the current Learn page uses the explicit resource sections above. Their descriptions also contain placeholder text. Replace lorem ipsum with checked educational copy before presenting it as instruction.

### Edit the classroom

`content/classroom.json` owns the room title/welcome text and a `lessons` array. The four current topics are anatomy, stability, recovery, and launch day. Each lesson references resource IDs from the same central catalog:

```json
{
  "id": "anatomy",
  "hotspot": "lesson-anatomy",
  "label": "Anatomy",
  "title": "Rocket anatomy",
  "eyebrow": "Model rocket basics",
  "paragraphs": ["Lorem ipsum dolor sit amet, consectetur adipiscing elit."],
  "resourceIds": ["rocket-anatomy", "build-a-rocket"]
}
```

Edit paragraphs, headings, labels, and resource arrays here. Reordering lessons changes the lesson plan order. IDs must be unique. Current physical station IDs are `lesson-anatomy`, `lesson-stability`, `lesson-recovery`, and `lesson-launch`; adding a new physical teaching station requires geometry and validation changes as well as content.

Books and demonstration objects select lessons, and the camera turns toward the blackboard. The board's text, links, and controls are HTML fitted to the 3D plane. In Room view, the projected lesson labels have their own foreground layer above the board. Blackboard view raises the board layer and hides the room labels. Focused phones use a flat, scrollable reading layout for legibility. Resetting the room, changing lessons, or leaving removes any video iframe.

`safeYouTubeEmbed()` recognizes exact YouTube hosts and valid video IDs, then produces a `youtube-nocookie.com` URL. It does not load arbitrary iframe URLs. **Open on YouTube** remains available if embedding is unavailable. After Watch, the player loads content from YouTube. In-board playback still needs verification in an ordinary browser.

## Add a page

The build discovers JSON files in `content/pages/`. Files beginning with `_` are ignored; `_example.json` is a ready-to-copy example.

1. Copy `_example.json` to a new filename, for example `outreach.json`.
2. Set a unique lowercase `slug`, using hyphens between words if needed.
3. Keep `template` set to `world` and choose an existing `station`.
4. Edit the title, heading, intro, and sections.
5. Add `navLabel` and `navOrder` for automatic navigation. Omit `navLabel` if the page should only be reached by another link.
6. Build, check, and preview both the navigation panel and its direct URL.

```json
{
  "slug": "outreach",
  "template": "world",
  "station": "club",
  "title": "Outreach",
  "navLabel": "Outreach",
  "navOrder": 60,
  "description": "Rocketry at UNC–Chapel Hill.",
  "eyebrow": "Rocketry at UNC",
  "heading": "OUTREACH.",
  "intro": "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
  "sections": [
    {
      "type": "prose",
      "title": "Get in touch",
      "paragraphs": ["Lorem ipsum dolor sit amet, consectetur adipiscing elit."]
    },
    {
      "type": "links",
      "title": "Useful links",
      "items": [{"title": "Contact the club", "url": "/join/"}]
    }
  ]
}
```

The empty slug is reserved for home. `outreach` produces `/outreach/`, with the deployment base path applied automatically. Use site-relative links such as `/learn/`; do not add a GitHub repository prefix to each content file.

The `station` connects a page to a position/object in the world. Existing values are `rocket`, `club`, `projects`, `learn`, `gallery`, and `join`. Several pages can use the same station. Adding an ordinary page is a content edit; adding a distinct 3D station also requires a target and geometry in the scene, interaction wiring, and a corresponding validation update.

### Choose a scene or link to one

The optional page field `scene` accepts `launch` or `classroom`. Omission means `launch`, so copying `_example.json` still creates an ordinary content panel without renderer changes. `scene` selects the physical world; `station` connects the page to launch-site navigation. The classroom uses `scene: "classroom"` and `station: "learn"`. Gallery uses `scene: "launch"`, `view: "gallery"`, and `station: "gallery"`: its camera view belongs to the existing world. Currently `gallery` is the only supported `view`, and it is valid only in the launch scene.

An optional `sceneLink` adds a real, base-path-aware link to another generated page. Learn uses:

```json
"sceneLink": {
  "page": "classroom",
  "label": "Board the classroom",
  "transition": "launch"
}
```

Set `page` to an existing page slug and `label` to plain text. Omit `transition` for an ordinary scene change; `launch` is the supported departure animation. The classroom page omits `navLabel` to keep it out of the top navigation. A direct visit, history navigation, or no-JavaScript link remains usable without requiring that animation.

### Supported sections

| `type` | Fields | Purpose |
| --- | --- | --- |
| `prose` | `title`, `paragraphs` | Short paragraphs |
| `links` | `title`, `items` | Items with `title` or `label`, plus `url`; optional `description` is retained as metadata |
| `resources` | `title`, `ids` | References to the central resource catalog |
| `image` | `src`, `alt`, optional `caption` | A manually added image |
| `faq` | `title`, `items` | Items with `question` and `answer` |
| `cta` | `title`, `description`, `url`, optional `linkLabel` | A prominent next step; default label is “Explore” |

Gallery photos are added automatically to the page with slug `gallery`. Shared contact details and social links are added automatically to `join`. Do not duplicate those arrays in individual page JSON files.

## Change the look and world

The default is purple **After hours** (`after-hours`). Alternatives are pink **Daydream** (`daydream`), warm **Sundown** (`sundown`), and navy **Deep space** (`navy`). Start with `content/experience.json`:

- `defaultPalette` chooses the initial preset by ID.
- `palettes` contains each preset's `id`, `label`, and color values: `background`, `ground`, `groundDark`, `rock`, `ink`, `rocket`, `accent`, `secondary`, and `glow`.
- `labels` contains shared experience labels.

Keep configuration keys intact and use six-digit colors such as `#dab0c8`. IDs must be unique, and `defaultPalette` must name one of them. Visitors' saved choices can override the default, so select the palette being edited when reviewing it. `src/styles/tokens.css` holds interface tokens. Check text, focus indicators, buttons, and the scene together after changing colors.

Preferences use the browser key `unc-rocketry-world-v3`. When no v3 preferences exist, quality and reduced-motion choices migrate from `unc-rocketry-world-v2`; the old palette does not migrate, so the revised purple default is visible. A subsequently saved v3 palette is respected. Storage failures leave settings usable for the current visit. The gray astronaut uses intentionally fixed neutral materials; edit those in `world.js` if changing the suit itself.

`world.js` constructs the rocket and surrounding objects from Three.js geometry and owns their material behavior. `postprocess.js` adds a surface shimmer and a printed finish with grain, edge treatment, and a hover halo. The full-screen pass runs in High and Auto's higher budget; Low skips it. Hover/selection color and emission changes also work through the shared material state. The Canvas2D fallback draws the same geometry with simpler shading.

For a deeper visual revision, edit `world.js`, `models/television.js`, or `scenes/classroom.js`. Their UI modules and CSS are separate, so captions, lesson controls, and responsive layouts can change without remodeling geometry. Keep visual effects separate from interaction and routing so a shader change cannot remove access to a page.

The Monolith Project inspired the tactile, exploratory direction. Its artwork, models, source code, and reference screenshot are not bundled in the site. This project uses its own scene construction and the club's supplied logo.

## Graphics, accessibility, and performance

Visitors can select **Auto**, **Low**, **High**, or **Still** and choose reduced motion. Preferences are stored in their browser when storage is available. Operating-system reduced-motion preferences must also be respected.

| Setting | Behavior |
| --- | --- |
| Auto | Select a conservative rendering budget based on the environment |
| Low | Reduce rendering resolution and animation cost |
| High | Allow a larger rendering budget when selected |
| Still | Render on demand without continuous idle animation |
| Reduced motion | Remove ongoing motion while keeping navigation and direct controls usable |

Still mode keeps content links, direct camera controls, scene entry, lessons, and photo navigation usable. Still/reduced-motion launch shows a stationary ignition pose and completes classroom travel without a large motion sequence. Room changes shorten their visual transitions. Rendering pauses when the document is hidden or the scene is offscreen. Canvas resolution and animation budgets are bounded. Quality presets are limits, not frame-rate or battery-life guarantees.

If WebGL is unavailable, the software renderer projects the same geometry using Canvas2D. Shader compilation/render failures or context loss also switch to that renderer. It preserves camera controls, palettes, picking, and projected HTML surfaces while simplifying effects; it cannot reproduce every GPU shader detail. Recovery replaces the canvas because a WebGL canvas cannot become a 2D canvas. Without JavaScript, generated headings, lessons, gallery content, and links remain available through real HTML routes.

Visible navigation provides an alternative to discovering objects by hover. Keep keyboard focus visible, controls labeled, touch targets usable, and information accessible without color or motion alone. Panels and settings should dismiss with Escape and return focus appropriately. Do not introduce a forced cinematic intro, autoplay audio, or scroll hijacking.

After changing graphics, test a real phone and a less powerful laptop as well as a desktop browser. Browser screenshots and software rendering cannot establish performance on every GPU. Check Still mode, system reduced motion, resizing, keyboard use, and unavailable WebGL.

## Host with GitHub Pages

This site needs only static hosting after the build. The supplied `.github/workflows/deploy.yml` builds and publishes `dist/` using GitHub Actions.

The classroom, projected gallery TV, and user-requested video players do not introduce a backend or a paid hosting requirement. They use the same static output and workflow. Hosting plan limits and optional domain registration remain separate choices.

1. Put the source in a repository under the club's GitHub account or organization. A public repository can use GitHub Pages on GitHub Free; check the linked GitHub documentation for private-repository plan requirements.
2. Push the source, `package-lock.json`, and deployment workflow to `main`, or adjust the workflow's branch trigger.
3. Open the repository's **Settings → Pages**.
4. Choose **GitHub Actions** as the publishing source.
5. Push a change or run the workflow from the **Actions** tab.
6. Open the deployment URL reported by the workflow and review the result.

The workflow installs locked dependencies with `npm ci`, builds, checks the output, runs tests, and uploads `dist/`. It reads the Pages configuration for the deployment base path and origin. Generated files do not need to be committed to a separate branch.

### Root and project URLs

| Setup | Example URL | `BASE_PATH` |
| --- | --- | --- |
| Repository named `<owner>.github.io` | `https://<owner>.github.io/` | Empty |
| Ordinary project repository | `https://<owner>.github.io/rocketry-site/` | `/rocketry-site` |
| Domain rooted at the site | `https://your-domain.example/` | Usually empty |

`BASE_PATH` prefixes local page and asset URLs. `SITE_URL` supplies the origin for absolute metadata. Keep the origin and path prefix separate. The GitHub workflow sets both automatically; for a manual project build on macOS/Linux:

```bash
BASE_PATH=/rocketry-site SITE_URL=https://your-org.github.io npm run build
BASE_PATH=/rocketry-site npm run check
BASE_PATH=/rocketry-site npm run preview
```

`content/site.json` has a `siteUrl` fallback for the initial host. Update it when changing hosts, or set `SITE_URL` in the deployment environment. A custom domain is optional; the standard `github.io` URL is sufficient.

Other static hosts can install dependencies with `npm ci`, build with `npm run build`, and publish `dist/`. Node is needed for the build, not to serve the deployed site. Real page directories and `404.html` remove the need for single-page-app rewrite rules.

Official hosting references:

- [What is GitHub Pages?](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [Creating a GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)
- [Configuring a publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [Using custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Architecture and future development

| Area | Responsibility |
| --- | --- |
| `content/` | Officer-editable data and experience configuration |
| `src/components/` | Escaping, URLs, shared shell, section rendering |
| `src/pages/index.mjs` | Page assembly from the shared schema |
| `src/scripts/world.js` | Launch landscape, gray astronaut, dish/controller, launch pose |
| `src/scripts/scenes/classroom.js` | Room geometry, teaching objects, blackboard surface, camera views |
| `src/scripts/models/television.js` | Reusable TV casing, screen, controls, and power state |
| `src/scripts/classroom-ui.js` | Lesson tabs, board content, source links, requested video players |
| `src/scripts/gallery-ui.js` | Scrollable TV page, photo selection/captions, keyboard controls |
| `src/scripts/scene-dom.js` | Safe element creation, homography, surface visibility, embed allowlist |
| `src/scripts/postprocess.js` | Surface shimmer and the WebGL finishing pass |
| `src/scripts/experience.js` | Renderer lifecycle, camera/input, quality preferences |
| `src/scripts/software-renderer.js` | Canvas2D rendering of the same scene |
| `src/scripts/main.js` | Routes, cancellable transitions, lazy imports, one-world lifecycle, preferences |
| `src/styles/main.css`, `tokens.css` | Shared shell, launch panels, palettes, responsive controls |
| `src/styles/scenes.css` | Lazily loaded shared interior CSS; imports `classroom.css` and `gallery.css` |
| `public/` | Club logo, manually added images, self-hosted fonts |
| `scripts/` | Static build, content validation, development/preview server |
| `tests/` | Focused automated checks for meaningful regressions |
| `.github/workflows/deploy.yml` | GitHub Pages installation, checks, deployment |
| `dist/` | Generated static output, including the local Three.js module |

The small ES-module generator keeps content and HTML independent of the renderer. Three.js supplies the scene graph, geometry, camera mathematics, and WebGL rendering. A browser import map resolves the pinned Three module from the built site's own assets; the build copies the needed vendor files. There is no bundler or client framework to configure for ordinary content updates.

### Scene loading and ownership

`main.js` imports the classroom model/UI only when its route is chosen. Gallery imports only its UI: its physical TV already belongs to `world.js`. The shared `scenes.css` is first requested with either screen and imports their two stylesheets. Browser module/style caching makes later visits reuse downloaded code.

Exactly one engine/world is active. Moving between launch and classroom destroys the previous UI/engine, removes media/listeners, replaces the canvas, and constructs the next world. Opening or leaving Gallery keeps that same launch-world instance and canvas; only its projected UI and named camera view change. `activeScene` tracks the physical world; `activeView` tracks Gallery. The body's `data-world` records the former and `data-scene` selects the visible interface styles. Abort signals and scene-generation checks prevent superseded navigation from mounting old content. Back/Forward and direct routes share this lifecycle. If an optional module cannot load, generated page content remains the fallback.

### Scene factory contract

`createExperience({ canvas, container, palettes, initialPalette, worldFactory, ...callbacks })` accepts a synchronous `worldFactory({ palette })`; `createWorld` is its default. The page resolves dynamic imports before supplying a factory. Factories return:

| Field | Contract |
| --- | --- |
| `scene` | A Three.js scene |
| `targets` | IDs mapped to world-space `Vector3` camera targets |
| `hotspots` | `{ id, label, object, position }` records; tagged mesh ancestors use `userData.hotspot` |
| `update` | `update(dt, time, { hovered, launchProgress, reducedMotion, pointer, focused, viewSettled })` |
| `setPalette` | Recolor live materials while preserving intentional fixed colors |
| `dispose` | Release owned geometry, materials, textures, and shadow targets |
| `cameraConfig` | Optional target array, yaw/polar/zoom, `viewHeight`, `minWidth`, manual bounds, and screen shifts |
| `views` | Optional named `{ target, yaw, polar, zoom?, frame?, distance?, lockControls? }` camera views |
| `surfaces` | Optional `{ id, object, width, height }` HTML-bearing planes |

`cameraConfig` uses `minYaw`/`maxYaw`, `minPolar`/`maxPolar`, and `minZoom`/`maxZoom` for manual controls. Angles are radians. Positive `horizontalShift`/`verticalShift` fractions move the model right/down. Named views can use `frame: [worldWidth, worldHeight]` to fit between navigation and bottom controls. `distance` moves the orthographic camera physically closer without changing that framing, keeping intervening landscape objects out of the TV view. `lockControls: true` blocks canvas orbit, zoom, camera keys, and background picking while preserving DOM scrolling and navigation. `focus(id, { zoom })` supplies an explicit zoom override; `resetView()` restores the world's defaults and unlocks it.

Surfaces use a local XY plane centered at the object's origin, with its normal toward +Z. `onSurfaces()` publishes full-precision TL/TR/BR/BL screen corners, visibility, and average NDC depth after applying `matrixWorld` and the camera. `scene-dom.js` converts those corners into a CSS `matrix3d`; invalid or invisible surfaces are hidden and inert. Keep dimensions aligned between the geometry and HTML intrinsic box. Do not round corners or independently approximate the camera in UI code. The focused mobile blackboard deliberately overrides that placement for readability.

The engine also exposes quality/motion/palette controls, `highlight`, `launch`, `resize`, `setPanelOpen`, and `destroy`. `onProject` supplies station anchors; `onHover`, `onSelect`, and `onState` connect semantic UI. `getState()` includes `controlsLocked` and `viewSettled`. Arrival is reported after the camera reaches its target and the destination frame renders; focus/reset/resize invalidate it. The gallery UI and physical power state depend on this signal. `onLaunchComplete` fires once after the lifted pose renders, or after stationary ignition in reduced motion, before automatic reset. Reset, destruction, or engine motion-policy changes cancel that pending completion; root routing decides how an already-requested trip should continue.

To introduce a new content section, update the reusable section renderer, validation, `_example.json` when appropriate, and this README together. To introduce a new scene feature, keep its geometry in the world layer and its lifecycle/input behavior in the experience layer. Dispose of GPU resources when replacing them and ensure a feature degrades meaningfully in software and Still modes.

Future features such as a sending contact form, member login, shared editing dashboard, or live database require a separate service decision. The present contact links need no backend. Do not add a form that appears to send messages without implementing delivery.

### Verification

`npm run build` catches malformed content and generates output. `npm run check` checks content and generated local destinations/assets. `npm test` covers focused risks such as URL handling, escaping, and invalid inputs. These commands do not certify external video playback or performance on untested hardware.

Automated coverage includes root/project-prefix builds, scene/view and lesson-resource validation, an added ordinary page, populated gallery fixtures, missing/incorrect import mappings, software fallback, motion policies, launch completion/cancellation, camera fitting, projected corners, homography, and the YouTube URL allowlist. Camera regressions cover locked mouse/touch/key input, zoom limits, close-camera distance, and post-render arrival. Gallery regressions cover more than six entries, native scrolling, detail navigation, restored scroll/focus, off-state visibility, stale image errors, and disposal.

The v4 browser review exercised classroom layering at low camera angles, visible portholes, all four floating lesson controls, readable phone lessons, the in-world TV approach, locked camera keys, native photo scrolling, a 15-image gallery fixture, full portrait/landscape image containment, restored grid position, browser history, and classroom entry in Still mode. Layout checks included desktop, 390 × 844 and 320 × 640 portrait viewports, and a 740 × 390 landscape viewport. A script-disabled classroom retained its headings and resource links. Temporary image fixtures were removed from the shipped output; the real photo collection is intentionally empty.

The review environment has no WebGL context, so its screenshots exercise the software renderer. The new geometry and shader hooks were checked against installed Three.js sources, but GPU compilation/appearance, real context-loss recovery, and performance still need review in a WebGL-capable browser and on real devices. The embedded Estes build-video player loaded its thumbnail and controls, and Back to lesson removed it. Sustained playback was not established in this environment; verify it separately and retain the source-link fallback.

For a substantial change, review desktop, narrow portrait, and short landscape output. Exercise launch-to-classroom travel, direct `/classroom/` and `/gallery/` visits, Back/Forward, interrupted navigation, lesson/video exit, gallery empty/populated/long-list states, palette/quality settings, and keyboard focus. Check that changing physical worlds removes old renderers/media, and Gallery entry/exit retains the launch canvas while locking/unlocking its camera. For routing/import changes, test both root and non-empty base paths, including the lazy stylesheets and modules. Keep verification proportional for simple text edits.

## Assets, attribution, and factual boundaries

- The club logo is the user-supplied asset. Future photos should be club-approved and have appropriate permission and attribution.
- Scene geometry and effects are procedural source code; there are no AI-generated scene images or borrowed reference screenshots.
- Three.js is MIT-licensed. Retain its license with redistributed vendor files; see the installed package's `LICENSE` and [Three.js repository](https://github.com/mrdoob/three.js).
- Font files are self-hosted. Preserve `OPEN-SANS-LICENSE.txt`, `APACHE-2.0.txt`, and `DEJAVU-LICENSE.txt` in `public/fonts/` when distributing the site.
- Educational destinations remain with NASA, NAR, Estes, OpenRocket, and their respective creators. Keep source information when replacing the placeholder descriptions.
- Club flight records, competition results, officers, meeting dates, certifications, sponsors, and contact addresses have not been invented. Add approved facts when available.

The repository does not grant a blanket license to the club logo or future photographs. Decide source-code licensing and media permissions with the club before describing the entire project as freely reusable.
