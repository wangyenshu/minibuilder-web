/*
 * Host page of MiniBuilder. Provides the services of Adobe AIR and of the compile server.
 *
 *   1. disk      virtual file system, persisted in IndexedDB
 *   2. zip       reading and writing ZIP archives
 *   3. windows   tabs with one Ruffle player each, menu bar, text input
 *   4. bridge    mbAir(), the interface for the ActionScript classes in as3/webair
 *   5. compiler  implementation of http://localhost:8564/JetMBCompiler/
 *   6. run       playback of compiled SWF files
 *   7. files     file manager and folder chooser
 *   8. startup
 *
 * See docs/architecture.md for the interfaces and docs/porting-notes.md for the Ruffle workarounds.
 *
 * License: GNU General Public License, version 3 or later.
 */
const HOME = '/home/user', PROJECTS = HOME + '/minibuilder';
const $ = id => document.getElementById(id);
const nameOf = path => path.slice(path.lastIndexOf('/') + 1);
const parentOf = path => path.slice(0, path.lastIndexOf('/')) || '/';
const isolated = () => window.crossOriginIsolated;

function make(tag, props = {}, ...children) {
	const el = Object.assign(document.createElement(tag), props);
	el.append(...children);
	return el;
}

function status(text, bad = false) {
	$('status').textContent = text;
	$('status').className = bad ? 'bad' : '';
}

