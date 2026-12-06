# Embedding diagrams

Two ways to show a `.diagram.yaml` file in another page, both read-only, both laid out live in the
reader's browser:

- **The `<diagram-view>` web component**: a tag you add to any HTML page or Markdown docs site.
- **An iframe** pointing at the hosted viewer's `/embed` page: works wherever iframes are allowed.

The snippets use the hosted site, `https://drbondyalejuez.github.io/UMLCreator` (published from
`apps/site` on every push to main; a fork publishes its own). Run `pnpm dev:site` to try everything
locally at `http://localhost:5174`, where `/demo/` shows both.

The file must be on **https**, or on the same site as the page, and its server must let other sites
read it (CORS). Raw GitHub files do: use `https://raw.githubusercontent.com/<user>/<repo>/<branch>/<path>`,
or paste the normal GitHub page address (`…/blob/…`), which is converted for you. Private
repositories can't be read.

## Web component

```html
<script type="module" src="https://drbondyalejuez.github.io/UMLCreator/diagram-view.js"></script>

<diagram-view
  src="https://raw.githubusercontent.com/user/repo/main/docs/tienda.diagram.yaml"
  theme="auto"
  steps
  controls
></diagram-view>
```

| Attribute  | Meaning                                                              |
| ---------- | -------------------------------------------------------------------- |
| `src`      | Address of the `.diagram.yaml` file.                                 |
| `theme`    | `auto` (default: follows the reader's system), `light` or `dark`.    |
| `steps`    | Open on the first step of the story instead of the whole diagram.    |
| `step="2"` | Open on that step (from 1).                                          |
| `controls` | Show the toolbar: zoom, fit, steps, light/dark, download source.     |
| `view`     | C4 models: the system or container to show (default: the top level). |

Without `src`, write the YAML inside the tag (indentation is removed for you):

```html
<diagram-view controls>
  <script type="text/yaml">
    version: 1
    id: hola
    type: flowchart
    title: ¿Cómo embeber?
    elements:
      - id: inicio
        kind: start
        name: Inicio
    relations: []
  </script>
</diagram-view>
```

Size it with CSS like any block: `diagram-view { height: 500px }` (the default is 400px). Its styles
live in a Shadow DOM, so your page's CSS doesn't leak in and the diagram's doesn't leak out. Drag
to pan, Ctrl/⌘ + wheel to zoom (plain scrolling still scrolls your page), ← → for steps once it has
focus.

Events, all bubbling from the element:

| Event           | `event.detail`                                               |
| --------------- | ------------------------------------------------------------ |
| `diagram-load`  | `{ title, steps }`                                           |
| `diagram-step`  | `{ step, steps }`: step from 0, `null` for the whole diagram |
| `diagram-error` | `{ message }`                                                |

The element's `step` property reads and sets the current step:
`document.querySelector('diagram-view').step = 2`.

## iframe

```html
<iframe
  src="https://drbondyalejuez.github.io/UMLCreator/embed/?src=https://raw.githubusercontent.com/user/repo/main/docs/tienda.diagram.yaml"
  title="Tienda online – modelo de pedidos"
  width="100%"
  height="480"
  style="border: 1px solid #cbd5e1; border-radius: 6px"
></iframe>
```

The `src` value inside the address should be URL-encoded when it has `?`, `&` or `#` in it
(`encodeURIComponent` in JavaScript). Other query parameters: `theme=dark`, `step=2` (from 1),
`controls=0` to hide the toolbar, `view=<id>` for C4.

The page tells its parent window what happens, with `postMessage`:

```js
window.addEventListener('message', (event) => {
  // { type: 'diagram-view:ready', title, steps }
  // { type: 'diagram-view:step', step, steps }  (step from 0, null = whole diagram)
  // { type: 'diagram-view:error', message }
  console.log(event.data);
});

// And moves to a step when asked:
frame.contentWindow.postMessage({ type: 'diagram-view:set-step', step: 1 }, '*');
```

## Markdown docs sites

Most docs generators (VitePress, Docusaurus, MkDocs Material, Jekyll, Hugo) pass raw HTML through,
so both snippets above work as they are in a `.md` page. Add the `<script>` for `<diagram-view>`
once (in the page, or in the site's head/layout settings). In MDX (Docusaurus), write the boolean
attributes as `steps="" controls=""`.

GitHub's own Markdown view runs no scripts and allows no iframes. For READMEs there, use an image
instead: `dstudio render` for a still SVG, or `dstudio export --format animated-svg` for one that
plays the steps.
