import { markdown, preview } from './markdown.js';
const {
  core: { invoke, Channel },
  dialog,
  webview,
} = window.__TAURI__;
const $ = (id) => document.getElementById(id);
const icons = {
  copy: 'M8 8h13v13H8zM15 5V3H3v12h2',
  check: 'M4 13l5 5L20 6',
  branch: 'M6 4v16M6 14h6q6 0 6-6V4m-4 4 4-4 4 4',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  fit: 'M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5',
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M6 18L18 6',
  edit: 'M12 5H5v15h15v-7M10 14l1-4L19 2l3 3-8 8z',
  folder: 'M2 6q0-2 2-2h6l2 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
  settings: 'M3 6h5m5 0h8M3 12h11m5 0h2M3 18h3m5 0h10M8 4h5v4H8zM14 10h5v4h-5zM6 16h5v4H6z',
  moon: 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  layers: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  clip: 'M20 11l-9 9a6 6 0 0 1-8-8l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 0 1-3-3l9-9',
  model: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  send: 'M12 20V4m-7 7 7-7 7 7',
  stop: 'M6 6h12v12H6z',
};
function icon(name) {
  return `<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${icons[name]}"/></svg>`;
}
document.querySelectorAll('[data-i]').forEach((b) => b.insertAdjacentHTML('afterbegin', icon(b.dataset.i)));
function el(tag, text = '', cls = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  return node;
}
function button(text, click, cls = '', glyph) {
  const b = el('button', '', cls);
  if (glyph) b.innerHTML = icon(glyph);
  if (text) b.append(el('span', text));
  b.onclick = click;
  return b;
}
const panel = $('panel'),
  modal = $('modal'),
  input = $('prompt');