/** Loads a file of the website. */
async function load(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url}: HTTP status ${response.status}`);
	return new Uint8Array(await response.arrayBuffer());
}

/* ---- 1. disk ---- */

const disk = new Map();   // path -> {data: Uint8Array, time} for files, {time} for directories. time is the modification time in ms
let database;

// Other browser tabs with this site use the same database. Changes are exchanged to keep their copies of the disk identical.
const otherTabs = new BroadcastChannel('minibuilder');
otherTabs.onmessage = ({data: {path, entry}}) => { if (entry) disk.set(path, entry); else disk.delete(path); };

/** Writes an entry to the database, or deletes it if entry is undefined. Entries outside of HOME are not persistent. */
function persist(path, entry) {
	if (path !== HOME && !path.startsWith(HOME + '/')) return;
	const report = error => status(`Could not save ${path}: ${error ? error.message : 'transaction aborted'}`, true);
	try {
		const transaction = database.transaction('disk', 'readwrite'), store = transaction.objectStore('disk');
		// Exceeding the storage quota aborts the transaction after the request has succeeded.
		transaction.onabort = () => report(transaction.error);
		if (entry) store.put(entry, path); else store.delete(path);
		otherTabs.postMessage({path, entry});
	} catch (e) {
		report(e);
	}
}

function openDisk() {
	return new Promise((resolve, reject) => {
		const open = indexedDB.open('minibuilder', 1);
		open.onupgradeneeded = () => open.result.createObjectStore('disk');
		open.onerror = () => reject(open.error);
		open.onsuccess = () => {
			database = open.result;
			const cursor = database.transaction('disk').objectStore('disk').openCursor();
			cursor.onerror = () => reject(cursor.error);
			cursor.onsuccess = () => {
				const at = cursor.result;
				if (!at) return resolve();
				disk.set(at.key, at.value);
				at.continue();
			};
		};
	});
}

/** Adds or replaces an entry and creates missing parent directories. */
function put(path, entry) {
	if (path !== '/' && !disk.has(parentOf(path))) makeDir(parentOf(path));
	entry.time = Date.now();
	disk.set(path, entry);
	persist(path, entry);
}
const writeFile = (path, data) => put(path, {data});
const makeDir = path => { if (!disk.has(path)) put(path, {}); };

const inside = dir => [...disk.keys()].filter(path => path.startsWith(dir === '/' ? '/' : dir + '/') && path !== '/');
const list = dir => inside(dir).filter(path => parentOf(path) === dir).map(nameOf).sort();
const isFile = path => !!(disk.get(path) && disk.get(path).data);

function remove(path) {
	for (const each of [path, ...inside(path)]) {
		disk.delete(each);
		persist(each);
	}
}

function copy(from, to) {
	if (isFile(from)) return writeFile(to, disk.get(from).data);
	makeDir(to);
	for (const name of list(from)) copy(from + '/' + name, to + '/' + name);
}

/* ---- 2. zip ---- */

const pump = async (data, stream) =>
	new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());

/** Returns [{name, data}] for the content of a ZIP archive. Directories have no data. Supports the methods stored and deflate. */
async function unzip(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = [];
	let end = bytes.length - 22;
	while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw new Error('this is not a .zip file');
	let at = view.getUint32(end + 16, true);
	for (let count = view.getUint16(end + 10, true); count > 0; count--) {
		const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true), method = view.getUint16(at + 10, true);
		const rawName = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/');
		const segments = rawName.split('/').filter(segment => segment && segment !== '.'), name = segments.join('/');
		const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
		const packed = bytes.subarray(start, start + view.getUint32(at + 20, true));
		if (name && !segments.includes('..') && segments[0] !== '__MACOSX') {   // metadata added by macOS
			if (rawName.endsWith('/')) files.push({name});
			else if (view.getUint16(at + 8, true) & 1) throw new Error(`${name} is encrypted`);
			else if (method === 0) files.push({name, data: packed.slice()});
			else if (method === 8) files.push({name, data: await pump(packed, new DecompressionStream('deflate-raw'))});
			else throw new Error(`${name} uses an unsupported compression method`);
		}
		at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
	}
	return files;
}

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
	for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1;
	return n;
});

/** Creates a ZIP archive from [{name, data, time}]. Names of directories end with a slash. Returns a Blob. */
async function zip(files) {
	const parts = [], directory = [];
	let offset = 0;
	const header = (signature, fields) => {
		const view = new DataView(new ArrayBuffer(4 + fields.reduce((sum, [size]) => sum + size, 0)));
		view.setUint32(0, signature, true);
		let at = 4;
		for (const [size, value] of fields) {
			if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
			at += size;
		}
		return new Uint8Array(view.buffer);
	};
	for (const {name, data, time} of files) {
		let crc = -1;
		for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ crc >>> 8;
		const packed = data.length ? await pump(data, new CompressionStream('deflate-raw')) : data;
		const bytes = new TextEncoder().encode(name), d = new Date(time);
		// Fields shared by both headers. Flag 0x800: UTF-8 file name. Methods: 8 (deflate), 0 (stored)
		const common = [[2, 20], [2, 0x800], [2, data.length ? 8 : 0], [2, d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1],
			[2, d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate()], [4, ~crc >>> 0], [4, packed.length], [4, data.length], [2, bytes.length], [2, 0]];
		const local = header(0x04034b50, common);
		parts.push(local, bytes, packed);
		directory.push(header(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), bytes);
		offset += local.length + bytes.length + packed.length;
	}
	const size = directory.reduce((sum, part) => sum + part.length, 0);
	return new Blob([...parts, ...directory, header(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]])]);
}

/* ---- 3. windows ---- */

/*
 * Hosts that are answered by this page, see window.fetch below. The IDE has access to all of them. A running SWF may come
 * from an untrusted source: its requests to these hosts are redirected to ID.minibuilder.disk, which provides only the
 * files of its project.
 */
const DISK_HOST = 'minibuilder.disk', SERVER_HOST = 'localhost:8564', PROJECT_HOST = 'minibuilder.googlecode.com';
const LOCAL_HOSTS = /^https?:\/\/[^/?#]*(minibuilder\.disk|localhost:8564|minibuilder\.googlecode\.com)(?=[/?#]|$)/i;

const windows = new Map();   // player id -> {id, kind: 'startup' | 'project' | 'run', path, tab, element, player, menu}
let active, lastId = 0;

/** Creates a tab with a Ruffle player and activates it. config: additional options for the player */
function openWindow(kind, path, title, config) {
	// The Ruffle browser extension registers its own version on the page. Only the bundled version is compatible with this site.
	const id = 'mb' + ++lastId, player = window.RufflePlayer.sources.local.createPlayer();
	player.className = 'player';   // the tag name varies if the extension is installed
	player.setAttribute('name', id);   // Ruffle returns this attribute as ExternalInterface.objectID
	const win = {id, kind, path, player, menu: [], element: make('section', {className: 'window ' + kind}, player)};
	win.label = make('button', {textContent: title, onclick: () => activate(win)});
	win.label.setAttribute('role', 'tab');
	win.tab = make('div', {className: 'tab'}, win.label);
	if (kind !== 'startup') {
		const close = make('button', {className: 'close', textContent: '✕', onclick: () => askToClose(win)});
		close.setAttribute('aria-label', 'Close ' + title);
		win.tab.append(close);
	}
	$('tabs').append(win.tab);
	$('windows').append(win.element);
	windows.set(id, win);
	acceptComposedText(win);
	// Ruffle's notice about disabled hardware acceleration covers the window and takes the first click.
	inPlayer(win, 'hardware-acceleration-modal').remove();
	win.loaded = player.ruffle().load({
		autoplay: 'on', unmuteOverlay: 'hidden', splashScreen: false, contextMenu: 'off',
		deviceFontRenderer: 'canvas',   // render text with the fonts of the browser
		...(kind === 'run' && {allowScriptAccess: false, openUrlMode: 'confirm', urlRewriteRules: [[LOCAL_HOSTS, `http://${id}.${DISK_HOST}`]]}),
		...config,
	});
	win.loaded.catch(e => status(`${title}: ${e.message || e}`, true));
	activate(win);
	return win;
}

