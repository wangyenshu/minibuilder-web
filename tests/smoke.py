#!/usr/bin/env python3
"""Smoke test of the website in ./site.

Usage: smoke.py

Serves the website from a subdirectory without additional HTTP headers, like GitHub Pages, and opens it in Google Chrome.
The test creates a project, compiles and runs it with F8, and waits for its trace output.
Requires the Python package playwright and an installed Google Chrome.
"""
import functools, http.server, pathlib, sys, tempfile, threading, time

from playwright.sync_api import sync_playwright

SITE = pathlib.Path(__file__).resolve().parent.parent / 'site'
MESSAGE = 'smoke test'
PROJECT = {
    '.actionScriptProperties': '''<actionScriptProperties mainApplicationPath="Main.as" version="6">
        <compiler sourceFolderPath="src" outputFolderPath="bin-debug" targetPlayerVersion="10.0.0">
            <compilerSourcePath/>
            <libraryPath defaultLinkType="0"><libraryPathEntry kind="4" path=""><excludedEntries/></libraryPathEntry></libraryPath>
        </compiler>
    </actionScriptProperties>''',
    'src/Main.as': '''package {
        import flash.display.Sprite;
        public class Main extends Sprite { public function Main() { trace("%s", 6 * 7); } }
    }''' % MESSAGE,
}
STATUS = "document.getElementById('status').textContent"


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.wasm': 'application/wasm', '.js': 'text/javascript'}

    def log_message(self, *args):
        pass


def check(page, url):
    page.goto(url)
    # The page is reloaded once or twice when the service worker is installed.
    page.wait_for_function('window.crossOriginIsolated && window.miniBuilder?.windows.size', timeout=60_000)
    page.evaluate('''files => {
        const root = '/home/user/minibuilder/SmokeTest';
        for (const [name, text] of Object.entries(files)) miniBuilder.writeFile(`${root}/${name}`, new TextEncoder().encode(text));
        miniBuilder.openProject(root);
    }''', PROJECT)
    page.wait_for_function(f"{STATUS} === 'Compiler ready'", timeout=120_000)

    # The IDE ignores shortcuts until it has loaded the project.
    for _ in range(60):
        page.keyboard.press('F8')
        page.wait_for_timeout(1000)
        if page.evaluate(STATUS) != 'Compiler ready':
            break
    page.wait_for_function(f'/^(Compiled|Compiling failed)$/.test({STATUS})', timeout=120_000)
    if page.evaluate(STATUS) != 'Compiled':
        raise AssertionError('The project could not be compiled.')
    page.wait_for_function(f"document.querySelector('.output')?.textContent === '{MESSAGE} 42'", timeout=30_000)


with tempfile.TemporaryDirectory() as root, sync_playwright() as playwright:
    pathlib.Path(root, 'minibuilder').symlink_to(SITE)
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=root))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = playwright.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader'])
    tab = browser.new_page()
    messages = []
    tab.on('console', lambda message: messages.append(f'{message.type}: {message.text}'))
    tab.on('pageerror', lambda error: messages.append(f'uncaught: {error}'))
    start = time.monotonic()
    try:
        check(tab, f'http://localhost:{server.server_port}/minibuilder/')
        print(f'Smoke test passed in {time.monotonic() - start:.0f} s')
    except Exception as error:
        print(f'Smoke test failed: {error}', f'Status: {tab.evaluate(STATUS)}', 'Browser console:', *messages[-40:], sep='\n', file=sys.stderr)
        sys.exit(1)
    finally:
        browser.close()
        server.shutdown()
