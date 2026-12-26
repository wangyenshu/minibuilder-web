# Porting notes

This document describes all changes to the original program and the reasons for them. The observations about Ruffle refer to version 0.8.0.

## Changes to the source of MiniBuilder

### Imports

`tools/webify.py` replaces the imports of AIR classes in 14 files with the classes of the package `webair`. It also replaces `Event.CLOSING` and `stage.nativeWindow`, which do not exist outside of AIR.

### Patch

`patches/minibuilder.patch` is applied after the imports have been replaced. It adds 34 lines and removes 68 in 7 files. The paths are relative to `AirMiniBuilder/src`.

| File | Change |
|---|---|
| `ro/minibuilder/main/air/MainWindow.as` | A project is opened by the host page in a new player instead of a new native window. *Close Project* now checks for unsaved files. The original discarded them without a warning. |
| `ro/minibuilder/main/air/Preferences.as` | Default value for the path of the AIR SDK |
| `ro/minibuilder/main/editor/ImageEditor.as` | Rejects SWF files with the extension of an image. By default, AIR does not execute code that is loaded with `Loader.loadBytes()`. Ruffle does, which would give such a file access to the page. |
| `ro/minibuilder/swcparser/SWFParser.as` | Accepts SWC files with a SWF version above 10 |
| `ro/victordramba/scriptarea/ScriptArea.as` | Line height and character width are fractional numbers |
| `ro/victordramba/scriptarea/ScriptAreaEvents.as` | Focus after a mouse click, character input |
| `templates/as3-appclass.tpl` | `i++/3` replaced with `(i++)/3`, see below |

### AsWing

`tools/fix-aswing.py` changes the size of two mask shapes in the bytecode of the AsWing library. See *Insensitive component edges* below.

## Workarounds for Ruffle

Each workaround can be removed when the described behavior has changed in Ruffle.

### Rendering and layout

| Behavior in Ruffle | Effect | Workaround |
|---|---|---|
| `scale9Grid` is ignored when rendering | Borders and corners of the skin are stretched | `as3/mx/core/SpriteAsset.as` draws the nine regions of an image itself |
| `TextField.textHeight` and `textWidth` have fractional values, for example 14.6 pixels per line | The position of the caret deviates from the text | `ScriptArea.as` measures ten lines and columns and calculates with fractional numbers |
| Without WebGL, `BitmapData.draw()` is not supported | AsWing cannot be initialized | None. The page displays an error message. |

### Mouse

**Insensitive component edges.** AsWing clips each component with a 1×1 pixel rectangle that is scaled to the size of the component. Ruffle rounds the pointer position to 1/20 pixel in the coordinates of the unscaled rectangle. For a component with a width of 600 pixels, this makes a strip of about 15 pixels on the left edge insensitive to the mouse. `tools/fix-aswing.py` changes the rectangle to 100×100 pixels.

### Keyboard and focus

| Behavior in Ruffle | Effect | Workaround |
|---|---|---|
| `Event.COPY`, `CUT`, `PASTE` and `SELECT_ALL` are not dispatched to objects other than text fields | The clipboard does not work in the code editor | `webair/Keys.as` dispatches the events. For `PASTE`, the text is provided by the DOM event. |
| Ctrl+letter also generates text input | A shortcut that opens a dialog inserts its letter into the text field of the dialog | `webair/Keys.as` cancels text input while Ctrl is pressed |
| `stage.focus` is cleared when the player loses the DOM focus | Shortcuts do not work after a tab or the menu bar has been used | `webair/Keys.as` restores the focus |
| `stage.focus` is not cleared when a parent of the focused object is removed | Key events are lost after a dialog has been closed | `webair/Keys.as` restores the previous focus |
| AsWing moves the focus to the enclosing tabbed pane after a click in the editor | The editor does not receive key events | `ScriptAreaEvents.as` sets the focus again after 1 ms |
| The text input event is dispatched after `ScriptAreaComponent` has moved the focus from the hidden input field back to the editor | The editor does not receive characters | `ScriptAreaEvents.as` inserts the character of the key event directly |
| Text composition is supported only for Flash text fields, and intermediate states are inserted | Dead keys and input method editors do not work in the code editor | `acceptComposedText()` in `web.js` |
| The Command key is not reported as `ctrlKey` | Shortcuts do not work on macOS | `web.js` replaces the key events |

## Compiler

**Worker.** The JVM delegates file access to the thread that has created it. When it was started on the main thread while Ruffle was running, the compiler was not ready after one minute in the test environment. In a worker, it was ready after three to six seconds.

**Apache Flex 4.16.1.** The original version used Flex 3.5. The compiler of Apache Flex rejects the expression `i++/3` with a syntax error, also outside of the browser. The project template was changed accordingly.

**Java class library.** `tools/pack-jre.py` omits `lib/ct.sym` and reduces `lib/modules` with `jlink` to the modules that the compiler requires. If the compiler reports a missing class after an update, extend the constant `MODULES` in this script.

## Functions without an equivalent

| Function | Web version |
|---|---|
| File associations (`setAsDefaultApplication`) | No effect |
| Notification of the operating system (`notifyUser`) | No effect |
| Window title | The tab displays the name of the project |
| Links to the project page on Google Code | Open the repository on GitHub |

## Updating components

The versions, download addresses and checksums are defined at the beginning of `build.sh`.

- **Ruffle:** Check the workarounds listed above, in particular code completion, clipboard, dialogs and the project tree. The function `acceptComposedText()` depends on element IDs in Ruffle's shadow DOM (`container`, `virtual-keyboard`).
- **OpenJDK:** The worker uses the functions `_jvm_enable_ring_buffer_stdin` and `_jvm_stdin_write` of the emscripten-forge package. Compare `web/compiler.js` with `openjdk21-web.js` in the new package.
- **All:** Run `tests/smoke.py` after the build.
- **MiniBuilder:** `patch` stops with an error if the patch no longer applies. `fix-aswing.py` stops if the AsWing library has an unexpected structure.