const openIDE = (kind, path, title) => openWindow(kind, path, title, {url: 'minibuilder.swf', allowScriptAccess: true, letterbox: 'off'});

function openProject(path) {
	const open = [...windows.values()].find(win => win.kind === 'project' && win.path === path);
	if (open) return activate(open);
	openIDE('project', path, nameOf(path));
	rememberOpen();
	startCompiler().catch(() => {});   // load the compiler in advance
	if (navigator.storage && navigator.storage.persist) navigator.storage.persist();   // exempt the disk from automatic eviction
}

// Stores the open projects, which are reopened when the page is reloaded.
const rememberOpen = () => sessionStorage.setItem('open', JSON.stringify([...windows.values()].filter(w => w.kind === 'project').map(w => w.path)));

/** Shows a window. The players of all other windows are suspended. */
function activate(win) {
	active = win;
	for (const each of windows.values()) {
		each.tab.toggleAttribute('data-active', each === win);
		each.element.toggleAttribute('data-active', each === win);
		each.element.inert = each !== win;
		each.loaded.then(() => {
			if (each !== active) each.player.ruffle().suspend();
			else {
				each.player.ruffle().resume();
				if (!document.querySelector('dialog[open]')) { inPlayer(each, 'container').blur(); inPlayer(each, 'container').focus(); }
			}
		}, () => {});
		each.label.setAttribute('aria-selected', each === win);
	}
	win.tab.scrollIntoView({block: 'nearest', inline: 'nearest'});
	document.title = win.label.textContent + ' - Flash MiniBuilder';
	drawMenu(win);
}

/** Returns an element of Ruffle's shadow DOM. */
const inPlayer = (win, id) => win.player.shadowRoot.getElementById(id);

/*
 * Enables dead keys and input method editors in MiniBuilder's code editor.
 *
 * Browsers compose text only while an editable element has the focus. Ruffle contains a hidden input element for this
 * purpose, but focuses it only for Flash text fields, and it processes the intermediate states of a composition as
 * text. This function keeps the element focused and forwards the text when the composition has ended.
 */
function acceptComposedText(win) {
	const input = inPlayer(win, 'virtual-keyboard'), root = win.player.shadowRoot;
	if (win.kind !== 'run') root.addEventListener('focusin', e => {
		if (e.target === inPlayer(win, 'container')) input.focus({preventScroll: true});
		else if (e.target === input) setTimeout(callPlayer, 0, win, 'mbFocus');
	});
	const forward = () => input.dispatchEvent(new Event('input'));
	let composing = false;
	root.addEventListener('compositionstart', () => { composing = true; });
	root.addEventListener('input', e => { if (e.isComposing) e.stopPropagation(); }, true);
	root.addEventListener('compositionend', () => { composing = false; setTimeout(forward); });
	// A click ends the composition, but only after Flash has moved the focus to the clicked object.
	win.element.addEventListener('pointerdown', () => { if (composing) forward(); }, true);
}

/*
 * Releases modifier keys that are no longer held down.
 *
 * If the browser window loses the focus while a key is held down, for example Ctrl in Ctrl+Shift+J or Ctrl+T, the page
 * receives no "keyup" event. Ruffle then considers the key pressed until it is pressed again, and typed text is
 * treated as keyboard shortcuts.
 */
