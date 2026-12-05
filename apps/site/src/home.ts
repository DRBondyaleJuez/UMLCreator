/**
 * The home page: open any .diagram.yaml by address, or pick an example from the gallery.
 * `/?src=<address>` (an easy link to share) goes straight to the viewer.
 */
import type { GalleryEntry } from '../scripts/build-content.js';
import './site.css';

const params = new URLSearchParams(location.search);
if (params.has('src')) location.replace(`./view/${location.search}`);

const form = document.getElementById('open') as HTMLFormElement;
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const src = (new FormData(form).get('src') ?? '').toString().trim();
  if (src) location.href = `./view/?src=${encodeURIComponent(src)}`;
});

function card(entry: GalleryEntry): HTMLLIElement {
  const item = document.createElement('li');
  item.className = 'card';
  const view = `./view/?src=${encodeURIComponent(`../examples/${entry.file}`)}`;
  const image = document.createElement('a');
  image.className = 'card-image';
  image.href = view;
  const img = document.createElement('img');
  img.src = `./gallery/${entry.thumbnail}`;
  img.alt = entry.title;
  img.loading = 'lazy';
  image.append(img);

  const body = document.createElement('div');
  body.className = 'card-body';
  const title = document.createElement('h2');
  title.textContent = entry.title;
  const meta = document.createElement('span');
  meta.className = 'card-meta';
  meta.textContent = `${entry.type} · ${entry.elements} elements${entry.steps ? ` · ${entry.steps} steps` : ''}`;
  body.append(title, meta);
  if (entry.description) {
    const description = document.createElement('p');
    description.textContent = entry.description;
    body.append(description);
  }
  const links = document.createElement('div');
  links.className = 'card-links';
  const open = document.createElement('a');
  open.href = view;
  open.textContent = 'View';
  const source = document.createElement('a');
  source.href = `./examples/${entry.file}`;
  source.download = entry.file;
  source.textContent = 'Download';
  links.append(open, source);
  body.append(links);
  item.append(image, body);
  return item;
}

async function showGallery() {
  const list = document.getElementById('gallery')!;
  try {
    const response = await fetch('./gallery/gallery.json');
    const entries = (await response.json()) as GalleryEntry[];
    list.replaceChildren(...entries.map(card));
  } catch {
    list.textContent = 'The gallery could not be loaded.';
  }
}

void showGallery();
