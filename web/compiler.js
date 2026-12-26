/*
 * Web Worker that runs the Flex compiler (ro.minibuilder.WebServer) on OpenJDK 21.
 *
 * The JVM delegates file access to the thread that has created the Emscripten module. On the main thread of the page,
 * each access would have to wait for Ruffle, which makes the compiler unusable. A worker avoids this.
 *
 * Input:   {id, command, output, changes}
 *            command   <command name="compile"> document
 *            output    path of the SWF file
 *            changes   files to update before compiling:
 *                      {path, time, data} (file), {path, time} (directory), {path, removed: true}
 * Output:  {event: 'loading', percent}      loading the Java runtime
 *          {event: 'ready'}                 the compiler accepts requests
 *          {event: 'progress', id, percent}
 *          {event: 'done', id, log, output} output is the SWF file, or undefined if the compilation has failed
 *          {event: 'failed', message}       the JVM has terminated or could not be started
 *
 * License: GNU General Public License, version 3 or later.
 */
'use strict';

const base = new URL('java/', self.location).href;
const fail = e => postMessage({event: 'failed', message: String(e && e.message || e)});
const outputs = {};   // request ID -> path of the SWF file
let vm;

importScripts(base + 'openjdk21.js');

/** Processes the status messages of WebServer. Other output is written to the browser console. */
function onOutput(line) {
	const [, event, id, percent] = /^@MB (\w+) ?(\S*) ?(\d*)/.exec(line) || [];
	if (!event) return console.debug('[compiler]', line);
	const message = {event, id};
	if (event === 'progress') message.percent = +percent;
	if (event === 'done') {
		message.log = vm.FS.readFile(`/tmp/${id}.log`, {encoding: 'utf8'});
		if (message.log.startsWith('compile-ok')) message.output = vm.FS.readFile(outputs[id]).slice();
		for (const file of [`/tmp/${id}.xml`, `/tmp/${id}.log`]) vm.FS.unlink(file);
		delete outputs[id];
	}
	postMessage(message);
}

async function load(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url}: HTTP status ${response.status}`);
	return new Uint8Array(await response.arrayBuffer());
}

async function start() {
	const names = JSON.parse(new TextDecoder().decode(await load('sdk/files.json')));
	const files = await Promise.all(names.map(async name => [name, await load('sdk/' + name)]));
	const module = {
		thisProgram: '/java/bin/java',
		mainScriptUrlOrBlob: base + 'openjdk21.js',
		locateFile: name => base + name,
		javaEnv: {},
		print: onOutput,
		printErr: line => console.warn('[compiler]', line),
		onJreProgress: (done, total) => postMessage({event: 'loading', percent: Math.round(100 * done / total)}),
		onExit: code => fail('Java stopped with code ' + code),
		onRuntimeInitialized: () => module._jvm_enable_ring_buffer_stdin(),
		preRun: [({FS}) => {
			for (const [name, data] of files) {
				FS.mkdirTree('/sdk/' + name.slice(0, name.lastIndexOf('/') + 1));
				FS.writeFile('/sdk/' + name, data);
			}
		}],
	};
	vm = await self.createOpenJDK21Module(module);
	vm.callMain(['-Xmx768m', '-Dapplication.home=/sdk', '-Djava.awt.headless=true',
		'-cp', '/sdk/web.jar:/sdk/lib/flex-compiler-oem.jar:/sdk/lib/mxmlc.jar', 'ro.minibuilder.WebServer']);
}

self.onmessage = ({data: {id, command, output, changes}}) => {
	const {FS} = vm;
	for (const {path, time, data, removed} of changes) {
		if (removed) {
			const {exists, object} = FS.analyzePath(path);
			if (exists) FS.isDir(object.mode) ? FS.rmdir(path) : FS.unlink(path);
		} else if (data) {
			FS.writeFile(path, data);
			FS.utime(path, time, time);
		} else FS.mkdirTree(path);
	}
	outputs[id] = output;
	FS.writeFile(`/tmp/${id}.xml`, command);
	const line = new TextEncoder().encode(id + '\n'), at = vm._malloc(line.length);
	vm.HEAPU8.set(line, at);
	vm._jvm_stdin_write(at, line.length);
	vm._free(at);
};

start().catch(fail);