let timer;
function notice(text) {
  const n = modal.open ? $('modal') : document.body;
  n.append($('toast'));
  $('toast').hidden = false;
  $('toast').textContent = String(text);
  clearTimeout(timer);
  timer = setTimeout(() => ($('toast').hidden = true), 5500);
}
window.onunhandledrejection = (e) => notice(e.reason);
let page = 0;
function openPanel(title, html = '') {
  page++;
  $('heading').textContent = title;
  panel.innerHTML = html;
  $('toast').hidden = true;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
$('close').onclick = () => modal.close();
function theme(light) {
  document.documentElement.classList.toggle('light', light);
  $('theme').innerHTML = icon(light ? 'moon' : 'sun');
  localStorage.theme = light ? 'light' : 'dark';
}
theme(localStorage.theme === 'light');
$('theme').onclick = () => theme(localStorage.theme !== 'light');
const store = JSON.parse(localStorage.workspace || '{"projects":[],"active":0}');
let project,
  chat,
  info,
  files = [],
  ready = false;
function save() {
  try {
    localStorage.workspace = JSON.stringify(store);
  } catch {
    notice('Not enough storage to save the chat list.');
  }
}
function scopedRequest({ cwd }, scoped) {
  return (data = {}) => invoke('project', { cwd, request: { project: scoped, ...data } });
}
async function refresh() {
  const current = project;
  const cwd = current.cwd;
  const data = await scopedRequest(current, true)();
  if (current !== project || cwd !== current.cwd) return;
  info = data;
  if (document.activeElement === input) suggestCommands();
  $('model').innerHTML = icon('model');
  $('model').append(el('span', info.model || 'Choose model'));
}
// Store a palette name, not a theme-specific color.
const colors = {
  Sky: ['#90c7ff', '#2069b1'], Blue: ['#78a5ff', '#305bce'], Indigo: ['#a1a1ff', '#5146c6'],
  Violet: ['#bb98ff', '#7642c5'], Purple: ['#d3a2ff', '#9139b1'], Orchid: ['#ed99ef', '#a435a0'],
  Pink: ['#ff98ca', '#b73178'], Rose: ['#ff94a8', '#be3358'], Red: ['#ff8585', '#c23838'],
  Coral: ['#ff9b80', '#b8482e'], Orange: ['#ffb266', '#af5809'], Amber: ['#ffc852', '#966405'],
  Gold: ['#eedb71', '#836e04'], Lime: ['#c5df74', '#627b0b'], Leaf: ['#92d580', '#397d29'],
  Emerald: ['#64d6a0', '#138050'], Mint: ['#75e4c4', '#0b7965'], Teal: ['#55cfc6', '#007d79'],
  Cyan: ['#65d6ec', '#08768e'], Ocean: ['#67bde6', '#166d97'], Slate: ['#a2b3cf', '#506487'],
  Silver: ['#ced2da', '#626a78'], Sand: ['#dbc4a4', '#806141'], Clay: ['#d89f94', '#96544b'],
};
function tint(node, color) {
  const [dark, light] = colors[color] || colors.Sky;
  node.style.setProperty('--dark-color', dark);
  node.style.setProperty('--light-color', light);
}
const tree = $('tree'), projects = $('projects');
const turns = new Map(), chatRows = new WeakMap(), drafts = new WeakMap();
function chatStatus(c) {
  const row = chatRows.get(c);
  if (!row) return;
  const state = turns.has(c) ? 'running' : c.unread;
  const label = { running: 'Running', ready: 'Unread reply', failed: 'Needs attention' }[state];
  row.title = label ? `${label} · ${c.title}` : c.title;
  row.setAttribute('aria-label', row.title);
  row.dataset.status = state || '';
  row.querySelector('.pulse')?.remove();
  if (state === 'running') row.append(document.querySelector('#progress .pulse').cloneNode(true));
}
function readingLatest() {
  return !modal.open && !document.hidden && document.hasFocus() && nearEnd();
}
function markRead() {
  if (!chat?.unread || !readingLatest()) return;
  delete chat.unread;
  chatStatus(chat);
  save();
}
window.addEventListener('focus', markRead);
document.addEventListener('visibilitychange', markRead);
modal.addEventListener('close', markRead);
// Image dimensions arrive after render. Follow them only while pinned to the end.
const thread = $('thread');
let follow = true;
function nearEnd() {
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 70;
}
thread.addEventListener('scroll', () => {
  follow = nearEnd();
  markRead();
});
thread.addEventListener('load', () => {
  if (follow) thread.scrollTop = thread.scrollHeight;
}, true);
function sidebar() {
  const scroll = tree.scrollTop;
  projects.replaceChildren();
  for (const p of store.projects) {
    const group = el('div', '', 'project-group');
    tint(group, p.color);
    const row = button(p.name, () => select(p), 'project', 'folder');
    row.insertAdjacentHTML('beforeend', icon('edit'));
    row.setAttribute('aria-label', `New chat in ${p.name}`);
    group.append(row);
    sidebarItem(row, p);
    for (const c of p.chats) {
      const item = button(c.title, () => select(p, c), 'chat' + (c === chat ? ' selected' : ''));
      sidebarItem(item, p, c);
      chatRows.set(c, item);
      chatStatus(c);
      group.append(item);
    }
    projects.append(group);
  }
  tree.scrollTop = scroll;
  tint($('folder'), project.color);
  $('folder').innerHTML = icon('folder');
  $('folder').append(el('span', project.name));
  $('folder').title = project.cwd;
  $('title').textContent = chat.title || '';
}
function sidebarItem(node, p, c) {
  node.title = c ? c.title : p.cwd;
  node.oncontextmenu = (e) => {
    e.stopPropagation();
    node.removeAttribute('title');
    sidebarMenu(e, p, c);
  };
  node.onpointerleave = () => (node.title = c ? node.getAttribute('aria-label') : p.cwd);
  node.onpointerdown = (e) => {
    if (turns.has(c) || branching || e.button !== 0 || !e.isPrimary) return;
    startDrag(e, node, p, c);
  };
}

// Pointer dragging stays inside the sidebar; native file drops still go to Tauri.
function startDrag(e, node, source, item) {
  const marker = el('div', '', 'drop-marker');
  let destination, index, frame, last;
  function locate() {
    const { clientX: x, clientY: y } = last;
    const bounds = tree.getBoundingClientRect();
    destination = null;
    marker.hidden = true;
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
    const speed = y < bounds.top + 26 ? -6 : y > bounds.bottom - 26 ? 6 : 0;
    if (speed) {
      const before = tree.scrollTop;
      tree.scrollTop += speed;
      if (before !== tree.scrollTop) frame = requestAnimationFrame(locate);
    }
    const groups = [...projects.children];
    const group = groups.find(g => y < g.getBoundingClientRect().bottom) || groups.at(-1);
    destination = item ? store.projects[groups.indexOf(group)] : store;
    const rows = item ? [...group.children].slice(1) : groups.map(g => g.firstChild);
    index = rows.findIndex(row => {
      const box = row.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    if (index < 0) index = rows.length;
    const end = item ? group : groups.at(-1);
    const edge = rows[index]?.getBoundingClientRect().top ?? end.getBoundingClientRect().bottom;
    marker.hidden = false;
    marker.style.left = bounds.left + (item ? 18 : 0) + 'px';
    marker.style.width = bounds.width - (item ? 18 : 0) + 'px';
    marker.style.top = Math.min(bounds.bottom - 2, Math.max(bounds.top, edge - 1)) + 'px';
  }
  tree.onpointermove = (event) => {
    if (event.pointerId !== e.pointerId) return;
    if (!(event.buttons & 1) || !node.isConnected) return finish(event);
    if (!marker.isConnected) {
      if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5) return;
      tree.setPointerCapture(e.pointerId);
      document.body.append(marker);
      node.classList.add('dragging');
    }
    last = event;
    cancelAnimationFrame(frame);
    locate();
  };
  function finish(event) {
    if (event.pointerId !== e.pointerId) return;
    tree.onpointermove = tree.onpointerup = tree.onpointercancel = tree.onlostpointercapture = null;
    document.removeEventListener('keydown', escape);
    cancelAnimationFrame(frame);
    marker.remove();
    node.classList.remove('dragging');
    if (event.type !== 'pointerup' || !destination || !node.isConnected) return;
    const from = item ? source.chats : store.projects;
    const to = item ? destination.chats : store.projects;
    const old = from.indexOf(item || source);
    if (from === to && old < index) index--;
    if (from === to && index === old) return;
    from.splice(old, 1);
    to.splice(index, 0, item || source);
    if (item === chat && destination !== project) {
      project = destination;
      info = null;
      refresh();
    }
    syncSidebar();
  }
  function escape(event) {
    if (event.key === 'Escape') finish(e);
  }
  document.addEventListener('keydown', escape);
  tree.onpointerup = tree.onpointercancel = tree.onlostpointercapture = finish;
}
function syncSidebar() {
  store.active = store.projects.indexOf(project);
  project.current = project.chats.indexOf(chat);
  save();
  sidebar();
}
async function select(p, c = { messages: [] }, keepDraft = false) {
  if (branching) return;
  if (!keepDraft) {
    if (chat?.title) drafts.set(chat, { text: input.value, files, height: input.style.height });
    const draft = drafts.get(c);
    input.value = draft?.text || '';
    input.style.height = draft?.height || '';
    files = draft?.files || [];
    attachments();
  }
  project = p;
  chat = c;
  info = null;
  hideCommands();
  syncSidebar();
  render();
  input.focus();
  markRead();
  await refresh();
}
$('folder').onclick = () => editProject(project);
$('addProject').onclick = () => editProject();
const menu = el('div', '', 'sidebar-menu');
menu.tabIndex = -1;
document.querySelector('aside').oncontextmenu = e => sidebarMenu(e);
document.addEventListener('contextmenu', e => e.preventDefault(), true);
function sidebarMenu(e, p, c) {
  if (branching) return;
  menu.replaceChildren();
  if (c) {
    menu.append(
      button('Open', () => select(p, c, c === chat), '', 'folder'),
      button('Rename', () => renameChat(c), '', 'edit'),
    );
    if (!turns.has(c)) menu.append(
      button('Archive', () => archiveChat(p, c), '', 'archive'),
      button('Delete', () => removeItem(p, c), 'danger', 'trash'),
    );
  } else if (p) {
    menu.append(
      button('New chat', () => select(p), '', 'edit'),
      button('Edit project', () => editProject(p), '', 'settings'),
      button('Context', () => context(true, p), '', 'layers'),
    );
    if (!p.home && !p.chats.some(item => turns.has(item)))
      menu.append(button('Delete project', () => removeItem(p), 'danger', 'trash'));
  }
  if (p) menu.append(el('hr'));
  const light = localStorage.theme === 'light';
  menu.append(
    button('New project', () => editProject(), '', 'plus'),
    button('Settings', () => $('settings').click(), '', 'settings'),
    button('Archived chats', archivedChats, '', 'archive'),
    button(light ? 'Dark theme' : 'Light theme', () => theme(!light), '', light ? 'moon' : 'sun'),
  );
  document.body.append(menu);
  menu.style.left = Math.min(e.clientX, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.min(e.clientY, innerHeight - menu.offsetHeight - 8) + 'px';
  if (e.button === 2) menu.focus();
  else menu.firstChild.focus();
}
menu.onclick = () => menu.remove();
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target)) menu.remove();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menu.remove();
});
menu.onfocusout = (e) => {
  if (!menu.contains(e.relatedTarget)) menu.remove();
};
function renameChat(c) {
  openPanel('Rename chat', '<form><label>Name<input id="name" required></label><div class="row"><button class="primary">Rename</button></div></form>');
  $('name').value = c.title;
  $('name').select();
  panel.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('name').value.trim();
    if (!name) return notice('Enter a chat name.');
    c.title = name;
    modal.close();
    syncSidebar();
  };
}
function archiveChat(p, c) {
  p.chats.splice(p.chats.indexOf(c), 1);
  (p.archived ??= []).unshift(c);
  if (c === chat) return select(p);
  syncSidebar();
}
function archivedChats() {
  if (branching) return;
  openPanel('Archived chats');
  for (const p of store.projects) {
    if (!p.archived?.length) continue;
    panel.append(el('h3', p.name));
    for (const c of p.archived) {
      const row = el('div', '', 'archived-chat');
      const restore = button('Restore', () => {
        p.archived.splice(p.archived.indexOf(c), 1);
        p.chats.unshift(c);
        modal.close();
        select(p, c);
      });
      const remove = button('', () => removeItem(p, c), 'danger', 'trash');
      remove.title = 'Delete chat';
      remove.setAttribute('aria-label', `Delete ${c.title}`);
      row.append(el('span', c.title), restore, remove);
      panel.append(row);
    }
  }
  if (!panel.children.length) panel.append(el('p', 'No archived chats'));
}
$('archive').onclick = archivedChats;

