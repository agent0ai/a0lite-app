import { markdown, attachment, previewUrl } from './markdown.js';
const {
  core: { invoke, Channel },
  dialog,
  webview,
} = window.__TAURI__;
const $ = (id) => document.getElementById(id);
const icons = {
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  copy: 'M8 8h13v13H8zM15 5V3H3v12h2',
  check: 'M4 13l5 5L20 6',
  branch: 'M6 4v16M6 14h6q6 0 6-6V4m-4 4 4-4 4 4',
  upgrade: 'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20M12 16.5v-9m-4 4 4-4 4 4',
  cleanup: 'M21 3l-9 9m-3-2 5 5-3 6H2l3-7zM5 14l6 7M15 21h6',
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
    localStorage.workspace = JSON.stringify(store, (key, value) => key === 'messages' || key === 'offset' ? undefined : value);
  } catch {
    notice('Not enough storage to save the chat list.');
  }
}
function scopedRequest({ cwd }, scoped) {
  return (data = {}) => invoke('project', { cwd, request: { project: scoped, ...data } });
}
let refreshing = 0;
async function refresh() {
  const id = ++refreshing;
  const current = project;
  const cwd = current.cwd;
  const data = await scopedRequest(current, true)({ session: chat.session });
  if (id !== refreshing || current !== project || cwd !== current.cwd) return;
  info = data;
  showTrust(data.folders);
  if (document.activeElement === input) suggestCommands();
  $('model').innerHTML = icon('model');
  const label = [info.provider, info.model || 'Choose model'].filter(Boolean).join(' · ');
  $('model').title = label;
  $('model').append(el('span', label));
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
  scrollHistory();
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
// Untitled chats share one composer across all projects, not a session or CWD.
const newChatDraft = {};
const draftKey = c => c.title ? c : newChatDraft;
let selecting = 0;
async function select(p, c = { messages: [], offset: 0 }, keepDraft = false) {
  if (branching) return;
  const id = ++selecting;
  if (!c.messages) {
    const last = await readHistory(c, undefined, true);
    if (id !== selecting) return;
    c.messages = last?.value.messages || [];
    c.offset = last?.key[1] || 0;
  }
  if (chat && chat !== c) releaseHistory(chat);
  if (chat) drafts.set(draftKey(chat), { text: input.value, files, height: input.style.height });
  if (!keepDraft) {
    const key = draftKey(c);
    const draft = drafts.get(key);
    drafts.delete(key);
    input.value = draft?.text || '';
    input.style.height = draft?.height || '';
    files = draft?.files || [];
    attachments();
  }
  project = p;
  chat = c;
  info = null;
  $('untrusted').hidden = true;
  $('model').textContent = '';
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
$('folder').oncontextmenu = e => {
  if (!project || branching) return;
  menu.replaceChildren();
  projectActions(project);
  showMenu(e);
};
function projectActions(p) {
  menu.append(
    button('New chat', () => select(p), '', 'edit'),
    button('Open folder', () => invoke('open_file', { source: p.cwd, reveal: false }), '', 'folder'),
    button('Edit project', () => editProject(p), '', 'settings'),
    button('Context', () => context(true, p), '', 'layers'),
  );
  if (!p.home && !p.chats.some(item => turns.has(item)))
    menu.append(button('Delete project', () => removeItem(p), 'danger', 'trash'));
}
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
  } else if (p) projectActions(p);
  if (p) menu.append(el('hr'));
  const light = localStorage.theme === 'light';
  menu.append(
    button('New project', () => editProject(), '', 'plus'),
    button('Settings', () => $('settings').click(), '', 'settings'),
    button('Archived chats', archivedChats, '', 'archive'),
    button('Cleanup', () => cleanup(), '', 'cleanup'),
    button(light ? 'Dark theme' : 'Light theme', () => theme(!light), '', light ? 'moon' : 'sun'),
  );
  showMenu(e);
}
function showMenu(e) {
  (modal.open ? modal : document.body).append(menu);
  menu.style.left = Math.min(e.clientX, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.min(e.clientY, innerHeight - menu.offsetHeight - 8) + 'px';
  if (e.button === 2) menu.focus();
  else menu.firstChild.focus();
}
function dismissMenu() {
  menu.remove();
  if (modal.open) modal.focus();
}
menu.onclick = dismissMenu;
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target)) menu.remove();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.isConnected) {
    e.preventDefault();
    dismissMenu();
  }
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

$('cleanup').onclick = () => cleanup();
async function cleanup(threshold = 30) {
  if (branching) return;
  openPanel('Cleanup', `<label class="row cleanup-days">Clean up chats older than
    <input type="number" min="1" step="1" required aria-label="Days"> days.</label>`);
  tabs({ Chats: null }, 'Chats');
  const days = panel.querySelector('input');
  days.value = threshold;
  const count = el('p', 'Loading…');
  const row = el('div', '', 'row');
  const archive = button('Archive', () => apply(false), '', 'archive');
  const remove = button('Delete', () => apply(true), 'danger', 'trash');
  archive.disabled = remove.disabled = true;
  row.append(archive, remove);
  panel.append(count, row);
  days.focus();
  days.select();

  // Existing workspaces have message timestamps but no chat-level timestamp.
  const candidates = [];
  for (const p of store.projects) {
    for (const c of [...p.chats, ...(p.archived || [])]) {
      if (turns.has(c) || !c.history) continue;
      if (c.lastInteraction == null) {
        const tail = c.messages || (await readHistory(c, undefined, true))?.value.messages;
        if (!days.isConnected || !modal.open) return;
        c.lastInteraction = tail?.findLast(m => m.at)?.at || 0;
      }
      if (c.lastInteraction > 0) candidates.push(c);
    }
  }
  const archived = new Set(store.projects.flatMap(p => p.archived || []));
  let matches;
  function update() {
    const cutoff = Date.now() - days.valueAsNumber * 86400000;
    matches = days.validity.valid ? candidates.filter(c => c.lastInteraction < cutoff && !turns.has(c)) : [];
    const active = matches.filter(c => !archived.has(c)).length;
    archive.disabled = !active;
    remove.disabled = !matches.length;
    count.textContent = days.validity.valid ? `${active} active · ${matches.length - active} archived` : 'Enter a whole number of days.';
  }
  days.oninput = update;
  update();

  function apply(deleting) {
    const selected = new Set(matches);
    function finish() {
      for (const p of store.projects) {
        const current = p.chats[p.current];
        if (deleting) {
          if (p.archived) p.archived = p.archived.filter(c => !selected.has(c));
        } else {
          const moved = p.chats.filter(c => selected.has(c));
          if (moved.length) p.archived = moved.concat(p.archived || []);
        }
        p.chats = p.chats.filter(c => !selected.has(c));
        p.current = p.chats.indexOf(current);
      }
      modal.close();
      if (selected.has(chat)) return select(project);
      syncSidebar();
    }
    if (!deleting) return finish();
    const n = selected.size;
    const age = days.valueAsNumber;
    confirmDelete(matches, 'Delete',
      `Permanently delete ${n} ${n === 1 ? 'chat' : 'chats'} older than ${age} ${age === 1 ? 'day' : 'days'} across all projects, including archived chats?`,
      () => cleanup(age), finish);
  }
}

