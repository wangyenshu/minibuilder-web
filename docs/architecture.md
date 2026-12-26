# Architecture

## Overview

MiniBuilder consists of an Adobe AIR application (the IDE) and a local HTTP server that runs the Flex compiler. In the web version, the host page replaces both the AIR runtime and the server.

    index.html, web.js
    ├── Ruffle player: start page       minibuilder.swf
    ├── Ruffle player: project          minibuilder.swf, one player per open project
    ├── Ruffle player: running SWF      one player per SWF
    ├── virtual disk                    in memory, persisted in IndexedDB
    └── Web Worker: compiler.js
        └── OpenJDK 21                  WebServer → CompileManager → Flex compiler

| Component | Source | Task |
|---|---|---|
| IDE | MiniBuilder with `patches/minibuilder.patch` | User interface, editor, code completion |
| AIR replacement | `as3/webair/` | AIR classes, implemented with calls to the host page |
| Host page | `web/web.js` | Virtual disk, tabs, menus, HTTP interface, playback |
| Compiler worker | `web/compiler.js` | Starts the JVM and transfers files |
| Compile service | `java/ro/minibuilder/WebServer.java` | Reads requests and calls the original `CompileManager` |

## Virtual disk

The disk is a `Map` from absolute path to entry. Files have the form `{data: Uint8Array, time}` and directories `{time}`, where `time` is the modification time in milliseconds.

| Path | Content | Persistent |
|---|---|---|
| `/home/user` | User directory. Projects are created in `/home/user/minibuilder`. | yes |
| `/app` | Application directory with the project templates | no, loaded at startup |
| `/tmp` | Temporary files | no |

Persistent entries are stored in the IndexedDB database `minibuilder`, object store `disk`, with the path as key. Preferences, shortcuts and recent projects are `SharedObject` data, which Ruffle stores in `localStorage`.

Each browser tab has its own copy of the disk in memory. Changes are sent to the other tabs through the `BroadcastChannel` `minibuilder`. If two tabs save the same file, the last version is kept.

## Bridge between ActionScript and JavaScript

### ActionScript to JavaScript

`webair.Air.call(operation, ...args)` calls the global function `mbAir(playerId, operation, ...args)`. `playerId` is the `name` attribute of the player element.

| Operation | Arguments | Result |
|---|---|---|
| `project` | | Path of the project assigned to the player, `null` for the start page |
| `stat` | path | `'file'`, `'dir'` or `''` if the path does not exist |
| `list` | path | Names of the directory entries |
| `mkdir` | path | |
| `remove` | path | Removes a file or a directory with its content |
| `copy` | from, to | Copies a file or a directory with its content |
| `read` | path | Content as a string with one character per byte |
| `writeText` | path, text | Writes the text in UTF-8 |
| `writeBytes` | path, string | Writes binary data, one character per byte |
| `menu` | menu | Sets the menu bar: array of `{label, separator, items}` |
| `title` | text | No effect |
| `browse` \* | title, path | Opens the folder chooser, see `mbBrowsed` |
| `openWindow` \* | path | Opens a project |
| `startup` \* | | Shows the start page |
| `close` \* | | Closes the window of the player |
| `open` \* | URL | Runs a SWF file (`file://`) or opens a browser tab |

Operations marked with \* change the DOM focus or remove the player. They are executed after the call has returned, because Ruffle cannot process events for a player while it is executing ActionScript.

### JavaScript to ActionScript

These functions are registered with `ExternalInterface.addCallback()`.

| Function | Arguments | Description |
|---|---|---|
| `mbClosing` | | Returns `true` if the window may be closed. Otherwise, MiniBuilder displays the dialog for unsaved files. |
| `mbMenu` | path | Selects a menu item. The path contains the index at each level, for example `0.3`. |
| `mbPaste` | text | Text from the DOM `paste` event |
| `mbDrop` | paths | Files that have been dropped and stored on the disk |
| `mbBrowsed` | path | Result of the folder chooser |
| `mbFocus` | | The player has received the DOM focus |

## HTTP interface

Ruffle loads all URLs with `window.fetch`, which `web.js` replaces. Requests for the following hosts are answered locally:

| URL | Response |
|---|---|
| `http://localhost:8564/JetMBCompiler/` | Compile server, see below |
| `http://minibuilder.disk/PATH` | File from the virtual disk |
| `http://ID.minibuilder.disk/PATH` | Same, limited to the project of the running SWF with the player ID |
| `http://minibuilder.googlecode.com/` | `version.xml` of MiniBuilder |

A running SWF is treated as untrusted. Its player is configured with `allowScriptAccess: false` and with a URL rewriting rule that redirects all requests to the hosts above to `ID.minibuilder.disk`. It can therefore read only the files of its own project and cannot use the compile server.

The compile server has the interface of the original servlet:

| Request | Response |
|---|---|
| `GET ?path=1` | Status text. MiniBuilder considers the server available if the request succeeds. |
| `GET ?file=PATH` | File from the Flex SDK, used for code completion |
| `GET ?log=ID` | Compiler log |
| `POST <command name="compile">` | Compiles a project. The response has 101 bytes and is sent at the rate of the progress, one byte per percent. |
| `POST <command name="exec">` | Runs an AIR project (`adl`) or displays a folder (`explorer`, `nautilus`) |

## Compile service

The worker is started when the first project is opened. It loads the Java runtime and the Flex SDK, and runs `WebServer` with a heap limit of 768 MB. Compilations are executed sequentially.

A compilation consists of these steps:

1. `web.js` determines the files below `/home/user` that have changed since the last compilation and sends them to the worker together with the request.
2. The worker updates the file system of the JVM. It also sets the modification times, which the incremental compiler evaluates.
3. The worker writes the request to `/tmp/ID.xml` and sends the ID to the standard input of the JVM.
4. `WebServer` passes the request to `CompileManager` and writes the log to `/tmp/ID.log`.
5. The worker returns the log and the SWF file. `web.js` stores the SWF file on the virtual disk.

The message formats are documented in `web/compiler.js` and `WebServer.java`.

The log has one message per line. Its first line is `compile-ok` if the compilation was successful.

    CODE|LINE|COLUMN|LEVEL|PATH|MESSAGE

If the JVM terminates unexpectedly, the current compilation fails with an error message, and the next one starts a new JVM.

## Flex SDK

`tools/make-sdk.py` copies the required part of the Apache Flex SDK to `site/sdk`. MiniBuilder expects the library names of Flex 3 and 4.0:

| Path expected by MiniBuilder | File |
|---|---|
| `frameworks/libs/flex.swc` | `core.swc` |
| `frameworks/libs/utilities.swc` | `core.swc`. The original library no longer exists. |
| `frameworks/libs/mx.swc` | `mx/mx.swc` |
| `frameworks/libs/player/10/playerglobal.swc` | API of Flash Player 11.1 |

## Windows

Each AIR window is a tab with its own Ruffle player. Only the player of the active tab runs. The others are suspended.

The output of `trace()` is displayed below the running SWF. It is updated once per frame and limited to the last 1000 lines.

The open projects are stored in `sessionStorage` and reopened when the page is reloaded.