const heldModifiers = new Map();   // KeyboardEvent.code -> "keyup" event data
const MODIFIERS = ['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'];
function releaseModifiers(e) {
	if (!e.isTrusted) return;
	for (const [code, data] of heldModifiers) {
		if (e.getModifierState(data.key) || e.code === code) continue;
		heldModifiers.delete(code);
		if (active) active.player.dispatchEvent(new KeyboardEvent('keyup', data));
	}
	if (e.type === 'keydown' && MODIFIERS.includes(e.key)) heldModifiers.set(e.code, {key: e.key, code: e.code, location: e.location, bubbles: true});
}
addEventListener('pointerdown', releaseModifiers, true);
addEventListener('keydown', releaseModifiers, true);
addEventListener('keydown', e => { if (e.isComposing || e.key === 'Dead' || e.keyCode === 229) e.stopImmediatePropagation(); }, true);

/** Calls a function that ActionScript has registered with ExternalInterface.addCallback(). */
const callPlayer = (win, name, ...args) => win.player.ruffle().callExternalInterface(name, ...args);

// mbClosing returns false if MiniBuilder displays its dialog for unsaved files. It then closes the window itself.
function askToClose(win) {
	if (win.kind !== 'project' || callPlayer(win, 'mbClosing') !== false) closeWindow(win);
	else activate(win);
}

function closeWindow(win) {
	win.player.remove();
	win.element.remove();
	win.tab.remove();
	windows.delete(win.id);
	rememberOpen();
	if (active === win) activate([...windows.values()].pop());
}

function drawMenu(win) {
	const shut = () => { for (const button of $('menubar').querySelectorAll('[aria-expanded]')) { button.setAttribute('aria-expanded', false); button.nextSibling.hidden = true; } };
	const entries = (items, path) => items.flatMap((item, i) => {
		if (item.separator) return make('hr');
		if (item.items) return [make('b', {textContent: item.label}), ...entries(item.items, path + i + '.')];
		const button = make('button', {textContent: item.label, onclick: () => { shut(); activate(win); callPlayer(win, 'mbMenu', path + i); }});
		button.setAttribute('role', 'menuitem');
		return button;
	});
	$('menubar').replaceChildren(...win.menu.map((menu, i) => {
		const popup = make('div', {className: 'popup', hidden: true}, ...entries(menu.items || [], i + '.'));
		popup.setAttribute('role', 'menu');
		const button = make('button', {textContent: menu.label});
		button.setAttribute('role', 'menuitem');
		button.setAttribute('aria-expanded', false);
		const show = () => { shut(); button.setAttribute('aria-expanded', true); popup.hidden = false; };
		button.onclick = () => popup.hidden ? show() : shut();
		button.onmouseenter = () => { if ($('menubar').querySelector('[aria-expanded=true]')) show(); };
		return make('div', {}, button, popup);
	}));
	drawMenu.shut = shut;
}
addEventListener('pointerdown', e => { if (!e.target.closest('#menubar') && drawMenu.shut) drawMenu.shut(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && drawMenu.shut) drawMenu.shut(); });

/* ---- 4. bridge ---- */

// Operations of mbAir(). The first argument is the window of the calling player.

const air = {
	project: win => win.kind === 'project' ? win.path : null,

	stat: (win, path) => isFile(path) ? 'file' : disk.has(path) ? 'dir' : '',
	list: (win, path) => list(path),
	mkdir: (win, path) => makeDir(path),
	remove: (win, path) => remove(path),
	copy: (win, from, to) => copy(from, to),
	read: (win, path) => new TextDecoder('utf-16le').decode(Uint16Array.from(disk.get(path).data)),   // one character per byte
	writeText: (win, path, text) => writeFile(path, new TextEncoder().encode(text)),
	writeBytes: (win, path, text) => writeFile(path, Uint8Array.from(text, c => c.charCodeAt(0))),
	menu: (win, menu) => { win.menu = menu; if (win === active) drawMenu(win); },
	title: () => {},   // not used: the tabs show the project and the file
};

// Operations that move the DOM focus or remove the player. They are deferred until the call has returned, because Ruffle
// does not process events for a player that is currently executing ActionScript.
const airLater = {
	browse: (win, title, path) => showFiles(path, {title, choose: chosen => callPlayer(win, 'mbBrowsed', chosen)}),
	openWindow: (win, path) => openProject(path),
	startup: () => activate(windows.values().next().value),
	close: closeWindow,

	open(win, url) {
		if (url.startsWith('file://')) return run(url.slice(7).replace(/\/+/g, '/'));
		if (/minibuilder\.googlecode\.com|code\.google\.com\/p\/minibuilder/.test(url)) url = 'https://github.com/dvictor/minibuilder';
		window.open(url, '_blank', 'noopener');
	},
};