let appRequest;
function removeItem(p, c) {
  const archived = c && p.archived?.includes(c);
  const chats = c ? [c] : [...p.chats, ...(p.archived || [])];
  if (chats.some(item => turns.has(item))) return notice('Stop running chats before deleting.');
  const action = c ? 'Delete chat' : 'Delete project';
  openPanel(action + '?');
  panel.append(el('p', c ? `Permanently delete “${c.title}” and its history?`
    : `Permanently delete “${p.name}” and all its chats, including archived chats? Project files and settings will stay on disk.`));
  const row = el('div', '', 'row');
  const cancel = button('Cancel', () => archived ? archivedChats() : modal.close());
  const remove = button(action, async () => {
    cancel.disabled = remove.disabled = $('close').disabled = true;
    modal.oncancel = e => e.preventDefault();
    try {
      const sessions = chats.map(item => item.session).filter(Boolean);
      if (sessions.length) await appRequest({ action: 'delete-chats', sessions });
      await forgetCalls(chats);
    } catch (error) {
      return notice(error);
    } finally {
      cancel.disabled = remove.disabled = $('close').disabled = false;
      modal.oncancel = null;
    }
    if (c) {
      const list = archived ? p.archived : p.chats;
      list.splice(list.indexOf(c), 1);
    } else store.projects.splice(store.projects.indexOf(p), 1);
    if (archived) archivedChats();
    else modal.close();
    if (c === chat) return select(p);
    if (!c && p === project) return select(store.projects.find(item => item.home));
    syncSidebar();
  }, 'danger', 'trash');
  row.append(cancel, remove);
  panel.append(row);
  cancel.focus();
}
function projectTabs(p, current) {
  tabs({ General: () => editProject(p), Model: () => settings(true, p), Context: () => context(true, p) }, current);
}
function globalTabs(current) {
  tabs({ Model: () => settings(false), Context: () => context(false), Runtime: runtime }, current);
}
function editProject(p) {
  if (branching) return;
  openPanel(
    p ? `Project · ${p.name}` : 'New project',
    `<label>Name<input id="name"></label><label>Working directory<div class="row"><input id="cwd"><button id="browse">Browse…</button></div></label><fieldset><legend>Project color</legend><div id="colors"></div></fieldset><div class="row"><button id="save" class="primary">Save project</button></div>`,
  );
  if (p) projectTabs(p, 'General');
  if (p && !p.home) $('save').before(button('Delete project', () => removeItem(p), 'danger', 'trash'));
  $('name').value = p?.name || '';
  $('cwd').value = p?.cwd || '';
  for (const color of Object.keys(colors)) {
    const swatch = el('input', '', 'swatch');
    swatch.type = 'radio';
    swatch.name = 'color';
    swatch.title = swatch.value = color;
    swatch.setAttribute('aria-label', color);
    swatch.checked = color === (p?.color || 'Sky');
    tint(swatch, color);
    $('colors').append(swatch);
  }
  $('browse').onclick = async () => {
    const path = await dialog.open({ directory: true });
    if (path) {
      $('cwd').value = path;
      $('name').value ||= path.split('/').pop();
    }
  };
  $('save').onclick = async () => {
    const name = $('name').value.trim(),
      color = $('colors').querySelector(':checked').value,
      cwd = $('cwd').value.trim();
    if (!name || !cwd.startsWith('/')) return notice('Enter a name and absolute folder path.');
    const saveButton = $('save');
    const { cwd: real } = await invoke('project', { cwd, request: {} });
    if (!modal.open || !saveButton.isConnected) return;
    modal.close();
    if (!p) {
      const created = { name, color, cwd: real, chats: [] };
      store.projects.unshift(created);
      return select(created);
    }
    Object.assign(p, { name, color, cwd: real });
    syncSidebar();
    if (p === project) await refresh();
  };
}
// Browse the images already displayed in this conversation or pending draft.
function viewImage(selected) {
  const scope = selected.closest('#files, #messages');
  const images = [...scope.querySelectorAll('.preview img')];
  let index = images.indexOf(selected), scale, x, y, drag;
  openPanel('Image');
  const stage = el('div', '', 'viewer');
  const image = el('img');
  image.draggable = false;
  image.referrerPolicy = 'no-referrer';
  stage.append(image);
  const controls = el('div', '', 'viewer-controls');
  const count = el('small'), size = el('small');
  function control(label, glyph, click) {
    const b = button('', click, '', glyph);
    b.title = label;
    b.setAttribute('aria-label', label);
    controls.append(b);
    return b;
  }
  if (images.length > 1) {
    control('Previous image', 'left', () => show(-1));
    controls.append(count);
    control('Next image', 'right', () => show(1));
  }
  controls.append(size);
  control('Zoom out', 'minus', () => zoom(0.8));
  control('Fit image', 'fit', reset);
  control('Zoom in', 'plus', () => zoom(1.25));
  panel.append(stage, controls);
  function paint() {
    const clamp = (v, limit) => Math.sign(v) * Math.min(Math.abs(v), Math.max(0, limit / 2));
    x = clamp(x, image.width * scale - stage.clientWidth);
    y = clamp(y, image.height * scale - stage.clientHeight);
    image.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
    stage.classList.toggle('zoomed', scale > 1);
  }
  function reset() {
    scale = 1;
    x = y = 0;
    paint();
  }
  function zoom(factor) {
    const next = Math.max(1, Math.min(16, scale * factor));
    x *= next / scale;
    y *= next / scale;
    scale = next;
    paint();
  }
  function show(step) {
    index = (index + step + images.length) % images.length;
    const item = images[index];
    $('heading').textContent = image.alt = item.alt;
    count.textContent = `${index + 1} / ${images.length}`;
    size.textContent = '';
    image.onload = () => size.textContent = `${image.naturalWidth} × ${image.naturalHeight}`;
    image.onerror = () => size.textContent = 'Image unavailable';
    image.src = item.src;
    reset();
  }
  stage.onwheel = e => {
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  };
  stage.ondblclick = () => scale > 1 ? reset() : zoom(2);
  stage.onpointerdown = e => {
    if (e.button || scale === 1) return;
    stage.setPointerCapture(e.pointerId);
    drag = [e.clientX - x, e.clientY - y];
  };
  stage.onpointermove = e => {
    if (!drag) return;
    x = e.clientX - drag[0];
    y = e.clientY - drag[1];
    paint();
  };
  stage.onlostpointercapture = () => drag = null;
  modal.onkeydown = e => {
    if (e.key === 'ArrowLeft') show(-1);
    if (e.key === 'ArrowRight') show(1);
    if (e.key === '+' || e.key === '=') zoom(1.25);
    if (e.key === '-') zoom(0.8);
    if (e.key === '0') reset();
  };
  modal.addEventListener('close', () => {
    modal.onkeydown = null;
    if (stage.isConnected) panel.replaceChildren();
  }, { once: true });
  show(0);
}
document.querySelector('main').addEventListener('click', e => {
  const image = e.target.closest('.preview')?.querySelector('img');
  const link = e.target.closest('.assistant a');
  if (link) e.preventDefault();
  if (image) viewImage(image);
  else if (link) invoke('open_link', { url: link.href });
});
// Pipe can inherit a terminal on stderr. Clean saved output as well as new replies.
function plainOutput(text) {
  return text.replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
}
// Mirror extensions.terminal.colored without enabling ANSI or interpreting HTML.
function shell(node, text) {
  let lead = true;
  for (const word of text.match(/'[^']*'?|"(?:\\.|[^"\\])*"?|&&|\|\||[^\s|;&()'"]+|\s+|./g) || []) {
    const operator = /^[|;&()]/.test(word);
    const cls = /^["']/.test(word) ? 'quoted' : word.startsWith('-') ? 'option' : operator ? 'operator'
      : lead && !word.includes('=') && word.trim() ? 'accent' : '';
    node.append(cls ? el('span', word, cls) : word);
    lead = operator || (lead && (!word.trim() || word.includes('=')));
  }
}

// Keep potentially large tool transcripts out of the synchronous workspace quota.
const transcripts = new Promise((resolve, reject) => {
  const request = indexedDB.open('activity', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('calls');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function calls(mode = 'readonly') {
  const tx = (await transcripts).transaction('calls', mode);
  tx.onabort = () => notice(tx.error || 'Could not access command history');
  return tx.objectStore('calls');
}
async function forgetCalls(chats) {
  // Branches share immutable transcripts until their last reference is removed.
  const ids = new Set(chats.flatMap(c => c.messages.flatMap(m => (m.tools || []).map(t => t.id))).filter(Boolean));
  if (!ids.size) return;
  for (const p of store.projects) for (const c of [...p.chats, ...(p.archived || [])]) {
    if (chats.includes(c)) continue;
    for (const m of c.messages) for (const tool of m.tools || []) ids.delete(tool.id);
  }
  if (!ids.size) return;
  const records = await calls('readwrite');
  for (const id of ids) records.delete(id);
  await new Promise((resolve, reject) => {
    records.transaction.oncomplete = resolve;
    records.transaction.onabort = () => reject(records.transaction.error);
  });
}
const live = new Map();
function status(tool) {
  if (typeof tool === 'string') return '';
  if (live.has(tool.id)) return 'Running';
  if (tool.seconds == null) return 'Interrupted';
  return tool.ok === null ? 'In progress' : tool.ok ? 'Completed' : 'Failed';
}
function duration(tool) {
  const s = tool.seconds;
  return s == null ? '' : s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`;
}
function showCall(tool, record) {
  const content = el('div', '', 'transcript');
  content.dataset.id = tool.id || '';
  const meta = [status(tool), duration(tool)];
  const args = record?.input;
  const command = tool.name === 'terminal' && args?.command;
  const input = el('pre');
  if (command && typeof command === 'string') {
    shell(input, plainOutput(command));
    const options = Object.entries(args).filter(([key]) => key !== 'command');
    for (const [key, value] of options) {
      if (key === 'input') input.append('\n\nstdin:\n' + value);
      else meta.push(key + ' ' + JSON.stringify(value));
    }
  } else input.textContent = plainOutput(typeof args === 'object' ? JSON.stringify(args, null, 2) : args || tool.text || tool);
  if (meta[0]) content.append(el('small', meta.filter(Boolean).join(' · ')));
  content.append(el('h3', record ? 'Input' : 'Summary'), input);
  if (record?.output !== undefined) content.append(el('h3', 'Output'), el('pre', plainOutput(record.output) || 'No output'));
  panel.replaceChildren(content);
}
async function inspectCall(tool) {
  openPanel(tool.name === 'terminal' ? 'Terminal' : tool.name || 'Command');
  if (!tool.id || live.has(tool.id)) return showCall(tool, live.get(tool.id));
  const current = page;
  const request = (await calls()).get(tool.id);
  request.onsuccess = () => {
    if (current === page) showCall(tool, request.result);
  };
}
async function finishCall({ tool, record }, output) {
  live.delete(tool.id);
  record.output = output;
  if (modal.open && panel.firstChild?.dataset?.id === tool.id) showCall(tool, record);
  (await calls('readwrite')).put(record, tool.id);
}
function activity(group, tools) {
  if (!group.firstChild) group.append(el('summary'));
  const failed = tools.filter(t => t.ok === false).length;
  const summary = group.firstChild;
  const label = tools.every(t => !t.name || t.name === 'terminal') ? 'command' : 'action';
  const title = `${tools.length} ${label}${tools.length === 1 ? '' : 's'}` + (failed ? ` · ${failed} failed` : '');
  if (summary.textContent !== title) summary.textContent = title;
  tools.forEach((tool, i) => {
    let row = group.children[i + 1];
    if (row?.tool !== tool) {
      const code = el('code');
      const text = plainOutput(tool.text ?? tool);
      if (!tool.name || tool.name === 'terminal') shell(code, text);
      else code.textContent = text;
      const b = button('', () => inspectCall(tool), 'step');
      b.tool = tool;
      b.append(code, el('time'));
      if (row) row.replaceWith(b);
      else group.append(b);
      row = b;
    }
    const state = status(tool);
    if (row.dataset.state !== state) {
      row.dataset.state = state;
      row.setAttribute('aria-description', state);
      row.lastChild.textContent = duration(tool);
    }
  });
}
function promptText(m) {
  return m.text + (m.files?.length ? '\n\nLocal attachments (use these paths):\n' + m.files.join('\n') : '');
}
let branching = false;
async function branchChat(m) {
  if (turns.has(chat) || branching) return;
  const p = project, source = chat;
  const messages = source.messages.slice(0, source.messages.indexOf(m) + 1);
  const text = promptText(m);
  const occurrence = messages.filter(item => item.role === m.role && promptText(item) === text).length;
  branching = true;
  let result;
  try {
    result = await scopedRequest(p)({
      action: 'branch-chat', session: source.session, role: m.role, text, occurrence,
    });
  } finally {
    branching = false;
  }
  const base = source.title.replace(/^Branch(?: \d+)? · /, '');
  let title = `Branch · ${base}`;
  for (let n = 2; p.chats.some(c => c.title === title); n++) title = `Branch ${n} · ${base}`;
  const branch = { session: result.session, title, messages };
  p.chats.unshift(branch);
  return select(p, branch, true);
}
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const calendar = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'medium' });
function messageActions(m) {
  const row = el('div', '', 'message-actions');
  function action(name, glyph, click) {
    const b = button('', click, '', glyph);
    b.title = name;
    b.setAttribute('aria-label', name);
    row.append(b);
    return b;
  }
  const copy = action('Copy message', 'copy', async () => {
    const text = m.role === 'user' ? [m.text, ...(m.files || [])].filter(Boolean).join('\n') : plainOutput(m.text);
    await invoke('copy_text', { text });
    copy.innerHTML = icon('check');
    setTimeout(() => { copy.innerHTML = icon('copy'); }, 1400);
  });
  if (m.role === 'assistant' || (m.role === 'user' && !m.text.startsWith('/')))
    action('Branch in new chat', 'branch', () => branchChat(m)).className = 'branch';
  if (m.at) {
    const date = new Date(m.at);
    const format = date.toDateString() === new Date().toDateString() ? clock : calendar;
    const time = el('time', format.format(date));
    time.dateTime = date.toISOString();
    time.title = fullDate.format(date);
    row.append(time);
  }
  return row;
}
function render() {
  const box = $('messages');
  const turn = turns.get(chat), busy = !!turn;
  if (box.chat !== chat || chat.messages.at(-1)?.role === 'user') follow = true;
  if (box.chat !== chat) {
    box.replaceChildren();
    box.chat = chat;
  }
  document.body.classList.toggle('empty', !chat.messages.length);
  // Retain disclosures, focus and selection while the assistant streams.
  chat.messages.forEach((m, i) => {
    let node = box.children[i];
    if (!node) {
      node = m.tools ? el('details', '', 'activity') : el('div', '', 'entry');
      if (!m.tools) node.append(el('div', '', `message ${m.role}`), messageActions(m));
      box.append(node);
    }
    if (m.tools) return activity(node, m.tools);
    const branch = node.lastChild.querySelector('.branch');
    if (branch) branch.disabled = busy || !chat.session;
    node = node.firstChild;
    if (node.source === m.text) return;
    node.source = m.text;
    node.replaceChildren();
    if (m.role === 'assistant') markdown(node, m.text, m.cwd || project.cwd);
    else node.textContent = m.role === 'user' ? m.text : plainOutput(m.text);
    if (m.files?.length) {
      const media = el('div', '', 'media');
      for (const file of m.files) media.append(preview(file) || el('small', file));
      node.append(media);
    }
  });
  $('progress').hidden = !busy;
  turn?.paint();
  $('send').innerHTML = icon(busy ? 'stop' : 'send');
  $('send').title = busy ? 'Stop' : 'Send';
  input.disabled = busy || !ready;
  $('send').disabled = !ready || (busy && !turn.session);
  if (follow) thread.scrollTop = thread.scrollHeight;
}
function attachments(paths = []) {
  files = [...new Set([...files, ...paths])];
  $('files').replaceChildren();
  for (const f of files) {
    const image = preview(f);
    const b = button(
      image ? '' : f.split('/').pop(),
      () => {
        files = files.filter((x) => x !== f);
        attachments();
      },
      '',
      'x',
    );
    b.title = `Remove ${f}`;
    if (image) {
      const tile = el('div', '', 'tile');
      b.className = 'remove';
      tile.append(image, b);
      $('files').append(tile);
    } else $('files').append(b);
  }
}
$('attach').onclick = async () => attachments((await dialog.open({ multiple: true })) || []);
webview.getCurrentWebview().onDragDropEvent(({ payload }) => {
  document.body.classList.toggle('drop', ['enter', 'over'].includes(payload.type));
  if (payload.type === 'drop' && !modal.open) attachments(payload.paths);
});
input.onpaste = async (e) => {
  e.preventDefault();
  const clip = await invoke('paste');
  if (clip.files) attachments(clip.files);
  else {
    input.setRangeText(clip.text, input.selectionStart, input.selectionEnd, 'end');
    input.oninput();
  }
};
const commands = $('commands');
let picked = -1;
function hideCommands() {
  commands.hidden = true;
  input.removeAttribute('aria-activedescendant');
  picked = -1;
}
function suggestCommands() {
  hideCommands();
  const match = input.value.match(/^\/(\S*)(?: (\S*))?$/);
  if (!match || !info || turns.has(chat)) return;
  const [, prefix, argument] = match;
  commands.replaceChildren();
  function offer(value, description) {
    const row = button(value, () => {
      input.value = value + ' ';
      input.focus();
      input.oninput();
    });
    row.id = `choice-${commands.childElementCount}`;
    row.tabIndex = -1;
    row.setAttribute('role', 'option');
    row.append(el('small', description));
    row.title = description;
    commands.append(row);
  }
  for (const { names, description, options } of info.commands) {
    if (argument === undefined) {
      const name = names.find(n => n.startsWith(prefix));
      if (name) offer('/' + name, description);
    } else if (names.includes(prefix)) {
      for (const [option, about] of Object.entries(options))
        if (option.startsWith(argument)) offer(`/${prefix} ${option}`, about);
    }
  }
  if (!commands.childElementCount) return;
  commands.hidden = false;
  commands.scrollTop = 0;
}
commands.onmousedown = e => e.preventDefault();
input.onblur = hideCommands;
input.onfocus = suggestCommands;
input.oninput = () => {
  input.style.height = 'auto';
  input.style.height = `${Math.max(56, input.scrollHeight)}px`;
  suggestCommands();
};
input.onkeydown = (e) => {
  if (e.isComposing || e.shiftKey) return;
  if (!commands.hidden) {
    const rows = commands.children;
    if (e.key === 'Escape') {
      e.preventDefault();
      return hideCommands();
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      rows[picked]?.removeAttribute('aria-selected');
      picked = e.key === 'ArrowDown' ? (picked + 1) % rows.length : (picked <= 0 ? rows.length : picked) - 1;
      rows[picked].setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', rows[picked].id);
      rows[picked].scrollIntoView({ block: 'nearest' });
      return;
    }
    const partial = !input.value.includes(' ') && input.value !== '/' &&
      !info.commands.some(c => c.names.includes(input.value.slice(1)));
    if (e.key === 'Tab' || (e.key === 'Enter' && (picked >= 0 || partial))) {
      e.preventDefault();
      const row = rows[Math.max(0, picked)];
      const run = e.key === 'Enter' && picked >= 0 && !input.value.includes(' ');
      row.click();
      if (run) send();
      return;
    }
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    send();
  }
};
document.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'a' && !e.altKey && !modal.open) {
    if (e.target.matches('input, textarea, select') && (e.target !== input || input.value)) return;
    e.preventDefault();
    if (e.target === input) input.blur();
    window.getSelection().selectAllChildren($('messages'));
  }
  if (e.ctrlKey && e.key === 'n' && !modal.open) {
    e.preventDefault();
    select(project);
  }
};
$('send').onclick = () => {
  const turn = turns.get(chat);
  return turn ? invoke('stop', { cwd: turn.cwd, session: turn.session }) : send();
};
function turnProgress(owner, cwd) {
  const started = performance.now();
  let phase = 'Working', pausedAt = null, paused = 0;
  function state(text) {
    phase = text;
    if (text === 'Paused') pausedAt ??= performance.now();
    else if (pausedAt !== null) {
      paused += performance.now() - pausedAt;
      pausedAt = null;
    }
  }
  function paint() {
    const seconds = Math.floor(((pausedAt ?? performance.now()) - started - paused) / 1000);
    $('elapsed').textContent = seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : seconds ? `${seconds}s` : '';
    $('progress').classList.toggle('paused', pausedAt !== null);
    if ($('phase').textContent !== phase) $('phase').textContent = phase;
  }
  const clock = setInterval(() => {
    if (chat === owner) paint();
  }, 1000);
  return { cwd, state, paint, stop: () => clearInterval(clock) };
}
async function send() {
  const text = input.value.trim();
  if (turns.has(chat) || branching || !ready || (!text && !files.length)) return;
  if (text === '/') {
    input.focus();
    return suggestCommands();
  }
  hideCommands();
  if (text === '/new' || text === '/clear') {
    return select(project);
  }
  if (['/model', '/provider'].includes(text)) {
    input.value = '';
    return settings(true);
  }
  if (info && !info.model && !text.startsWith('/')) return settings(!project.home);
  if (!chat.title) {
    chat.title = (text || files[0].split('/').pop()).slice(0, 55);
    project.chats.unshift(chat);
    project.current = 0;
    sidebar();
    chatRows.get(chat).scrollIntoView({ block: 'nearest' });
  }
  const owner = chat, messages = owner.messages;
  messages.push({ role: 'user', text, files, at: Date.now() });
  const prompt = promptText(messages.at(-1));
  input.value = '';
  input.style.height = '';
  files = [];
  attachments();
  const progress = turnProgress(owner, project.cwd);
  turns.set(owner, progress);
  delete owner.unread;
  chatStatus(owner);
  render();
  save();
  let pending, frame;
  const steps = new Map();
  const events = new Channel();
  events.onmessage = (e) => {
    if (e.session) {
      owner.session = progress.session = e.session;
      save();
    }
    if (e.phase) progress.state(e.phase);
    if (e.delta || e.assistant) {
      if (!pending && e.delta) progress.state('Writing');
      if (!pending) {
        pending = { role: 'assistant', cwd: progress.cwd, text: '', at: Date.now() };
        messages.push(pending);
      }
      pending.text = e.assistant || pending.text + e.delta;
      if (e.assistant) pending = null;
    }
    if (typeof e.tool === 'string') {
      progress.state('Working');
      pending = null;
      if (!messages.at(-1)?.tools) messages.push({ tools: [] });
      messages.at(-1).tools.push(e.tool);
    }
    if (e.toolStart) {
      const tools = messages.at(-1).tools;
      const { id, name, input } = e.toolStart;
      let args = input;
      try { args = JSON.parse(input); } catch { /* malformed model arguments */ }
      const tool = { id, name, text: tools.pop().slice(0, 512) };
      tools.push(tool);
      const record = { input: args };
      live.set(id, record);
      steps.set(id, { tool, record });
    }
    if (e.toolEnd) {
      const { id, seconds, ok, output } = e.toolEnd;
      const step = steps.get(id);
      Object.assign(step.tool, { seconds, ok });
      finishCall(step, output);
      steps.delete(id);
    }
    if (e.output !== undefined || e.error)
      messages.push({
        at: Date.now(), role: e.error || e.code ? 'error' : 'command',
        text: e.error || e.output.trim() || 'Done',
      });
    if (owner === chat && !frame)
      frame = requestAnimationFrame(() => {
        frame = null;
        if (owner === chat) render();
      });
    if (!turns.has(owner)) save();
  };
  try {
    await invoke('turn', { cwd: progress.cwd, session: owner.session || null, text: prompt, events });
  } catch (e) {
    messages.push({ role: 'error', text: String(e), at: Date.now() });
  } finally {
    progress.stop();
    turns.delete(owner);
    for (const step of steps.values()) finishCall(step);
    if (owner === chat) {
      render();
      if (!modal.open) input.focus();
    }
    if (owner !== chat || !readingLatest())
      owner.unread = messages.at(-1)?.role === 'error' ? 'failed' : 'ready';
    chatStatus(owner);
    save();
    if (owner === chat && text.startsWith('/')) await refresh();
  }
}
function tabs(entries, current) {
  const row = el('div', '', 'row tabs');
  for (const [name, fn] of Object.entries(entries))
    row.append(button(name, fn, current === name ? 'selected' : ''));
  panel.prepend(row);
}
async function loadPanel(title, request) {
  if (!modal.open) openPanel(title, '<p>Loading…</p>');
  const id = ++page;
  const data = await request();
  if (modal.open && id === page) return data;
}
async function settings(scoped, p = project, selected) {
  if (branching) return;
  const request = scopedRequest(p, scoped);
  const title = scoped ? `Project · ${p.name}` : 'Settings';
  const s = await loadPanel(title, request);
  if (!s) return;
  openPanel(
    title,
    `<p id="scope"></p><label>Provider<select id="provider"></select></label>
    <div id="account" hidden><div class="row"><small id="status"></small><button id="login"></button></div></div>
    <label id="modelField">Model ID<input id="modelId" placeholder="Provider’s exact model ID" list="models"><datalist id="models"></datalist></label>
    <label id="apiKey">API key<input id="key" type="password" autocomplete="off"></label><div class="row" id="actions"><button class="primary" id="apply">Save settings</button></div>`,
  );
  $('scope').textContent = scoped
    ? s.cwd
    : 'Global defaults';
  const provider = $('provider');
  for (const [k, p] of Object.entries(s.providers)) provider.add(new Option(p.title, k));
  const current = s.own.provider || (scoped && s.provider);
  provider.value = selected || current || 'openrouter';
  const model = $('modelId');
  if (current === provider.value) model.value = s.own.model || (scoped ? s.model : '');
  $('login').onclick = async () => {
    openPanel('Sign in to ChatGPT', `<p id="device">Requesting a device code…</p>
      <button id="browser" class="primary" hidden>Open OpenAI in browser</button>
      <p>Only enter your code on OpenAI’s sign-in page. Return here after approving.</p>`);
    const device = $('device');
    $('browser').onclick = () => invoke('open_login');
    const events = new Channel();
    events.onmessage = ({ label }) => {
      device.textContent = label;
      if (device.isConnected) $('browser').hidden = false;
    };
    const cancel = () => invoke('cancel_login');
    modal.addEventListener('close', cancel);
    try {
      await invoke('login', { events });
    } catch (error) {
      if (modal.open && device.isConnected) {
        device.textContent = String(error);
        $('browser').hidden = true;
        panel.append(button('Back to settings', () => settings(scoped, p, provider.value)));
      }
      return;
    } finally {
      modal.removeEventListener('close', cancel);
    }
    if (modal.open && device.isConnected) await settings(scoped, p, provider.value);
  };
  const hint = async () => {
    const codex = s.providers[provider.value]?.codex;
    $('apiKey').hidden = codex;
    $('account').hidden = !codex;
    $('modelField').hidden = $('apply').disabled = codex && !s.signedIn;
    $('models').replaceChildren();
    if (codex) {
      $('status').textContent = s.signedIn ? 'Signed in to ChatGPT · All projects' : 'Use your ChatGPT subscription';
      $('login').textContent = s.signedIn ? 'Sign in again' : 'Sign in with ChatGPT';
      if (!s.signedIn) return;
      const status = $('status');
      try {
        const ids = await request({ action: 'codex-models' });
        if (!status.isConnected || !s.providers[provider.value]?.codex) return;
        $('models').replaceChildren(...ids.map(id => new Option(id, id)));
        model.placeholder = 'Choose a Codex model or enter its ID';
      } catch {
        status.textContent = 'Could not load models. Sign in again or enter a model ID.';
      }
      return;
    }
    model.placeholder = 'Provider’s exact model ID';
    $('key').placeholder = s.providers[provider.value]?.configured
      ? 'Configured · leave blank to keep'
      : 'Leave blank to keep existing key';
  };
  provider.onchange = () => {
    $('key').value = '';
    $('modelId').value = '';
    hint();
  };
  hint();
  async function apply(inherit = false) {
    await request({
      action: 'settings',
      provider: provider.value,
      model: $('modelId').value,
      key: $('key').value,
      inherit,
    });
    await refresh();
    if (!modal.open || !provider.isConnected) return;
    $('key').value = '';
    modal.close();
    notice('Saved');
  }
  $('apply').onclick = () => apply();
  if (scoped) $('actions').prepend(button('Inherit model', () => apply(true)));
  if (scoped) projectTabs(p, 'Model');
  else globalTabs('Model');
}
function runtime() {
  openPanel(
    'Settings',
    `<h3>Updates</h3>
    <div class="row component"><span id="desktop">Desktop</span><small id="desktopStatus"></small></div>
    <div class="row component"><span id="agent">Runtime</span><small id="agentStatus"></small></div>
    <div class="row"><button id="update" class="primary">Check for updates</button></div>
    <h3 id="maintenance">Recovery</h3>
    <div class="row"><button id="repair">Reinstall runtime</button><button id="reset" class="danger">Reset configuration</button></div>`,
  );
  const desktop = $('desktop'), agent = $('agent'), update = $('update');
  invoke('desktop_version').then(version => desktop.textContent = `Desktop ${version}`);
  if (info) agent.textContent = `Runtime ${info.version}`;
  update.disabled = !ready;
  function maintenanceBlocked() {
    if (!turns.size) return false;
    notice('Stop running chats before changing the runtime.');
    return true;
  }
  $('repair').onclick = async () => {
    if (maintenanceBlocked()) return;
    if (await dialog.confirm('Reinstall the runtime from scratch? Chats and settings will be kept.'))
      await boot(true);
  };
  $('reset').onclick = async () => {
    if (maintenanceBlocked()) return;
    if (await dialog.confirm('Back up and reset all app agent settings and trust decisions?')) {
      const folder = await invoke('reset');
      modal.close();
      await boot(false);
      notice(`Backup: ${folder}`);
    }
  };
  const components = [
    { command: 'runtime_update', status: $('agentStatus') },
    { command: 'update', status: $('desktopStatus') },
  ];
  async function check(item) {
    item.status.textContent = 'Checking…';
    try {
      item.target = await invoke(item.command, { target: null });
      item.status.textContent = item.target === null ? 'Local build' : item.target ? `→ ${item.target}` : 'Up to date';
    } catch (error) {
      item.status.textContent = 'Check failed';
      if (modal.open && update.isConnected) notice(error);
    }
  }
  update.onclick = async () => {
    const pending = components.filter(item => item.target);
    if (!pending.length) {
      update.disabled = true;
      await Promise.all(components.map(check));
      if (components[1].target) update.textContent = 'Update and restart';
      else if (components[0].target) update.textContent = 'Update runtime';
      update.disabled = false;
      return;
    }
    if (maintenanceBlocked()) return;
    // The desktop installer restarts the process, so update the runtime first.
    panel.inert = true;
    $('close').hidden = true;
    modal.oncancel = e => e.preventDefault();
    update.textContent = 'Updating…';
    try {
      for (const item of pending) {
        item.status.textContent = 'Updating…';
        await invoke(item.command, { target: item.target });
        item.status.textContent = 'Up to date';
        if (item.command === 'runtime_update') {
          await refresh();
          agent.textContent = `Runtime ${info.version}`;
        }
      }
    } catch (error) {
      notice(error);
      for (const item of pending)
        if (item.status.textContent === 'Updating…') item.status.textContent = 'Update failed';
    } finally {
      for (const item of pending) item.target = null;
      update.textContent = 'Check for updates';
      panel.inert = false;
      $('close').hidden = false;
      modal.oncancel = null;
    }
  };
  if (ready) globalTabs('Runtime');
}
$('settings').onclick = () => info ? settings(false) : runtime();
$('model').onclick = () => settings(true);
async function context(scoped, p = project) {
  const request = scopedRequest(p, scoped);
  const title = scoped ? `Project · ${p.name}` : 'Settings';
  const s = await loadPanel(title, request);
  if (!s) return;
  openPanel(
    title,
    `<label id="scope"></label><textarea id="instructions" placeholder="Tell the agent how to work here…"></textarea><div class="row"><small>Personal AGENTS.md</small><button class="primary" id="apply">Save instructions</button></div><h3>Active instructions</h3><div id="sources"></div>`,
  );
  if (scoped) projectTabs(p, 'Context');
  else globalTabs('Context');
  $('scope').textContent = scoped ? 'Project instructions' : 'Global instructions';
  const instructions = $('instructions');
  instructions.value = s.instructions;
  $('apply').onclick = async () => {
    const id = page;
    await request({ action: 'write', text: instructions.value });
    await refresh();
    if (!modal.open || id !== page) return;
    await context(scoped, p);
    notice('Saved');
  };
  for (const file of s.context) {
    const title =
      file === s.globalRoot + '/AGENTS.md'
        ? 'Global instructions'
        : file === s.root + '/AGENTS.md'
          ? 'Project instructions'
          : file;
    $('sources').append(
      button(
        title,
        async () => {
          const { text } = await request({ action: 'read', file });
          if (!modal.open || !instructions.isConnected) return;
          openPanel('Imported instructions');
          panel.append(
            el('small', file),
            el('pre', text),
            button('Back', () => context(scoped, p)),
          );
        },
        'wide',
      ),
    );
  }
  if (!s.context.length) $('sources').append(el('small', 'No instructions imported.'));
  const trust = el('details');
  trust.append(el('summary', 'Folder trust · ' + Object.keys(s.folders).length));
  for (const [folder, trusted] of Object.entries(s.folders)) {
    const row = el('div', '', 'row');
    row.append(
      el('small', folder),
      button(trusted ? 'Revoke trust' : 'Trust folder', async () => {
        if (
          !trusted &&
          !(await dialog.confirm(
            `Trust ${folder}? Its .a0lite can run code and its instructions and skills will guide the agent.`,
          ))
        )
          return;
        await request({ action: 'trust', folder, trusted: !trusted });
        await refresh();
        if (modal.open && instructions.isConnected) await context(scoped, p);
      }),
    );
    trust.append(row);
  }
  if (Object.keys(s.folders).length) $('sources').append(trust);
  for (const [label, items] of [
    ['Skills', s.skills],
    ['Plugins', s.plugins],
    ['Extensions', s.extensions],
  ]) {
    const group = el('details', '', 'inventory');
    const entries = Object.entries(items);
    group.append(el('summary', `${label} · ${entries.length}`));
    for (const [name, { title, description }] of entries) {
      const item = el('div');
      const heading = el('strong', title || name);
      if (title && title !== name) heading.title = name;
      item.append(heading);
      if (description) item.append(el('small', description));
      group.append(item);
    }
    panel.append(group);
  }
}
$('context').onclick = () => context(true);
async function boot(repair) {
  ready = false;
  openPanel(repair ? 'Reinstalling runtime…' : 'Preparing A0 Lite…');
  $('close').hidden = true;
  modal.oncancel = (e) => e.preventDefault();
  try {
    const cwd = await invoke('install', { repair });
    appRequest = scopedRequest({ cwd });
    if (!store.projects.length) store.projects.push({ name: 'Home', home: true, cwd, chats: [] });
    const p = store.projects[store.active];
    ready = true;
    modal.close();
    await select(p, p.chats[p.current]);
    await invoke('content_ready', { success: true });
  } catch (e) {
    await invoke('content_ready', { success: false });
    if (!ready) runtime();
    notice(e);
  } finally {
    $('close').hidden = false;
    modal.oncancel = null;
  }
}
boot(false);
