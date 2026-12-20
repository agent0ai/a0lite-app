import { marked } from './marked.esm.js';

// Use the same GFM parser as Agent Zero, but build only known DOM nodes. Model
// HTML, attributes and links must never become executable in the Tauri webview.
const imagePath = /\.(?:a?png|jpe?g|jfif|gif|webp|avif|bmp|ico|svg)$/i;
const videoPath = /\.(?:mp4|m4v|webm|mkv|ogv|mov)$/i;
const audioPath = /\.(?:mp3|wav|ogg|oga|opus|m4a|aac|weba|flac)$/i;
const pdfPath = /\.pdf$/i;
const web = /^https?:\/\//i;
const dataImage = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,/i;
const tags = { strong: 'strong', em: 'em', del: 'del', blockquote: 'blockquote', br: 'br', hr: 'hr' };

function add(parent, tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

const downloadPath = /\.(?:zip|tar|gz|bz2|xz|7z|rar|dmg|appimage|docx?|xlsx?|pptx?|od[stp]|rtf|epub|txt|md|csv|tsv|json|jsonl|xml|ya?ml|avi|psd|tiff?|heic|stl|glb|ics)$/i;

function decode(path) {
  try { return decodeURIComponent(path); } catch { return path; }
}

function resolve(path, cwd) {
  if (dataImage.test(path)) return path;
  if (web.test(path)) {
    try { return new URL(path).href; } catch { return; }
  }
  if (!path || path.startsWith('#') || path.startsWith('//')) return;
  path = path.replace(/^(file|img):\/\//i, '');
  if (/^[a-z][\w+.-]*:/i.test(path)) return;
  path = decode(path.split(/[?#]/, 1)[0]);
  if (!path) return;
  if (!path.startsWith('/')) path = `${cwd}/${path}`;
  return path.replace(/\/(?:\.\/|\/)+/g, '/').replace(/(.)\/$/, '$1');
}

export function previewUrl({ source, remote, embedded }) {
  return remote || embedded ? source : 'preview://localhost' + source.split('/').map(encodeURIComponent).join('/');
}

// Keep references on rendered controls only. Gallery collection never loads files.
export function attachment(original, label, assets, replacements, image = false) {
  const source = replacements?.get(original) || original;
  const remote = web.test(source), embedded = dataImage.test(source);
  const path = remote ? new URL(source).pathname : source;
  const name = embedded ? 'Image' : path.split('/').filter(Boolean).pop() || '/';
  const filename = remote ? decode(name) : name;
  const alt = label || filename;
  const kind = videoPath.test(path) ? 'video' : audioPath.test(path) ? 'audio' : pdfPath.test(path) ? 'pdf' :
    image || embedded || imagePath.test(path) ? 'image' : null;
  const asset = { original, source, remote, embedded, kind, alt };
  if (assets) {
    assets.push(asset);
    return document.createDocumentFragment();
  }
  const button = document.createElement('button');
  button.asset = asset;
  const src = kind === 'image' && previewUrl(asset);
  button.className = src ? 'asset preview' : 'asset chip';
  button.title = embedded ? alt : source;
  if (!src) {
    add(button, 'span', alt === filename || label === source ? filename : `${alt} · ${filename}`);
    return button;
  }
  const img = add(button, 'img');
  img.alt = alt;
  img.referrerPolicy = 'no-referrer';
  img.loading = 'lazy';
  img.onerror = () => {
    button.classList.replace('preview', 'chip');
    button.classList.add('broken');
    button.replaceChildren();
    add(button, 'span', alt);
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
function standalone(path) {
  if (!/^\/(?!\/)\S/.test(path) || /[|<>`;]|\s[-/]|\s&&/.test(path)) return false;
  if (/^\/(?:usr\/(?:local\/)?)?s?bin\/\S+\s/.test(path)) return false;
  return /(?:\.[\w+-]{1,16}|\/)$/.test(path) || /^\/(?:[^/\s]+\/)+[\w.-]+$/.test(path);
}

export function markdown(node, text, cwd, assets, replacements) {
  function file(path, label, image) {
    return attachment(path, label, assets, replacements, image);
  }
  function renderPaths(parent, text) {
    const paths = text.trim().split('\n');
    if (!paths.every(standalone)) return false;
    for (const path of paths) {
      const figure = add(parent, 'figure');
      figure.append(file(path));
      if (imagePath.test(path)) add(figure, 'figcaption', path);
    }
    return true;
  }
  function render(parent, tokens) {
    for (const t of tokens) {
      switch (t.type) {
        case 'space': break;
        case 'paragraph': {
          const single = t.tokens.length === 1 && t.tokens[0].type === 'codespan';
          if (!renderPaths(parent, single ? t.tokens[0].text : t.text)) render(add(parent, 'p'), t.tokens);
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
          if (!/^(text|plain|plaintext)?$/.test(t.lang || '') || !renderPaths(parent, t.text)) add(parent, 'pre', t.text);
          break;
        case 'codespan':
          if (standalone(t.text)) parent.append(file(t.text));
          else add(parent, 'code', t.text);
          break;
        case 'link': {
          const path = resolve(t.href, cwd);
          if (!path) render(parent, t.tokens);
          else if (web.test(path) && (t.tokens.some(child => child.type === 'image') ||
              ![imagePath, videoPath, audioPath, pdfPath, downloadPath].some(pattern => pattern.test(new URL(path).pathname)))) {
            const a = add(parent, 'a');
            a.href = path;
            a.title = path;
            render(a, t.tokens);
          } else parent.append(file(path, prose(t.text)));
          break;
        }
        case 'image': {
          const path = resolve(t.href, cwd);
          parent.append(path ? file(path, prose(t.text), true) : t.raw);
          break;
        }
        case 'text':
          if (parent.tagName === 'LI' && tokens.length === 1 && renderPaths(parent, t.text)) break;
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