window.mbAir = (id, operation, ...args) => {
	if (airLater[operation]) return void setTimeout(airLater[operation], 0, windows.get(id), ...args);
	const result = air[operation](windows.get(id), ...args);
	return result === undefined ? null : result;
};

// macOS: Flash Player reports the Command key as ctrlKey, Ruffle does not. Key events with Command are replaced by events
// with Ctrl.
if (/Mac/.test(navigator.platform)) for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
	if (!e.isTrusted || !active || !active.player.matches(':focus-within') || e.altKey || !(e.metaKey || e.key === 'Meta')) return;
	const send = (type, change) => e.target.dispatchEvent(new KeyboardEvent(type, {key: e.key, code: e.code, keyCode: e.keyCode, shiftKey: e.shiftKey, ctrlKey: true, bubbles: true, composed: true, cancelable: true, ...change}));
	e.stopImmediatePropagation();
	if (e.key === 'Meta') return send(type, {key: 'Control', code: 'ControlLeft', keyCode: 17, ctrlKey: type === 'keydown'});
	if (type === 'keyup') return;
	send('keydown');
	send('keyup');   // macOS sends no keyup events for other keys while Command is pressed
	if (e.key !== 'v') e.preventDefault();   // the default action of Cmd+V triggers the "paste" event
}, true);

addEventListener('paste', e => {
	if (active && active.kind === 'project' && active.player.matches(':focus-within'))
		callPlayer(active, 'mbPaste', e.clipboardData.getData('text/plain'));
}, true);

addEventListener('beforeunload', e => {
	for (const win of windows.values()) if (win.kind === 'project' && callPlayer(win, 'mbClosing') === false) { activate(win); e.preventDefault(); }
});

/* ---- 5. compiler ---- */

let compiler, queue = Promise.resolve();
const jobs = new Map(), logs = new Map();
const sent = new Map();   // path -> modification time of the copy in the file system of the JVM

/** Starts the compiler if necessary. Returns a promise for the worker, see compiler.js. */
function startCompiler() {
	return compiler = compiler || new Promise((resolve, reject) => {
		if (!isolated()) return reject(new Error('HTTPS (or localhost) and service workers are required'));
		status('Starting the compiler…');
		const worker = new Worker('compiler.js');
		const failed = message => {
			worker.terminate();
			compiler = null;
			sent.clear();
			reject(new Error(message));
			for (const job of jobs.values()) job.failed(new Error(message));
		};
		worker.onerror = e => failed(e.message || 'could not load the compiler');
		worker.onmessage = ({data}) => {
			const job = jobs.get(data.id);
			if (data.event === 'loading') status(`Loading the compiler… ${data.percent}%`);
			else if (data.event === 'ready') { status('Compiler ready'); resolve(worker); }
			else if (data.event === 'failed') failed(data.message);
			else if (job) job[data.event](data);
		};
	}).catch(e => {
		compiler = null;
		status('Compiler not available: ' + e.message, true);
		throw e;
	});
}

/** Returns the changes on the disk since the last call, in the format expected by compiler.js. */
function changes() {
	const result = [];
	for (const path of [...sent.keys()].sort().reverse()) {   // reverse order removes the content of a directory first
		if (disk.has(path)) continue;
		sent.delete(path);
		result.push({path, removed: true});
	}
	for (const path of [...disk.keys()].sort()) {
		const {data, time} = disk.get(path);
		if (!path.startsWith(HOME) || sent.get(path) === time) continue;
		sent.set(path, time);
		result.push({path, data, time});
	}
	return result;
}

/** Executes a <command name="compile"> document and stores the SWF and the log. */
async function compile(text, progress) {
	const command = new DOMParser().parseFromString(text, 'text/xml').documentElement, id = command.getAttribute('id');
	const output = command.getAttribute('out') + '/' + nameOf(command.getAttribute('mainApplication')).replace(/\.\w+$/, '.swf');
	const worker = await startCompiler();
	status('Compiling…');
	const {log, output: swf} = await new Promise((done, failed) => {
		jobs.set(id, {done, failed, progress: ({percent}) => progress(percent)});
		worker.postMessage({id, output, command: text, changes: changes()});
	}).finally(() => jobs.delete(id));
	if (swf) {
		writeFile(output, swf);
		sent.set(output, disk.get(output).time);
	}
	logs.set(id, log);
	status(swf ? 'Compiled' : 'Compiling failed');
}

