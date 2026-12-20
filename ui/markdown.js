import { marked } from './marked.esm.js';

// Use the same GFM parser as Agent Zero, but build only known DOM nodes. Model
// HTML, attributes and links must never become executable in the Tauri webview.
const imagePath = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
const web = /^https?:\/\//i;
const dataImage = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,/i;
const tags = { strong: 'strong', em: 'em', del: 'del', blockquote: 'blockquote', br: 'br', hr: 'hr' };

function add(parent, tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function source(path, cwd) {
  if (web.test(path) || dataImage.test(path)) return path;
  if (cwd) {
    path = path.replace(/^(file|img):\/\//i, '');
    if (/^[a-z][\w+.-]*:/i.test(path)) return;
    try { path = decodeURIComponent(path); } catch { /* literal percent in a filename */ }
    if (!path.startsWith('/')) path = `${cwd}/${path}`;
  }
  if (path.startsWith('/') && imagePath.test(path))
    return 'preview://localhost' + path.split('/').map(encodeURIComponent).join('/');
}

export function preview(path, label, cwd, images) {
  const src = source(path, cwd);
  if (!src) return;
  const alt = label || (dataImage.test(src) ? 'Image' : path.split('/').pop());
  if (images) {
    images.push({ src, alt });
    return document.createDocumentFragment();
  }
  const button = document.createElement('button');
  button.className = 'preview';
  const img = add(button, 'img');
  img.alt = alt;
  button.title = dataImage.test(src) ? img.alt : path;
  img.referrerPolicy = 'no-referrer';
  img.loading = 'lazy';
  img.onerror = () => {
    button.disabled = true;
    button.textContent = `Image unavailable · ${img.alt}`;
  };
  img.src = src;
  return button;
}

// Decode Markdown entities without parsing surrounding text as HTML.
const decoder = document.createElement('textarea');
function prose(text) {
  return text.replace(/&(?:#\d+|#x[\da-f]+|[a-z]\w*);/gi, entity => {
    decoder.innerHTML = entity;
    return decoder.value;
  });
}

// A0 Lite also returns deliverables as absolute paths, often in text fences.
function renderPaths(parent, text, images) {
  const paths = text.trim().split('\n');
  if (!paths.every(path => path.startsWith('/') && imagePath.test(path))) return false;
  for (const path of paths) {
    const figure = add(parent, 'figure');
    figure.append(preview(path, null, null, images));
    add(figure, 'figcaption', path);
  }
  return true;
}

export function markdown(node, text, cwd, images) {
  function render(parent, tokens) {
    for (const t of tokens) {
      switch (t.type) {
        case 'space': break;
        case 'paragraph': {
          const single = t.tokens.length === 1 && t.tokens[0].type === 'codespan';
          if (!renderPaths(parent, single ? t.tokens[0].text : t.text, images)) render(add(parent, 'p'), t.tokens);
          break;
        }
        case 'heading': render(add(parent, `h${t.depth}`), t.tokens); break;
        case 'list': {
          const list = add(parent, t.ordered ? 'ol' : 'ul');
          if (t.ordered) list.start = t.start;
          for (const item of t.items) {
            const li = add(list, 'li');
            if (item.task) {
              li.className = 'task';
              li.append(item.checked ? '☑ ' : '☐ ');
            }
            render(li, item.tokens);
          }
          break;
        }
        case 'table': {
          const wrap = add(parent, 'div');
          wrap.className = 'table-scroll';
          const table = add(wrap, 'table');
          const row = (section, cells) => {
            const tr = add(section, 'tr');
            for (const cell of cells) {
              const td = add(tr, cell.header ? 'th' : 'td');
              if (cell.align) td.style.textAlign = cell.align;
              render(td, cell.tokens);
            }
          };
          row(add(table, 'thead'), t.header);
          const body = add(table, 'tbody');
          for (const cells of t.rows) row(body, cells);
          break;
        }
        case 'code':
          if (!/^(text|plaintext)?$/.test(t.lang || '') || !renderPaths(parent, t.text, images)) add(parent, 'pre', t.text);
          break;
        case 'codespan': add(parent, 'code', t.text); break;
        case 'link': {
          if (web.test(t.href)) {
            const a = add(parent, 'a');
            a.href = t.href;
            a.title = t.href;
            render(a, t.tokens);
          } else {
            const image = preview(t.href, t.text, cwd, images);
            if (image) parent.append(image);
            else render(parent, t.tokens);
          }
          break;
        }
        case 'image': parent.append(preview(t.href, t.text, cwd, images) || t.raw); break;
        case 'text':
          if (t.tokens) render(parent, t.tokens);
          else parent.append(prose(t.text));
          break;
        default:
          if (tags[t.type]) render(add(parent, tags[t.type]), t.tokens || []);
          else parent.append(t.text ?? t.raw);
      }
    }
  }
  try {
    render(node, marked.lexer(text, { gfm: true, breaks: true }));
  } catch {
    node.textContent = text;
  }
}
