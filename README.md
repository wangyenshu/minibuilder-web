# MiniBuilder for the Web

A static website that runs [Flash MiniBuilder](https://github.com/dvictor/minibuilder), an ActionScript 3 IDE by Victor Dramba that was originally written for Adobe AIR.

- The IDE is compiled from the original source and runs in [Ruffle](https://ruffle.rs).
- Projects are compiled in the browser by the Apache Flex compiler, which runs on [OpenJDK 21 for WebAssembly](https://emscripten-forge.org/usage/java.html).
- Projects are stored in the browser. There is no server-side code.

Further documentation:

- [docs/architecture.md](docs/architecture.md): components and interfaces
- [docs/porting-notes.md](docs/porting-notes.md): changes to the original source, workarounds, updating components

## Building

Requirements: bash, curl, git, patch, tar, python3 and a JDK, version 9 or later. JDK 21 is recommended: with its `jlink` tool, the build script reduces the Java class library, which makes the website about 29 MB smaller.

    ./build.sh        # creates ./site
    ./serve.py        # serves ./site at http://localhost:8080/

The script downloads the following components (about 220 MB) to `downloads/`, verifies them and reuses them in subsequent builds:

| Component | Version | Verified by |
|---|---|---|
| [dvictor/minibuilder](https://github.com/dvictor/minibuilder) | commit `54f05bc` | commit ID |
| OpenJDK for WebAssembly, emscripten-forge package `openjdk21` | 21.0.10 | SHA-256 |
| Apache Flex SDK | 4.16.1 | SHA-256 |
| Ruffle, npm package `@ruffle-rs/ruffle` | 0.8.0 | SHA-256 |
| `playerglobal.swc` (Flash Player 11.1) and `airglobal.swc` from the Adobe Flex SDK | 4.6 | SHA-256 |

## Deployment

Copy the content of `site/` to a static web host. A subdirectory is supported.

**HTTPS.** The site must be served over HTTPS, except on localhost.

**Cross-origin isolation.** Java threads require a cross-origin isolated page. Configure these response headers if the host supports it:

    Cross-Origin-Opener-Policy: same-origin
    Cross-Origin-Embedder-Policy: require-corp

Otherwise, the included service worker `coi-serviceworker.js` adds them. In this case the page is reloaded automatically on the first visit.

**Updates.** After a new version has been deployed, browsers may use cached files of the previous version until these expire.

**Size.** The site has 87 MB in total, and the largest file has 22 MB. Without HTTP compression, a browser downloads about 19 MB for the start page and about 55 MB when the first project is opened.

### Automatic deployment to GitHub Pages

The repository contains two workflows:

| Workflow | Trigger | Task |
|---|---|---|
| `.github/workflows/build.yml` | Pull requests, called by `deploy.yml` | Checks the scripts, builds the website and runs the smoke test |
| `.github/workflows/deploy.yml` | Push to `main`, manual start | Calls `build.yml` and deploys the result |

The website is deployed only if the smoke test has passed. Setup:

1. Read the section [License](#license). Deploying the website to GitHub Pages publishes the two Adobe files it contains.
2. In the repository settings, open *Pages* and set *Source* to *GitHub Actions*.
3. If the default branch is not `main`, change the branch in `deploy.yml`.
4. Push to the branch, or start the workflow on the *Actions* page.

The website then displays a link to the commit from which it was built. For other builds, set the environment variable `SOURCE_URL` to add this link.

The downloads of the build script are cached between runs. The cache is renewed when `build.sh` changes.

GitHub Pages has a [soft bandwidth limit](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) of 100 GB per month. This corresponds to roughly 1,300 first visits in which a project is opened.

## Browser requirements

WebGL, WebAssembly threads, IndexedDB and, for hosts without the headers above, service workers.

The smoke test `tests/smoke.py` creates, compiles and runs a project in Google Chrome. It requires the Python package `playwright`.

Tested with Chrome 159 and Firefox 155 on Linux. Safari, macOS and Windows have not been tested.

## Usage

### Projects

MiniBuilder uses the project format of Flex Builder (`.actionScriptProperties`). New projects are created on the start page. *Files…* opens the file manager, which imports and exports folders and ZIP archives.

| Target | Result | *Compile and Run* |
|---|---|---|
| Flash Player | SWF | Plays the SWF in a new tab and displays the output of `trace()` |
| AIR | SWF | Same, with Ruffle's AIR mode |
| Tamarin | SWF, ABC, Windows executable | Displays the files for download |
| Server-side | SWF, ABC | Displays the files for download |

Flash Player and AIR projects can use Flex and AsWing.

A single file that is dropped on an open project is copied to its `assets` folder, and an `[Embed]` tag is inserted. Other dropped files and ZIP archives are imported. Existing files are overwritten only after confirmation.

Projects from other sources can be opened and run. A running SWF file has no access to the page, to other projects or to the compiler. It cannot leave the page, and opening a new browser tab requires confirmation.

### Storage

Projects are stored in the browser's IndexedDB for this site and are available in all browser tabs. **They are deleted when the site data is cleared.** Export projects that must be kept.

### Keyboard shortcuts

These are the defaults. They can be changed in *Preferences > Keyboard Shortcuts*. On macOS, use Command instead of Ctrl.

| Action | Shortcut |
|---|---|
| Compile | F7 |
| Compile and run | F8 |
| Save, save all | Ctrl+S, Ctrl+Shift+S |
| Find and replace | Ctrl+F |
| Find next, previous | F3, Shift+F3 |
| Open file by name | Ctrl+R |
| Go to line | Ctrl+L |
| Go to definition, back | F4, Shift+F4 |
| Refresh project | F5 |
| Close file | Ctrl+F4 |

The original shortcut Ctrl+W for closing a file is reserved by browsers and closes the browser tab.

## Limitations

- All projects are compiled against the API of Flash Player 11.1. Later APIs are not available.
- Running a project depends on Ruffle's support for the APIs it uses.
- Network requests of a running project are subject to the browser's cross-origin rules (CORS).
- The Apache Flex compiler reports a syntax error for `i++/3`. Use `(i++)/3`.
- *Search for a library* does not work because its server no longer exists.
- The *Outline* panel is a placeholder in the original program.

## Repository structure

| Path | Content |
|---|---|
| `build.sh` | Build script |
| `serve.py` | Local web server for testing |
| `patches/` | Changes to the source of MiniBuilder |
| `as3/` | ActionScript replacements for Adobe AIR and Flex classes |
| `java/` | Compile service |
| `web/` | Host page |
| `tests/` | Smoke test |
| `.github/workflows/` | Build and deployment with GitHub Actions |
| `tools/` | Scripts used by `build.sh` |
| `docs/` | Documentation |

## License

This project and MiniBuilder are licensed under the GNU General Public License, version 3 or later. See [LICENSE](LICENSE). If you publish the website, you must also provide its source code, for example by linking to this package.

The website contains the following third-party components:

| Component | License |
|---|---|
| OpenJDK | GPL 2 with Classpath Exception (`java/licenses`) |
| Apache Flex SDK | Apache License 2.0 (`sdk/LICENSE`, `sdk/NOTICE`) |
| Ruffle | MIT or Apache License 2.0 (`ruffle/LICENSE_*`) |
| coi-serviceworker | MIT |
| `playerglobal.swc`, `airglobal.swc` | Proprietary, Adobe |

The two Adobe files are part of the Adobe Flex SDK and are not covered by an open-source license. Check Adobe's license terms before publishing the website.