/** Handles the requests of SDKCompiler.as. Corresponds to ro.minibuilder.Servlet in JetMBCompiler. */
async function compileServer(request, query) {
	if (request.method === 'GET') {
		if (query.has('file')) return realFetch('sdk/' + query.get('file'));
		if (query.has('log')) {
			const id = query.get('log'), log = logs.get(id);
			logs.delete(id);
			return new Response(log);
		}
		return new Response(isolated() ? 'Apache Flex SDK on OpenJDK 21, in this page' : null, {status: isolated() ? 200 : 503});
	}
	const text = await request.text(), command = new DOMParser().parseFromString(text, 'text/xml').documentElement;
	if (command.getAttribute('name') === 'exec') {
		const file = command.querySelector('arg').textContent.replace(/\/+/g, '/');
		// "adl NAME-app.xml" runs an AIR project. "explorer" and "nautilus" open a folder.
		if (/-app\.xml$/.test(file)) run(file.replace(/-app\.xml$/, '.swf'), 'air');
		else showFiles(isFile(file) ? parentOf(file) : file);
		return new Response('');
	}
	// The client derives the progress from the number of bytes received, so one byte is sent per percent.
	let written = 0;
	return new Response(new ReadableStream({
		start(controller) {
			const upTo = count => { for (; written < count; written++) controller.enqueue(Uint8Array.of(42)); };
			queue = queue.then(() => compile(text, upTo)).catch(e => {
				logs.set(command.getAttribute('id'), `-1|-1|-1|error||${e.message || e}`);
				status('Compiling failed', true);
			}).then(() => { upTo(101); controller.close(); });
		},
	}), {headers: {'Content-Type': 'text/plain', 'Content-Length': '101'}});
}

const realFetch = window.fetch.bind(window);
// Ruffle loads all URLs with fetch(). Requests for the hosts below are answered locally.
window.fetch = async (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input, document.baseURI);
	let response;
	if (url.host === SERVER_HOST) response = await compileServer(input instanceof Request ? input : new Request(input, init), url.searchParams);
	else if (url.host === DISK_HOST || url.host.endsWith('.' + DISK_HOST)) {
		const path = decodeURIComponent(url.pathname), win = windows.get(url.host.split('.')[0]);
		const allowed = url.host === DISK_HOST || win && path.startsWith(parentOf(parentOf(win.path)) + '/');   // the SWF is in PROJECT/bin-debug
		response = allowed && isFile(path) ? new Response(disk.get(path).data) : new Response(null, {status: 404});
	}
	else if (url.host === PROJECT_HOST) response = await realFetch('version.xml');
	else return realFetch(input, init);
	if (!response.url) Object.defineProperty(response, 'url', {value: url.href});
	return response;
};

/* ---- 6. run ---- */

const MAX_OUTPUT_LINES = 1000;

/** Plays a SWF file from the disk in a new tab. runtime: 'flashPlayer' or 'air' */
function run(path, runtime = 'flashPlayer') {
	if (!isFile(path)) return status(`${nameOf(path)} not found. Compile the project first.`, true);
	if (isFile(path.replace(/\.swf$/, '.abc'))) {   // Tamarin and server projects have an additional .abc file
		showFiles(parentOf(path), {title: 'Compiled files (cannot be run in the browser)'});
		return;
	}
	for (const win of [...windows.values()]) if (win.kind === 'run' && win.path === path) closeWindow(win);
	const win = openWindow('run', path, '▶ ' + nameOf(path), {
		data: disk.get(path).data.slice(), swfFileName: nameOf(path), playerRuntime: runtime,
		base: `http://${DISK_HOST}${encodeURI(parentOf(path))}/`,   // resolves relative URLs of the SWF to files on the disk
		letterbox: 'on',
	});
	const output = make('pre', {className: 'output', tabIndex: 0});
	win.element.append(output);
	let lines = [], scheduled = false;
	const print = () => {
		scheduled = false;
		lines = lines.slice(-MAX_OUTPUT_LINES);
		output.textContent = lines.join('\n');
		output.scrollTop = output.scrollHeight;
	};
	win.loaded.then(() => {   // before the first frame is executed
		win.player.ruffle().traceObserver = line => {
			lines.push(line);
			if (!scheduled) requestAnimationFrame(print);
			scheduled = true;
		};
	}, () => {});
}