let appRequest;
function removeItem(p, c) {
  const archived = c && p.archived?.includes(c);
  const chats = c ? [c] : [...p.chats, ...(p.archived || [])];
  if (chats.some(item => turns.has(item))) return notice('Stop running chats before deleting.');
  const action = c ? 'Delete chat' : 'Delete project';
  const message = c ? `Permanently delete “${c.title}” and its history?`
    : `Permanently delete “${p.name}” and all its chats, including archived chats? Project files and settings will stay on disk.`;
  confirmDelete(chats, action, message, () => archived ? archivedChats() : modal.close(), () => {
    if (c) {
      const list = archived ? p.archived : p.chats;
      list.splice(list.indexOf(c), 1);
    } else store.projects.splice(store.projects.indexOf(p), 1);
    if (archived) archivedChats();
    else modal.close();
    if (c === chat) return select(p);
    if (!c && p === project) return select(store.projects.find(item => item.home));
    syncSidebar();
  });
}
function confirmDelete(chats, action, message, back, finish) {
  openPanel(action + '?');
  panel.append(el('p', message));
  const row = el('div', '', 'row');
  const cancel = button('Cancel', back);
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
    finish();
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
function showTrust(folders) {
  $('untrusted').hidden = Object.values(folders).every(Boolean);
}
function askTrust({ cwd, folders, snapshot }, back) {
  openPanel('Folder trust', `<p>Only trust folders you know. Instructions and skills guide the agent. Extensions and plugins can run code. Trust includes future files in each checked folder, not its subfolders. Changes apply on the next turn.</p>`);
  const checks = folders.map(({ path: folder, trusted, groups }) => {
    const path = el('label', '', 'trust-path');
    const check = el('input');
    check.type = 'checkbox';
    check.checked = true;
    path.append(check, el('strong', folder), el('small', trusted === null ? 'Undecided' : trusted ? 'Trusted' : 'Declined'));
    const list = el('dl', '', 'trust-preview');
    for (const [label, items] of Object.entries(groups)) {
      list.append(el('dt', label), el('dd', items.join('\n')));
    }
    panel.append(path);
    if (list.childElementCount) panel.append(list);
    return check;
  });
  return new Promise(resolve => {
    const cancel = () => resolve(false);
    modal.addEventListener('close', cancel, { once: true });
    const row = el('div', '', 'row');
    const submit = async all => {
      panel.inert = true;
      try {
        const choices = checks.map(check => all || check.checked);
        await invoke('project', { cwd, request: { action: 'trust', snapshot, choices } });
        modal.removeEventListener('close', cancel);
        resolve(modal.open && row.isConnected);
      } finally {
        panel.inert = false;
      }
    };
    const apply = button('', () => submit(false));
    const update = () => {
      apply.textContent = checks.some(check => check.checked) ? 'Trust selected' : 'Continue without trust';
    };
    for (const check of checks) check.onchange = update;
    update();
    const cancelButton = button('Cancel', () => {
      if (!back) return modal.close();
      modal.removeEventListener('close', cancel);
      cancel();
      return back();
    });
    row.classList.add('trust-actions');
    row.append(cancelButton, apply, button('Trust all', () => submit(true), 'primary'));
    panel.append(row);
    $('close').focus({ preventScroll: true });
    modal.scrollTop = 0;
  });
}
async function reviewTrust(p, back) {
  const preview = await loadPanel('Folder trust', () => scopedRequest(p, true)({ action: 'project-preview' }));
  if (!preview) return;
  if (p === project) showTrust(preview.folders.map(f => f.trusted));
  if (preview.folders.length && !(await askTrust(preview, back))) return;
  if (back) await back();
  else modal.close();
  await refresh();
}
$('untrusted').onclick = () => reviewTrust(project);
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
    const preview = await invoke('project', { cwd, request: { action: 'project-preview' } });
    if (!modal.open || !saveButton.isConnected) return;
    const real = preview.cwd;
    if (p?.cwd !== real && preview.folders.some(f => f.trusted === null) && !(await askTrust(preview))) return;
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
// WebKit's media backend rejects custom schemes. Assemble only the selected
// local clip, in bounded requests, and release its Blob when navigating away.
async function localMedia(url, signal) {
  const parts = [];
  let offset = 0, total, type;
  do {
    const response = await fetch(url, { signal, headers: { Range: `bytes=${offset}-` } });
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range'));
    if (!range || +range[1] !== offset || (total && total !== +range[3])) throw Error('Invalid range');
    total = +range[3];
    if (total > 256 * 1024 * 1024) throw Error('Media too large');
    type = response.headers.get('Content-Type');
    const part = await response.blob();
    offset += part.size;
    if (!part.size || offset !== +range[2] + 1) throw Error('Incomplete media');
    parts.push(part);
  } while (offset < total);
  return new Blob(parts, { type });
}

// Keep each gallery entry tied to its source message, even outside the mounted window.
async function viewMedia(selected) {
  const draft = !!selected.closest('#files');
  const bySource = new Map();
  function group(assets) {
    for (const asset of assets) {
      // Keep first-seen order but use the clicked occurrence for message actions.
      if (asset.kind && (asset === selected.asset || !bySource.has(asset.source)))
        bySource.set(asset.source, { asset, assets, draft });
    }
  }
  function mounted(scope) {
    group([...scope.querySelectorAll('.asset')].map(item => item.asset));
  }
  if (draft) mounted($('files'));
  else if (lengthOf(chat) <= visible.size) box.querySelectorAll('.message').forEach(mounted);
  else {
    const owner = chat, cwd = project.cwd;
    await visitMessages(owner, (m, i) => {
      if (chat !== owner) return;
      if (visible.has(i)) return mounted(visible.get(i));
      const assets = [];
      if (m.role === 'assistant' && /[!\[\/]/.test(m.text))
        markdown(document.createDocumentFragment(), m.text, m.cwd || cwd, assets, located.get(owner));
      for (const file of m.files || []) attachment(file, null, assets, located.get(owner));
      group(assets);
    });
  }
  const entries = [...bySource.values()];
  let index = entries.findIndex(entry => entry.asset === selected.asset);
  if (index < 0 || !selected.isConnected) return;
  openPanel('Preview');
  const stage = el('div', '', 'viewer');
  const controls = el('div', '', 'viewer-controls');
  const count = el('small'), size = el('small');
  let scale, x, y, drag, image, player, mediaUrl, loadingMedia, generation = 0;
  function control(label, glyph, click) {
    const b = button('', click, '', glyph);
    b.title = label;
    b.setAttribute('aria-label', label);
    controls.append(b);
    return b;
  }
  if (entries.length > 1) {
    control('Previous file', 'left', () => show(-1));
    controls.append(count);
    control('Next file', 'right', () => show(1));
  }
  const prev = control('Previous page', 'left', () => show(0, pageNumber - 1));
  controls.append(size);
  const next = control('Next page', 'right', () => show(0, pageNumber + 1));
  const zooms = [control('Zoom out', 'minus', () => zoom(0.8)),
    control('Fit', 'fit', reset), control('Zoom in', 'plus', () => zoom(1.25))];
  let pageNumber;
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
  function stopPlayer() {
    if (!player) return;
    loadingMedia?.abort();
    loadingMedia = null;
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    mediaUrl = null;
    player.onerror = null;
    player.pause();
    player.removeAttribute('src');
    player.load();
    player = null;
  }
  async function show(step, page = 1) {
    const id = ++generation;
    menu.remove();
    stopPlayer();
    drag = image = null;
    stage.classList.remove('zoomed');
    index = (index + step + entries.length) % entries.length;
    stage.entry = entries[index];
    const { asset } = stage.entry;
    const { kind, alt } = asset;
    const pdf = kind === 'pdf';
    $('heading').textContent = alt;
    count.textContent = `${index + 1} / ${entries.length}`;
    size.textContent = '';
    prev.hidden = next.hidden = !pdf;
    prev.disabled = next.disabled = true;
    pageNumber = page;
    for (const b of zooms) b.hidden = !pdf && kind !== 'image';
    const unavailable = async () => {
      if (id !== generation) return;
      if (!asset.remote && !asset.embedded) {
        const paths = [asset.source];
        asset.missing = (await invoke('missing_files', { paths })).length > 0;
        if (id !== generation) return;
      }
      size.textContent = 'Preview unavailable';
      stage.replaceChildren(asset.missing ? button('Locate file…', () => locate(asset, draft)) :
        button('Open', () => openAsset(asset)));
    };
    if (kind === 'video' || kind === 'audio') {
      player = el(kind);
      player.controls = true;
      player.playsInline = true;
      player.onerror = unavailable;
      stage.replaceChildren(player);
      if (asset.remote) player.src = asset.source;
      else {
        loadingMedia = new AbortController();
        try {
          const blob = await localMedia(previewUrl(asset), loadingMedia.signal);
          if (id !== generation) return;
          mediaUrl = URL.createObjectURL(blob);
          player.src = mediaUrl;
        } catch { unavailable(); }
      }
      return;
    }
    image = el('img');
    image.draggable = false;
    image.referrerPolicy = 'no-referrer';
    image.alt = alt;
    stage.replaceChildren(image);
    reset();
    image.onerror = unavailable;
    if (!pdf) {
      image.onload = () => {
        if (id === generation) size.textContent = `${image.naturalWidth} × ${image.naturalHeight}`;
      };
      image.src = previewUrl(asset);
      return;
    }
    try {
      const source = asset.remote ? await invoke('prepare_drag', { source: asset.source }) : asset.source;
      if (id !== generation) return;
      const [pages, src] = await invoke('pdf_page', { source, page });
      if (id !== generation) return;
      size.textContent = `Page ${page} / ${pages}`;
      prev.disabled = page === 1;
      next.disabled = page === pages;
      image.src = src;
    } catch { unavailable(); }
  }
  stage.onwheel = e => {
    if (!image) return;
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  };
  stage.ondblclick = () => image && (scale > 1 ? reset() : zoom(2));
  stage.onpointerdown = e => {
    if (!image || e.button || scale === 1) return;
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
    if (menu.isConnected || e.target === player) return;
    if (e.key === 'ArrowLeft' && entries.length > 1) show(-1);
    if (e.key === 'ArrowRight' && entries.length > 1) show(1);
    if (!image) return;
    if (!next.hidden && e.key === 'PageDown') next.click();
    if (!prev.hidden && e.key === 'PageUp') prev.click();
    if (e.key === '+' || e.key === '=') zoom(1.25);
    if (e.key === '-') zoom(0.8);
    if (e.key === '0') reset();
  };
  modal.addEventListener('close', () => {
    generation++;
    stopPlayer();
    menu.remove();
    modal.onkeydown = null;
    if (stage.isConnected) panel.replaceChildren();
  }, { once: true });
  show(0);
}
document.querySelector('main').addEventListener('click', e => {
  const link = e.target.closest('.assistant a');
  if (link) e.preventDefault();
  const item = e.target.closest('.asset');
  if (item?.asset.missing) locate(item.asset, !!item.closest('#files'));
  else if (item?.asset.kind) viewMedia(item);
  else if (item) openAsset(item.asset);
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

// Only the live tail and the visible window need to stay in memory.
const chunk = 32;
const transcripts = new Promise((resolve, reject) => {
  const request = indexedDB.open('activity', 2);
  request.onupgradeneeded = e => {
    if (!e.oldVersion) request.result.createObjectStore('calls');
    const history = request.result.createObjectStore('history');
    history.createIndex('steps', 'steps', { multiEntry: true });
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
function completed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
function historyRange(c, start = 0, end = Infinity) {
  return IDBKeyRange.bound([c.history, start], [c.history, end]);
}
async function readHistory(c, range = historyRange(c), last = false) {
  const records = (await transcripts).transaction('history').objectStore('history');
  const request = last ? records.openCursor(range, 'prev') : records.getAll(range);
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const saving = new WeakMap();
function releaseHistory(c) {
  if (turns.has(c) || saving.has(c)) return;
  delete c.messages;
  delete c.offset;
}
function writeChunk(records, id, offset, messages) {
  const steps = messages.flatMap(m => m.tools?.map(t => t.id).filter(Boolean) || []);
  records.put({ messages, steps }, [id, offset]);
}
async function persist(c) {
  c.history ||= crypto.randomUUID();
  const db = await transcripts;
  const tx = db.transaction('history', 'readwrite');
  const records = tx.objectStore('history');
  const done = completed(tx);
  saving.set(c, done);
  for (let i = 0; i < c.messages.length; i += chunk) {
    writeChunk(records, c.history, c.offset + i, c.messages.slice(i, i + chunk));
  }
  await done;
  if (saving.get(c) !== done) return;
  saving.delete(c);
  if (c !== chat) releaseHistory(c);
}
async function migrateHistory() {
  await transcripts;
  const legacy = store.projects.flatMap(p => [...p.chats, ...(p.archived || [])]).filter(c => c.messages);
  for (const c of legacy) {
    c.offset = 0;
    if (c.session) c.legacyModel = true;
    await persist(c);
  }
  // Leave the original workspace intact until every write has committed.
  if (legacy.length) save();
}
// Whole-chat actions visit one page at a time, including the unsaved live tail.
async function visitMessages(c, visit, end = Infinity, copyTo) {
  const offset = c.offset, tail = c.messages.slice();
  const tx = (await transcripts).transaction('history', copyTo ? 'readwrite' : 'readonly');
  const records = tx.objectStore('history');
  const page = (start, messages) => {
    const items = messages.slice(0, end - start + 1);
    if (copyTo) writeChunk(records, copyTo, start, items);
    else items.forEach((m, i) => visit(m, start + i));
  };
  if (offset) {
    const request = records.openCursor(historyRange(c, 0, Math.min(end, offset - 1)));
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        page(cursor.key[1], cursor.value.messages);
        cursor.continue();
      } else finish();
    };
  } else finish();
  function finish() {
    for (let i = 0; i < tail.length && offset + i <= end; i += chunk)
      page(offset + i, tail.slice(i, i + chunk));
  }
  await completed(tx);
}
async function calls(mode = 'readonly') {
  const tx = (await transcripts).transaction('calls', mode);
  tx.onabort = () => notice(tx.error || 'Could not access command history');
  return tx.objectStore('calls');
}
async function forgetCalls(chats) {
  // Test references after deleting the pages, in the same transaction.
  const tx = (await transcripts).transaction(['history', 'calls'], 'readwrite');
  const records = tx.objectStore('history');
  const index = records.index('steps');
  for (const c of chats) {
    const range = historyRange(c);
    const cursor = records.openCursor(range);
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) return;
      row.delete();
      for (const id of row.value.steps) {
        const check = index.getKey(id);
        check.onsuccess = () => {
          if (!check.result) tx.objectStore('calls').delete(id);
        };
      }
      row.continue();
    };
  }
  await completed(tx);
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
  if (!group.firstChild) {
    group.append(el('summary'));
    group.limit = 100;
    group.ontoggle = () => {
      if (group.open) activity(group, tools);
      else {
        group.replaceChildren(group.firstChild);
        group.limit = 100;
      }
    };
  }
  const summary = group.firstChild;
  // toolStart can replace the last provisional string without changing length.
  for (let i = group.checked || 0; i < tools.length; i++) {
    if (tools[i].name && tools[i].name !== 'terminal') group.mixed = true;
  }
  group.checked = tools.length - 1;
  const label = group.mixed ? 'action' : 'command';
  const title = `${tools.length} ${label}${tools.length === 1 ? '' : 's'}`;
  if (summary.textContent !== title) summary.textContent = title;
  if (!group.open) return;
  const limit = Math.min(group.limit, tools.length);
  for (let i = 0; i < limit; i++) {
    const tool = tools[i];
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
  }
  if (limit < tools.length && !group.children[limit + 1]) {
    group.append(button('Show more', e => {
      e.currentTarget.remove();
      group.limit += 100;
      activity(group, tools);
    }));
  }
}
function promptText(m) {
  return m.text + (m.files?.length ? '\n\nLocal attachments (use these paths):\n' + m.files.join('\n') : '');
}
let branching = false;
async function branchChat(m, index) {
  if (branching || !chat.session || turns.get(chat)?.partial === m) return;
  const p = project, source = chat;
  branching = true;
  const branch = { history: crypto.randomUUID(), lastInteraction: Date.now() };
  try {
    const text = promptText(m);
    let occurrence = 0;
    await visitMessages(source, item => {
      if (item.role === m.role && !!item.steered === !!m.steered && promptText(item) === text) occurrence++;
    }, index);
    const result = await scopedRequest(p)({
      action: 'branch-chat', session: source.session, role: m.role, text, occurrence, steered: !!m.steered,
    });
    branch.session = result.session;
    await visitMessages(source, null, index, branch.history);
  } finally {
    branching = false;
  }
  const base = source.title.replace(/^Branch(?: \d+)? · /, '');
  let title = `Branch · ${base}`;
  for (let n = 2; p.chats.some(c => c.title === title); n++) title = `Branch ${n} · ${base}`;
  branch.title = title;
  p.chats.unshift(branch);
  return select(p, branch, true);
}
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const calendar = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'medium' });
function copyButton(label, getText) {
  const b = button('', async () => {
    await invoke('copy_text', { text: getText() });
    b.innerHTML = icon('check');
    setTimeout(() => { b.innerHTML = icon('copy'); }, 1400);
  }, '', 'copy');
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
}
function messageActions(m, index) {
  const row = el('div', '', 'message-actions');
  function action(name, glyph, click) {
    const b = button('', click, '', glyph);
    b.title = name;
    b.setAttribute('aria-label', name);
    row.append(b);
    return b;
  }
  row.append(copyButton('Copy message', () => m.role === 'user'
    ? [m.text, ...(m.files || [])].filter(Boolean).join('\n') : plainOutput(m.text)));
  if (m.role === 'assistant' || (m.role === 'user' && !m.text.startsWith('/')))
    action('Branch in new chat', 'branch', () => branchChat(m, index)).className = 'branch';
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
// Estimate unmounted heights for scrollbar jumps. Re-anchor on a retained row
// when sliding the window so variable-height Markdown doesn't move underfoot.
const box = $('messages');
const estimate = 110, windowSize = chunk * 2;
let windowStart = 0, loading, visible = new Map();
function lengthOf(c) {
  return c.offset + c.messages.length;
}
function scrollHistory() {
  if (!chat || box.chat !== chat || !box.childElementCount) return;
  const end = lengthOf(chat);
  const top = thread.getBoundingClientRect().top;
  const first = box.firstElementChild.getBoundingClientRect().top - top;
  const last = box.lastElementChild.getBoundingClientRect().bottom - top;
  let start = windowStart;
  if (follow) start = end - windowSize;
  else if (first > -500 && windowStart) start -= chunk + Math.max(0, Math.floor(first / estimate));
  else if (last < thread.clientHeight + 500 && windowStart + windowSize < end)
    start += chunk + Math.max(0, Math.floor((thread.clientHeight - last) / estimate));
  showWindow(start);
}
function showWindow(start) {
  const c = chat, end = lengthOf(c);
  start = Math.max(0, Math.min(start, end - windowSize));
  if (loading?.chat === c && loading.start === start) return;
  loading = null;
  if (start === windowStart && visible.has(start) && visible.has(Math.min(end, start + windowSize) - 1)) return;
  const from = Math.floor(start / chunk) * chunk;
  const missing = Math.min(c.offset, start + windowSize);
  if (start >= missing || (visible.has(start) && visible.has(missing - 1))) return mount(start, []);
  const request = loading = { chat: c, start };
  readHistory(c, historyRange(c, from, missing - 1)).then(rows => {
    if (loading !== request || chat !== c) return;
    loading = null;
    mount(start, rows.flatMap(row => row.messages));
  });
}
function mount(start, earlier) {
  const end = lengthOf(chat), stop = Math.min(end, start + windowSize);
  const anchor = follow ? null : visible.get(Math.max(start, windowStart));
  const y = anchor?.getBoundingClientRect().top;
  for (const [i, node] of visible) if (i < start || i >= stop) {
    node.remove();
    visible.delete(i);
  }
  windowStart = start;
  const from = Math.floor(start / chunk) * chunk;
  for (let i = stop - 1; i >= start; i--) {
    if (visible.has(i)) continue;
    const m = i < chat.offset ? earlier[i - from] : chat.messages[i - chat.offset];
    const node = m.tools ? el('details', '', 'activity') : el('div', '', 'entry');
    node.message = m;
    if (!m.tools) node.append(el('div', '', `message ${m.role}`), messageActions(m, i));
    visible.set(i, node);
    box.insertBefore(node, visible.get(i + 1) || null);
  }
  paintMessages();
  if (follow) thread.scrollTop = thread.scrollHeight;
  else if (anchor?.isConnected) thread.scrollTop += anchor.getBoundingClientRect().top - y;
  else if (start && stop < end && box.firstChild)
    thread.scrollTop = box.children[chunk].offsetTop - box.offsetTop;
}
function paintMessages(only) {
  const turn = turns.get(chat);
  box.style.paddingTop = `${20 + windowStart * estimate}px`;
  const below = (lengthOf(chat) - windowStart - visible.size) * estimate;
  box.style.paddingBottom = below ? `${below}px` : '';
  for (let node of only ? [only] : visible.values()) {
    const m = node.message;
    if (m.tools) {
      activity(node, m.tools);
      continue;
    }
    const branch = node.lastChild.querySelector('.branch');
    if (branch) branch.disabled = !chat.session || turn?.partial === m;
    node = node.firstChild;
    if (node.source === m.text) continue;
    node.source = m.text;
    node.replaceChildren();
    if (m.role === 'assistant') {
      markdown(node, m.text, m.cwd || project.cwd, null, located.get(chat));
      for (const pre of node.querySelectorAll('pre')) {
        const block = el('div', '', 'code-block');
        pre.replaceWith(block);
        block.append(pre, copyButton('Copy code', () => pre.textContent));
      }
    } else node.textContent = m.role === 'user' ? m.text : plainOutput(m.text);
    if (m.files?.length) {
      const media = el('div', '', 'media');
      for (const file of m.files) media.append(attachment(file, null, null, located.get(chat)));
      node.append(media);
    }
    const row = node.nextElementSibling;
    const assets = collectAssets(node);
    row.querySelector('.download')?.remove();
    if (assets.length) {
      const b = button('', () => {
        if (assets.length === 1 && assets[0].missing) locate(assets[0]);
        else saveAssets(assets);
      }, 'download', 'download');
      b.title = saveLabel(assets);
      b.setAttribute('aria-label', b.title);
      row.firstChild.after(b);
    }
  }
}
function render(streaming = false) {
  const turn = turns.get(chat), busy = !!turn;
  if (box.chat !== chat) {
    follow = true;
    visible.clear();
    box.replaceChildren();
    box.chat = chat;
    windowStart = chat.offset;
    mount(windowStart, []);
  }
  document.body.classList.toggle('empty', !lengthOf(chat));
  if (follow || visible.size < windowSize) showWindow(follow ? lengthOf(chat) - windowSize : windowStart);
  if (streaming) {
    const last = visible.get(lengthOf(chat) - 1);
    if (last) paintMessages(last);
  } else paintMessages();
  $('progress').hidden = !busy;
  turn?.paint();
  $('send').innerHTML = icon(busy ? 'stop' : 'send');
  $('model').disabled = busy;
  $('send').title = busy ? 'Stop' : 'Send';
  input.disabled = !ready;
  if (!streaming) paintPending();
  $('send').disabled = !ready || (busy && !turn.session);
  if (follow) thread.scrollTop = thread.scrollHeight;
}
// A located replacement is scoped to the open chat, never the saved CLI prompt.
const located = new WeakMap();
const pendingFiles = new Set();
let checkTimer;
function collectAssets(scope) {
  const items = new Map();
  for (const item of scope.querySelectorAll('.asset')) {
    const asset = item.asset;
    items.set(asset.source, asset);
    if (!asset.remote && !asset.embedded) pendingFiles.add(item);
  }
  if (pendingFiles.size && !checkTimer) checkTimer = setTimeout(checkFiles, 180);
  return [...items.values()];
}
async function checkFiles() {
  checkTimer = null;
  const items = [...pendingFiles].filter(item => item.isConnected);
  pendingFiles.clear();
  const paths = [...new Set(items.map(item => item.asset.source))];
  if (!paths.length) return;
  const missing = new Set(await invoke('missing_files', { paths }));
  for (const item of items) {
    item.asset.missing = missing.has(item.asset.source);
    item.classList.toggle('missing', item.asset.missing);
  }
}
window.addEventListener('focus', () => {
  collectAssets($('files'));
  collectAssets(box);
  if (ready && info && !modal.open) refresh();
});
async function locate({ original, source }, draft = false, directory = false) {
  const current = chat;
  const path = await dialog.open({ directory, title: `Locate ${source.split('/').pop()}` });
  if (!path || current !== chat) return;
  if (modal.open) modal.close();
  if (draft) {
    files = files.map(f => f === original ? path : f);
    attachments();
  } else {
    if (!located.has(chat)) located.set(chat, new Map());
    located.get(chat).set(original, path);
    for (const node of visible.values()) {
      if ([...node.querySelectorAll('.asset')].some(b => b.asset.original === original))
        node.firstChild.source = null;
    }
    paintMessages();
  }
}
function openAsset({ source, remote, embedded }, reveal = false) {
  if (remote) return invoke('open_link', { url: source });
  if (embedded) return invoke('prepare_drag', { source }).then(path => invoke('open_file', { source: path, reveal }));
  return invoke('open_file', { source, reveal });
}
function saveLabel(assets) {
  return assets.length > 1 ? 'Save all…' : assets[0].remote ? 'Download…' : 'Save a copy…';
}
async function saveAssets(assets) {
  const result = await invoke('save_files', { sources: assets.map(a => a.source) });
  if (result) notice(result);
}
document.addEventListener('contextmenu', e => {
  const entry = e.target.closest('.viewer')?.entry;
  const item = e.target.closest('.asset');
  if (!entry && !item) return;
  const asset = entry?.asset || item.asset;
  const scope = item?.closest('#files, .message');
  const draft = entry ? entry.draft : scope.id === 'files';
  const all = entry ? [...new Map(entry.assets.map(a => [a.source, a])).values()] : collectAssets(scope);
  menu.replaceChildren();
  if (asset.missing) {
    menu.append(button('Locate file…', () => locate(asset, draft), '', 'clip'),
      button('Locate folder…', () => locate(asset, draft, true), '', 'folder'));
  } else {
    menu.append(button('Open', () => openAsset(asset), '', 'right'));
    if (!asset.remote && !asset.embedded)
      menu.append(button('Show in folder', () => openAsset(asset, true), '', 'folder'));
    menu.append(button(saveLabel([asset]), () => saveAssets([asset]), '', 'download'));
  }
  if (all.length > 1) menu.append(button('Save all…', () => saveAssets(all), '', 'download'));
  if (!asset.embedded) menu.append(button(asset.remote ? 'Copy URL' : 'Copy path',
    () => invoke('copy_text', { text: asset.source }), '', 'copy'));
  if (draft) menu.append(button('Remove', () => {
    if (entry) modal.close();
    removeFile(asset.original);
  }, 'danger', 'x'));
  showMenu(e);
});

let dragStart, dragged, preparing;
document.addEventListener('pointerdown', e => {
  const item = e.target.closest('.asset');
  dragged = preparing = false;
  dragStart = e.button === 0 && item && !item.asset.missing ? { item, x: e.clientX, y: e.clientY } : null;
});
document.addEventListener('pointerup', () => { preparing = dragStart = null; });
document.addEventListener('pointercancel', () => { preparing = dragStart = null; });
document.addEventListener('pointermove', async e => {
  if (!dragStart || !(e.buttons & 1)) return;
  const { item, x, y } = dragStart;
  if (Math.hypot(e.clientX - x, e.clientY - y) < 7) return;
  dragStart = null;
  dragged = true;
  let { source, remote, embedded } = item.asset;
  if (remote || embedded) {
    const request = preparing = invoke('prepare_drag', { source });
    source = await request;
    if (preparing !== request || !item.isConnected) return notice('Ready to drag');
  }
  await invoke('drag_file', { source });
});
document.addEventListener('click', e => {
  if (dragged && e.detail && e.target.closest('.asset')) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
function removeFile(path) {
  files = files.filter(f => f !== path);
  attachments();
}
function attachments(paths = []) {
  files = [...new Set([...files, ...paths])];
  const draft = $('files');
  draft.replaceChildren();
  for (const f of files) {
    const item = attachment(f);
    const tile = el('div', '', item.matches('.preview') ? 'tile' : 'file-tile');
    const b = button('', () => removeFile(f), 'remove', 'x');
    b.title = `Remove ${f}`;
    b.setAttribute('aria-label', b.title);
    tile.append(item, b);
    draft.append(tile);
  }
  collectAssets(draft);
  steeringControls();
}
$('attach').onclick = async () => attachments((await dialog.open({ multiple: true })) || []);
webview.getCurrentWebview().onDragDropEvent(({ payload }) => {
  document.body.classList.toggle('drop', ['enter', 'over'].includes(payload.type));
  if (payload.type === 'drop' && !modal.open) attachments(payload.paths);
});
async function paste(e) {
  if (modal.open || !chat || !ready || e.defaultPrevented) return;
  e.preventDefault();
  input.focus();
  const owner = chat;
  const clip = await invoke('paste');
  if (chat !== owner) return;
  if (clip.files) attachments(clip.files);
  else if (clip.text) {
    input.setRangeText(clip.text, input.selectionStart, input.selectionEnd, 'end');
    input.oninput();
  } else notice('No image, file or text on the clipboard');
}
document.addEventListener('paste', paste);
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
  steeringControls();
  suggestCommands();
};
input.onkeydown = (e) => {
  if (e.isComposing || e.shiftKey) return;
  if (!e.metaKey && !e.altKey && !e.ctrlKey && /^F[2-5]$/.test(e.key)) {
    const list = e.key < 'F4' ? 'waiting' : 'queued';
    const items = outboxes.get(chat)?.[list];
    if (items?.length) {
      e.preventDefault();
      return movePending(list, e.key === 'F3' || e.key === 'F5');
    }
  }
  if (e.key === 'Tab' && !e.metaKey && !e.altKey && !e.ctrlKey && turns.has(chat) && (input.value.trim() || files.length)) {
    e.preventDefault();
    return submitPending('queued');
  }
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
// A virtual selection still represents the entire conversation on copy.
document.addEventListener('copy', async e => {
  const selection = window.getSelection();
  if (modal.open || !chat || visible.size === lengthOf(chat) || selection.anchorNode !== box ||
      selection.focusNode !== box || selection.anchorOffset || selection.focusOffset !== box.childElementCount) return;
  e.preventDefault();
  const parts = [];
  await visitMessages(chat, m => {
    if (m.role === 'user' || m.role === 'assistant') parts.push(m.text);
    else if (m.role === 'error' || m.role === 'command') parts.push(plainOutput(m.text));
  });
  await invoke('copy_text', { text: parts.join('\n\n') });
});
document.onkeydown = (e) => {
  // WebKit can skip the textarea paste event for an image-only clipboard.
  if (e.metaKey && !e.shiftKey && !e.altKey && !e.ctrlKey && e.key === 'v') return paste(e);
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
// A Pipe owns one turn. Keep the two lists with its chat, not the visible composer.
const outboxes = new WeakMap();
function outbox(owner) {
  if (!outboxes.has(owner)) outboxes.set(owner, { waiting: [], queued: [] });
  return outboxes.get(owner);
}
function steeringControls() {
  $('steering').hidden = !turns.has(chat) || input.value.trimStart().startsWith('/') || (!input.value.trim() && !files.length);
}
function paintPending() {
  steeringControls();
  const turn = turns.get(chat);
  const area = $('pending');
  area.replaceChildren();
  for (const [list, label] of [['waiting', 'Sending'], ['queued', 'Queued']]) {
    const waiting = list === 'waiting';
    const items = outbox(chat)[list];
    if (!items.length) continue;
    const row = el('div', '', 'row');
    const previews = el('div', '', 'previews');
    row.append(el('small', label));
    for (const item of items) {
      const text = [item.text, ...item.files.map(f => f.split('/').pop())].filter(Boolean).join(' · ');
      const preview = el('div', text, 'ellipsis');
      preview.title = text;
      previews.append(preview);
    }
    function action(title, glyph, edit) {
      const b = button('', () => movePending(list, edit), '', glyph);
      b.title = title;
      b.setAttribute('aria-label', title);
      b.disabled = items.some(item => item.moving) || (waiting && !!turn && (turn.ended || (!edit && !turn.token)));
      row.append(b);
    }
    action(waiting ? 'Edit all waiting messages (F3)' : 'Edit all queued messages (F5)', 'edit', true);
    action(!turn ? 'Send all' : waiting ? 'Interrupt and send all now (F2)' : 'Move all to Sending (F4)', 'send', false);
    row.append(previews);
    area.append(row);
  }
  area.hidden = !area.childElementCount;
  if (follow) thread.scrollTop = thread.scrollHeight;
}
function clearComposer() {
  input.value = '';
  input.style.height = '';
  files = [];
  attachments();
  input.focus();
}
function submitPending(list) {
  const text = input.value.trim();
  if (!turns.has(chat) || (!text && !files.length)) return;
  if (text.startsWith('/')) return notice('Run commands between turns.');
  const item = { id: crypto.randomUUID(), text, files };
  outbox(chat)[list].push(item);
  clearComposer();
  if (list === 'waiting') deliver(chat, [item]);
  paintPending();
}
$('queue').onclick = () => submitPending('queued');
$('wait').onclick = () => submitPending('waiting');

// Serialize additions and withdrawals so an edit cannot overtake the original.
function steer(turn, data, done) {
  turn.writes = turn.writes.then(async () => {
    const accepted = await appRequest({ action: 'steer', session: turn.session, turn: turn.token, ...data });
    done?.(accepted);
  }).catch(notice);
  return turn.writes;
}
function deliver(owner, items) {
  const turn = turns.get(owner);
  if (!turn?.token || turn.ended || !items.length) return;
  steer(turn, { add: items.map(item => ({ id: item.id, text: promptText(item) })) });
}
function combined(items) {
  return { text: items.map(i => i.text).filter(Boolean).join('\n\n'), files: items.flatMap(i => i.files) };
}
function movePending(list, edit) {
  const owner = chat, turn = turns.get(owner), box = outbox(owner);
  const items = box[list].slice();
  if (!items.length || items.some(item => item.moving)) return;
  function move() {
    box[list] = box[list].filter(item => !items.includes(item));
    const message = combined(items);
    if (edit) {
      const draft = owner === chat ? { text: input.value, files } : drafts.get(owner) || {};
      const merged = combined([...items, { text: draft.text, files: draft.files || [] }]);
      if (owner === chat) {
        input.value = merged.text;
        attachments(merged.files);
        input.oninput();
        input.focus();
      } else drafts.set(owner, merged);
    } else if (!turn) runTurn(owner, project.cwd, message);
    else if (list === 'queued') {
      box.waiting.push(...items);
      deliver(owner, items);
    } else turn.immediate = message;
    if (owner === chat) paintPending();
  }
  if (list === 'queued' || !turn) return move();
  if (turn.ended) return;
  if (!turn.token) {
    if (edit) move();
    return;
  }
  for (const item of items) item.moving = true;
  paintPending();
  steer(turn, { take: items.map(i => i.id), interrupt: !edit }, accepted => {
    if (accepted) move();
  }).finally(() => {
    for (const item of items) delete item.moving;
    if (owner === chat) paintPending();
  });
}
async function send() {
  const text = input.value.trim();
  if (branching || !ready || (!text && !files.length)) return;
  if (turns.has(chat)) return submitPending('waiting');
  if (text === '/') {
    input.focus();
    return suggestCommands();
  }
  hideCommands();
  if (text === '/new' || text === '/clear') {
    clearComposer();
    return select(project);
  }
  if (info && (!info.provider || !info.model) && !text.startsWith('/')) return settings(true, project, null, chat);
  if (!chat.title) {
    chat.title = (text || files[0].split('/').pop()).slice(0, 55);
    project.chats.unshift(chat);
    project.current = 0;
    sidebar();
    chatRows.get(chat).scrollIntoView({ block: 'nearest' });
  }
  follow = true;
  const message = { text, files };
  clearComposer();
  return runTurn(chat, project.cwd, message);
}
async function runTurn(owner, cwd, { text, files }) {
  const messages = owner.messages;
  owner.lastInteraction = Date.now();
  messages.push({ role: 'user', text, files, at: owner.lastInteraction });
  const prompt = promptText(messages.at(-1));
  const progress = turnProgress(owner, cwd);
  progress.writes = Promise.resolve();
  turns.set(owner, progress);
  delete owner.unread;
  chatStatus(owner);
  persist(owner);
  if (owner === chat) render();
  save();
  let pending, frame, fullPaint = false, success = false, interrupted = false;
  const steps = new Map();
  const events = new Channel();
  events.onmessage = (e) => {
    if (e.session) {
      owner.session = progress.session = e.session;
      save();
    }
    if (e.steering) {
      progress.token = e.steering;
      deliver(owner, outbox(owner).waiting);
    }
    if (e.joined) {
      const { waiting } = outbox(owner);
      const index = waiting.findIndex(item => item.id === e.joined);
      if (index >= 0) {
        const [{ text, files }] = waiting.splice(index, 1);
        messages.push({ role: 'user', text, files, steered: true, at: Date.now() });
      }
    }
    if (e.done || (e.code === 0 && e.output !== undefined && !e.turn)) success = true;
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
    progress.partial = pending;
    if (e.error === 'Interrupted') interrupted = true;
    else if (e.output?.trim() || e.error || e.code)
      messages.push({
        at: Date.now(), role: e.error || e.code ? 'error' : 'command',
        text: e.error || e.output?.trim() || `Command failed (${e.code})`,
      });
    if (!e.delta) fullPaint = true;
    if (owner === chat && !frame)
      frame = requestAnimationFrame(() => {
        frame = null;
        if (owner === chat) render(!fullPaint);
        fullPaint = false;
      });
    if (!turns.has(owner)) {
      persist(owner);
      save();
    }
  };
  try {
    await invoke('turn', { cwd: progress.cwd, session: owner.session || null, text: prompt, events });
  } catch (e) {
    messages.push({ role: 'error', text: String(e), at: Date.now() });
  } finally {
    progress.stop();
    progress.ended = true;
    await progress.writes;
    if (interrupted && !progress.immediate)
      messages.push({ role: 'error', text: 'Interrupted', at: Date.now() });
    owner.lastInteraction = Date.now();
    await persist(owner).catch(notice);
    const box = outbox(owner);
    let next = progress.immediate;
    if (!next && success) next = box.waiting.length ? combined(box.waiting.splice(0)) : box.queued.shift();
    for (const step of steps.values()) finishCall(step);
    if (next) return runTurn(owner, cwd, next);
    turns.delete(owner);
    if (owner !== chat) releaseHistory(owner);
    else if (!saving.has(owner) && messages.length > windowSize) {
      const trim = Math.floor((messages.length - chunk) / chunk) * chunk;
      loading = null;
      owner.offset += trim;
      messages.splice(0, trim);
    }
    if (owner === chat) {
      render();
      if (!modal.open) input.focus();
    }
    if (owner !== chat || !readingLatest())
      owner.unread = messages.at(-1)?.role === 'error' ? 'failed' : 'ready';
    chatStatus(owner);
    save();
    if (project.cwd === cwd) await refresh();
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
function sessions(p) {
  return [...p.chats, ...(p.archived || [])].map(c => c.session).filter(Boolean);
}
async function settings(scoped, p = project, selected, owner) {
  if (branching || turns.has(owner)) return;
  const request = scopedRequest(p, scoped);
  const title = owner ? 'Chat model' : scoped ? `Project · ${p.name}` : 'Settings';
  const s = await loadPanel(title, () => request({ session: owner?.session }));
  if (!s) return;
  openPanel(
    title,
    `<p id="scope"></p><label>Provider<select id="provider"></select></label>
    <div id="account" hidden><div class="row"><small id="status"></small><button id="login"></button></div></div>
    <label id="urlField" hidden>API URL<input id="apiUrl" type="url" autocomplete="off" spellcheck="false"></label>
    <label id="modelField">Model ID<input id="modelId" placeholder="Provider’s exact model ID" list="models"><datalist id="models"></datalist></label>
    <div id="limits" class="row">
      <label>Compact at (tokens)<input id="compactAt" inputmode="numeric"></label>
      <label>Total limit (tokens)<input id="totalLimit" inputmode="numeric"></label>
    </div>
    <label id="apiKey">API key<input id="key" type="password" autocomplete="off"></label><div class="row" id="actions"><button class="primary" id="apply">Save settings</button></div>`,
  );
  $('scope').textContent = owner ? 'This chat and future chats in this project' : scoped
    ? s.cwd
    : 'Global defaults';
  const provider = $('provider');
  for (const [k, p] of Object.entries(s.providers)) provider.add(new Option(p.title, k));
  const current = owner ? s.provider : s.own.provider || (scoped && s.provider);
  provider.value = selected || current || 'openrouter';
  $('compactAt').value = s.limits.compact;
  $('totalLimit').value = s.limits.limit;
  const model = $('modelId');
  if (current === provider.value) model.value = owner ? s.model : s.own.model || (scoped ? s.model : '');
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
        panel.append(button('Back to settings', () => settings(scoped, p, provider.value, owner)));
      }
      return;
    } finally {
      modal.removeEventListener('close', cancel);
    }
    if (modal.open && device.isConnected) await settings(scoped, p, provider.value, owner);
  };
  const hint = async () => {
    const { codex, url, defaultUrl } = s.providers[provider.value] || {};
    $('urlField').hidden = defaultUrl === undefined;
    $('apiUrl').placeholder = defaultUrl || '';
    $('apiUrl').value = url || '';
    $('apiKey').hidden = codex;
    $('account').hidden = !codex;
    $('limits').hidden = $('modelField').hidden = $('apply').disabled = codex && !s.signedIn;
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
    for (const item of store.projects) {
      const legacy = [...item.chats, ...(item.archived || [])].filter(c => c.legacyModel);
      if (!legacy.length) continue;
      await scopedRequest(item, true)({ action: 'pin-chats', sessions: legacy.map(c => c.session) });
      for (const c of legacy) delete c.legacyModel;
      save();
    }
    if (!provider.isConnected || !modal.open) return;
    const url = $('apiUrl').value.trim();
    await request({
      action: 'settings', composer: !!owner, session: owner?.session,
      sessions: owner ? sessions(p) : undefined,
      provider: provider.value,
      model: $('modelId').value,
      limits: { compact: $('compactAt').value.trim(), limit: $('totalLimit').value.trim() },
      key: $('key').value,
      url: url || s.providers[provider.value]?.url != null ? url : undefined,
      inherit,
    });
    await refresh();
    if (!modal.open || !provider.isConnected) return;
    $('key').value = '';
    modal.close();
    notice('Saved');
  }
  $('apply').onclick = () => apply();
  if (owner) return;
  if (scoped) $('actions').prepend(button('Inherit model', () => apply(true)));
  if (scoped) projectTabs(p, 'Model');
  else globalTabs('Model');
}
const setupSteps = {
  install: [
    ['Downloading uv', 'Fetching and verifying the runtime installer.'],
    ['Setting up Python 3.13', 'Creating a private environment for A0 Lite.'],
    ['Installing A0 Lite', 'Downloading the CLI and its dependencies.'],
    ['Checking the installation', 'Connecting the desktop plugin and testing the CLI.'],
  ],
  runtime_update: [
    ['Checking the runtime', 'Confirming the selected version is still available.'],
    ['Backing up the runtime', 'Saving a copy in case the update fails.'],
    ['Updating A0 Lite', 'Installing the new CLI and its dependencies.'],
    ['Verifying the update', 'Testing the CLI and desktop plugin.'],
  ],
  update: [
    ['Checking the desktop release', 'Confirming the selected version is still available.'],
    ['Downloading the desktop update', 'Fetching and verifying the release from GitHub.'],
    ['Applying the update', 'A0 Lite will restart automatically.'],
  ],
};
function setupProgress(container, command) {
  const steps = setupSteps[command];
  const progress = new Channel();
  const status = el('div', '', 'setup-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  const label = el('strong'), count = el('span'), detail = el('small');
  const line = el('div', '', 'setup-line');
  line.append(document.querySelector('#progress .pulse').cloneNode(true), label, count);
  const track = el('div', '', 'setup-track');
  steps.forEach(() => track.append(el('i')));
  status.append(line, track, detail);
  container.replaceChildren(status);
  function show(step) {
    track.hidden = false;
    const [title, description] = steps[step - 1];
    label.textContent = title;
    count.textContent = `${step} / ${steps.length}`;
    detail.textContent = description;
    [...track.children].forEach((part, i) => part.classList.toggle('filled', i < step));
  }
  progress.onmessage = show;
  if (command === 'install') {
    label.textContent = 'Checking the local runtime…';
    track.hidden = true;
  } else show(1);
  return progress;
}
// Keep checks independent of the settings dialog. Only an explicit click installs.
const components = [
  { command: 'runtime_update', status: 'agentStatus', name: 'Runtime' },
  { command: 'update', status: 'desktopStatus', name: 'Desktop' },
];
let updateTimer, checking = false, applying = false;
function showUpdates() {
  const pending = components.filter(item => item.target);
  const updateNotice = $('updateNotice');
  updateNotice.hidden = !pending.length;
  if (pending.length) {
    updateNotice.title = 'Updates available: ' + pending.map(item => `${item.name} ${item.target}`).join(', ');
    updateNotice.setAttribute('aria-label', updateNotice.title);
  }
  const button = $('update');
  if (!button || applying) return;
  for (const item of components) {
    const status = $(item.status);
    status.textContent = checking ? 'Checking…' : item.target ? `${item.target} available` : item.label || '';
    status.classList.toggle('available', !checking && !!item.target);
  }
  button.disabled = !ready || checking;
  button.textContent = pending.length ? components[1].target ? 'Update and restart' : 'Update runtime' : 'Check for updates';
  $('repair').disabled = $('reset').disabled = checking;
}
async function checkUpdates(manual = false) {
  if (!ready || checking || applying) return;
  checking = true;
  showUpdates();
  const button = $('update');
  await Promise.all(components.map(async item => {
    try {
      item.target = await invoke(item.command, { target: null, progress: new Channel() });
      item.label = item.target === null ? 'Local build' : 'Up to date';
    } catch (error) {
      // A temporary network error doesn't invalidate a previously found update.
      item.label = 'Check failed';
      if (manual && modal.open && button?.isConnected) notice(error);
    }
  }));
  checking = false;
  showUpdates();
}
function scheduleUpdates() {
  clearInterval(updateTimer);
  if (localStorage.autoUpdates === 'off') return;
  checkUpdates();
  updateTimer = setInterval(checkUpdates, 60 * 60 * 1000);
}
$('updateNotice').onclick = runtime;
function runtime() {
  openPanel(
    'Settings',
    `<h3>Updates</h3>
    <div class="row component"><span id="desktop">Desktop</span><small id="desktopStatus"></small></div>
    <div class="row component"><span id="agent">Runtime</span><small id="agentStatus"></small></div>
    <div class="row">
      <label class="row" id="updatePreference"><input type="checkbox" role="switch" id="autoUpdates">Automatic check</label>
      <button id="update" class="primary">Check for updates</button>
    </div>
    <h3 id="maintenance">Recovery</h3>
    <div class="row"><button id="repair">Reinstall runtime</button><button id="reset" class="danger">Reset configuration</button></div>`,
  );
  const desktop = $('desktop'), agent = $('agent'), update = $('update');
  invoke('desktop_version').then(version => desktop.textContent = `Desktop ${version}`);
  if (info) agent.textContent = `Runtime ${info.version}`;
  const automatic = $('autoUpdates');
  automatic.checked = localStorage.autoUpdates !== 'off';
  automatic.onchange = () => {
    localStorage.autoUpdates = automatic.checked ? 'on' : 'off';
    scheduleUpdates();
  };
  showUpdates();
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
  update.onclick = async () => {
    const pending = components.filter(item => item.target);
    if (!pending.length) return checkUpdates(true);
    if (maintenanceBlocked()) return;
    // The desktop installer restarts the process, so update the runtime first.
    applying = true;
    panel.inert = true;
    $('close').hidden = true;
    modal.oncancel = e => e.preventDefault();
    const progressBox = el('div');
    update.hidden = true;
    update.after(progressBox);
    try {
      for (const item of pending) {
        item.label = $(item.status).textContent = 'Updating…';
        const progress = setupProgress(progressBox, item.command);
        await invoke(item.command, { target: item.target, progress });
        item.target = '';
        item.label = 'Up to date';
        if (item.command === 'runtime_update') {
          await refresh();
          agent.textContent = `Runtime ${info.version}`;
        }
      }
    } catch (error) {
      notice(error);
      for (const item of pending)
        if (item.label === 'Updating…') {
          item.target = '';
          item.label = 'Update failed';
        }
    } finally {
      applying = false;
      progressBox.remove();
      update.hidden = false;
      showUpdates();
      panel.inert = false;
      $('close').hidden = false;
      modal.oncancel = null;
    }
  };
  if (ready) globalTabs('Runtime');
}
$('settings').onclick = () => info ? settings(false) : runtime();
$('model').onclick = () => settings(true, project, null, chat);
async function context(scoped, p = project, restore) {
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
  if (p === project) showTrust(s.folders);
  $('scope').textContent = scoped ? 'Personal instructions for this project' : 'Global instructions';
  $('scope').after(el('small', `${s.root}/AGENTS.md · Only for you. Project files are edited separately.`));
  const instructions = $('instructions');
  instructions.value = restore?.draft ?? s.instructions;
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
          ? 'Personal project instructions'
          : file;
    $('sources').append(
      button(
        title,
        async () => {
          const restore = { draft: instructions.value, scroll: modal.scrollTop };
          openPanel('Imported instructions');
          const content = el('pre', 'Loading…');
          panel.append(el('small', file), content, button('Back', () => context(scoped, p, restore)));
          try {
            content.textContent = (await request({ action: 'read', file })).text;
          } catch (error) {
            content.textContent = `Could not open instructions.\n${String(error).trim().split('\n').pop()}`;
          }
        },
        'wide',
      ),
    );
  }
  if (!s.context.length) $('sources').append(el('small', 'No instructions imported.'));
  if (Object.keys(s.folders).length) {
    const skipped = Object.values(s.folders).filter(value => !value).length;
    const review = button(skipped ? `Not used: ${skipped} untrusted folder${skipped === 1 ? '' : 's'} · Review trust` : 'Review folder trust',
      () => {
        const restore = { draft: instructions.value, scroll: modal.scrollTop };
        return reviewTrust(p, () => context(scoped, p, restore));
      }, skipped ? 'danger wide' : 'wide', 'info');
    $('sources').prepend(review);
  }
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
  if (restore) modal.scrollTop = restore.scroll;
}
$('context').onclick = () => context(true);
async function boot(repair) {
  ready = false;
  clearInterval(updateTimer);
  for (const item of components) item.target = item.label = '';
  showUpdates();
  openPanel(repair ? 'Reinstalling the runtime' : 'Setting up A0 Lite');
  const progress = setupProgress(panel, 'install');
  $('close').hidden = true;
  modal.oncancel = (e) => e.preventDefault();
  try {
    const cwd = await invoke('install', { repair, progress });
    if (!appRequest) await migrateHistory();
    appRequest = scopedRequest({ cwd });
    if (!store.projects.length) store.projects.push({ name: 'Home', home: true, cwd, chats: [] });
    const p = store.projects[store.active];
    ready = true;
    modal.close();
    await select(p, p.chats[p.current]);
    await invoke('content_ready', { success: true });
    scheduleUpdates();
    if (info && (!info.provider || !info.model) && !modal.open) settings(false);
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