/* ---- 7. files ---- */

let filesDir = PROJECTS, filesChoose;

/** Opens the file dialog. With choose, it is a folder chooser that passes the selected path to this function. */
function showFiles(dir, {title = 'Files', choose} = {}) {
	while (dir !== HOME && (!disk.has(dir) || isFile(dir))) dir = dir.startsWith(HOME) ? parentOf(dir) : HOME;
	filesDir = dir;
	filesChoose = choose;
	$('filesTitle').textContent = title;
	$('filesChoose').hidden = !choose;
	drawFiles();
	if (!$('files').open) $('files').showModal();
}

function drawFiles() {
	$('filesPath').textContent = filesDir;
	const rows = list(filesDir).map(name => {
		const path = filesDir + '/' + name, file = disk.get(path);
		const row = make('li', {}, make('button', {className: 'name', textContent: (file.data ? '📄 ' : '📁 ') + name,
			onclick: () => { if (file.data) return download(name, new Blob([file.data])); filesDir = path; drawFiles(); }}));
		if (file.data) row.append(make('small', {textContent: file.data.length < 1024 ? file.data.length + ' B' : Math.round(file.data.length / 1024) + ' KB'}));
		row.append(make('button', {textContent: 'Delete', onclick: () => { if (confirm(`Delete ${path}? This can't be undone.`)) { remove(path); drawFiles(); } }}));
		return row;
	});
	if (filesDir !== HOME) rows.unshift(make('li', {}, make('button', {className: 'name', textContent: '📁 ..', onclick: () => { filesDir = parentOf(filesDir); drawFiles(); }})));
	if (!list(filesDir).length) rows.push(make('li', {className: 'empty', textContent: 'This folder is empty.'}));
	$('filesList').replaceChildren(...rows);
	$('filesZip').disabled = !list(filesDir).length;
}

function download(name, blob) {
	const link = make('a', {href: URL.createObjectURL(blob), download: name});
	link.click();
	setTimeout(URL.revokeObjectURL, 60000, link.href);
}

/** Replaces the ZIP archives in [{name, data}] by their content. Archives in folders and in other archives are not extracted. */
async function extractArchives(files) {
	const result = [];
	for (const file of files) {
		if (file.name.includes('/') || !/\.zip$/i.test(file.name)) {
			result.push(file);
			continue;
		}
		const content = await unzip(file.data), top = new Set(content.map(({name}) => name.split('/')[0]));
		// An archive without a common top-level folder is extracted to a folder with the name of the archive.
		const prefix = top.size === 1 && content.every(({name, data}) => !data || name.includes('/')) ? '' : file.name.replace(/\.zip$/i, '') + '/';
		result.push(...content.map(({name, data}) => ({name: prefix + name, data})));
	}
	return result;
}

const readAll = files => Promise.all(files.map(async file =>
	({name: file.webkitRelativePath || file.name, data: new Uint8Array(await file.arrayBuffer())})));

/** Imports [{name, data}] into a directory. Returns the paths of the projects found. */
async function importInto(dir, files) {
	try {
		const entries = await extractArchives(files), existing = entries.filter(({name, data}) => data && disk.has(dir + '/' + name));
		if (existing.length && !confirm(existing.length === 1 ? `Overwrite ${dir}/${existing[0].name}?` : `Overwrite ${existing.length} existing files in ${dir}?`)) return [];
		for (const {name, data} of entries) if (data) writeFile(dir + '/' + name, data); else makeDir(dir + '/' + name);
		const projects = entries.filter(({name}) => nameOf(name) === '.actionScriptProperties').map(({name}) => parentOf(dir + '/' + name));
		status(`Imported ${files.length === 1 ? nameOf(files[0].name) : files.length + ' files'}`);
		return projects;
	} catch (e) {
		status('Could not import: ' + e.message, true);
		return [];
	}
}

for (const [button, input] of [['filesImport', 'pickFiles'], ['filesImportFolder', 'pickFolder']]) {
	$(button).onclick = () => $(input).click();
	$(input).onchange = async () => {
		const projects = await importInto(filesDir, await readAll([...$(input).files]));
		$(input).value = '';
		drawFiles();
		if (projects.length === 1 && !filesChoose) { $('files').close(); openProject(projects[0]); }
	};
}
$('filesButton').onclick = () => showFiles(active && active.kind === 'project' ? active.path : PROJECTS);
$('filesCancel').onclick = () => $('files').close();
$('filesChoose').onclick = () => { $('files').close(); filesChoose(filesDir); };
$('filesNew').onclick = () => {
	const name = (prompt('Name of the new folder') || '').trim();
	if (!name) return;
	if (/[/\\]|^\.\.?$/.test(name) || disk.has(filesDir + '/' + name)) return status(`Can't create a folder named "${name}"`, true);
	makeDir(filesDir + '/' + name);
	drawFiles();
};
$('filesZip').onclick = async () => download(nameOf(filesDir) + '.zip',
	await zip(inside(filesDir).map(path => {
		const {data, time} = disk.get(path);
		return {name: nameOf(filesDir) + path.slice(filesDir.length) + (data ? '' : '/'), data: data || new Uint8Array(0), time};
	})));

/** Reads the files and folders of a drop event. Returns [{name, data}]. */
async function dropped(items) {
	const read = async (entry, prefix) => entry.isFile
		? [{name: prefix + entry.name, data: new Uint8Array(await (await new Promise((ok, no) => entry.file(ok, no))).arrayBuffer())}]
		: (await Promise.all((await new Promise((ok, no) => { const all = [], reader = entry.createReader(), next = () => reader.readEntries(part => part.length ? (all.push(...part), next()) : ok(all), no); next(); }))
			.map(child => read(child, prefix + entry.name + '/')))).flat();
	return (await Promise.all(items.filter(item => item.kind === 'file').map(item => {
		const entry = item.webkitGetAsEntry();
		return entry ? read(entry, '') : readAll([item.getAsFile()]);
	}))).flat();
}
addEventListener('dragover', e => e.preventDefault());
// A single file dropped on a project is passed to MiniBuilder, which inserts an [Embed] tag. Everything else is imported.
addEventListener('drop', async e => {
	e.preventDefault();
	const files = await dropped([...e.dataTransfer.items]);
	if (!files.length || !active) return;
	if (active.kind === 'project' && files.length === 1 && !/\.zip$/i.test(files[0].name)) {
		const path = active.path + '/assets/' + files[0].name;
		if (disk.has(path) && !confirm(`Overwrite ${path}?`)) return;
		writeFile(path, files[0].data);
		callPlayer(active, 'mbDrop', [path]);
	} else {
		const projects = await importInto(PROJECTS, files);
		if (projects.length === 1) openProject(projects[0]);
		else showFiles(PROJECTS);
	}
});

/* ---- 8. startup ---- */

window.miniBuilder = {disk, windows, startCompiler, openProject, showFiles, writeFile};   // for debugging and tests

(async () => {
	// coi-serviceworker.js reloads the page once after its installation. If the worker is not active at that time, a
	// second reload is required.
	if (!isolated() && window.isSecureContext && navigator.serviceWorker) {
		await Promise.race([navigator.serviceWorker.ready, new Promise(resolve => setTimeout(resolve, 4000))]);
		await new Promise(resolve => setTimeout(resolve, 500));
		if (!sessionStorage.getItem('isolationRetry')) {
			sessionStorage.setItem('isolationRetry', '1');
			return location.reload();
		}
	}
	sessionStorage.removeItem('isolationRetry');
	if (!document.createElement('canvas').getContext('webgl2') && !navigator.gpu) throw new Error('WebGL is not available in this browser');
	await openDisk();
	for (const dir of ['/', '/tmp', PROJECTS]) makeDir(dir);
	const templates = JSON.parse(new TextDecoder().decode(await load('app/files.json')));
	await Promise.all(templates.map(async name => writeFile('/app/' + name, await load('app/' + name))));
	$('loading').remove();
	const open = JSON.parse(sessionStorage.getItem('open') || '[]').filter(path => disk.has(path));
	openIDE('startup', null, 'Start');
	open.forEach(openProject);
	if (!isolated()) status('Compiler not available: HTTPS (or localhost) and service workers are required', true);
})().catch(e => { $('windows').textContent = 'MiniBuilder could not start: ' + (e.message || e); });
