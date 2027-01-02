# StaticWebsite

A personal Jekyll site I use as a sandbox for testing web ideas. The main focus right now is **Secure Vault Breaker 3D** — a browser-based raycaster game built entirely on this site's pages.

## The Raycaster Experiment

The raycaster page is being built **strictly using AI assistance** (GitHub Copilot) to see just how far you can push a coding tool on a project like this — no manual engine code, no copied tutorials. Every function, texture, mechanic, and feature comes from prompting an AI and iterating on the result. It's as much an experiment in AI-assisted development as it is a game.

## Secure Vault Breaker 3D — How to Play

You're a hacker dropped into a procedurally generated 3D facility. Find and crack every terminal before your nerve holds out.

The game opens on a start screen that explains the controls and each terminal mini-game. Every run is timed, and the clock starts only when you press **START**.

### Controls

| Key | Action |
| --- | --- |
| `↑` / `↓` | Walk forward / backward |
| `←` / `→` | Turn left / right |
| `E` | Interact with a terminal |
| `Space` | Place a wall at the block you're facing |
| `Shift` | Remove the wall you're facing |
| `Escape` | Pause / resume |
| `Q` | Quit out of an open terminal |

### Playing on a Phone

The game detects touch devices and shows on-screen controls instead of needing a keyboard. The view fills the phone in portrait (with a narrower field of view) or landscape.

| Control | Action |
| --- | --- |
| Left stick (touch and drag anywhere in the lower left) | Up / down walk forward / backward, left / right turn |
| `HACK` button (lower right) | Hack the terminal you're facing; it lights up when you're in range |
| `▮▮` button (top right) | Pause / resume |
| `✕ QUIT` (top of an open terminal) | Leave the terminal |
| Number pad (beside the log in the Codebreaker) | Tap digits into the guess; `CLR` empties it and `⌫` removes the last digit. The log stays visible, and the on-screen keyboard stays down |

Placing and removing walls is keyboard-only. Touch mode follows the player: touching the screen switches to the on-screen controls and pressing a game key or clicking with a mouse switches back, so touch laptops and tablets with keyboards work both ways.

Some touchscreens report a finger as a mouse, which can't be detected, so development builds have a manual override. The **production site only auto-detects**; the override is for development and is hidden there:

| In development builds (every build except production) | |
| --- | --- |
| **CONTROLS** picker on the start screen | **TOUCH** or **KEYBOARD** overrides detection and is remembered between visits; **AUTO** goes back to detecting |
| `?controls=touch` / `?controls=keyboard` in the page address | Forces a mode for one visit |

"Production" means a build made with `JEKYLL_ENV=production`. The deploy workflow (`.github/workflows/jekyll.yml`) sets that only for `main`; a manual run from any other branch builds as development. A plain `bundle exec jekyll serve` is development too, so to preview exactly what production shows, run it with `JEKYLL_ENV=production`.

### Hacking Terminals

When you open a terminal you have **10 attempts** to guess its 4-digit code (digits 0–9).

After each guess you get per-digit feedback:

| Symbol | Meaning |
| --- | --- |
| 🟢 | Right digit, right position |
| 🟡 | Right digit, wrong position |
| 🔴 | Wrong digit |

Hack every terminal on the map to win. Your total time is recorded — try to beat it on the next run.

### Tips

- Type `help` into the terminal guess box for a quick in-game reminder.
- Open the browser DevTools console and type `help()` for the same info.
- Use `Space` and `Shift` to reshape the maze to your advantage.

## The 3D View

The world is drawn by a classic grid ray caster, written pixel by pixel into the canvas: `assets/js/game-raycast-view.js` casts the walls, floor and ceiling, and `assets/js/game-textures.js` paints the pixel art for them in code. Both files are documented at the top.

Two settings in `raycaster.md` keep close-up views readable: the player is a circle of radius `PLAYER_RADIUS`, so nobody can press flat against a wall, and the camera sits `CAMERA_SETBACK` behind them, as in Wolfenstein 3D. Keep the setback below the radius so the camera never ends up inside a wall.

## Shared Map System

Every game that runs on a tile map — the raycaster world and its minimap, the Data Extraction board, and the Siege of the Spire battlefield — builds and draws its map through one shared module, `assets/js/game-map.js`, so all maps look the same. The palette is a single table at the top of that file; change a colour there and every map follows.

A map owns terrain only (floor, wall, exit, base, ...). Each game keeps its own actors and describes what stands on every cell when the map is drawn:

```js
const map = new GameMap(5, 5);
map.set(4, 4, GameMap.TILE.EXIT);
map.renderGrid(document.getElementById('board'), function(x, y, tile) {
    if (x === hero.x && y === hero.y) return { kind: 'player', label: 'P' };
});
```

| API | Purpose |
| --- | --- |
| `new GameMap(width, height)` | Tile storage: `get`, `set`, `inBounds`, `isFloor`, `isBorder`, `clamp` |
| `fillBorder`, `fill`, `scatter`, `randomCell` | Building blocks for generating a level |
| `placeWall`, `removeWall` | Wall editing that never touches the border or special tiles |
| `GameMap.manhattan`, `GameMap.chebyshev` | Grid distances for ranges and targeting |
| `renderGrid(container, describe)` | DOM board for small, fully visible maps |
| `renderMinimap(canvas, view)` | Scrolling canvas view for large maps |

Load `game-map.js` before any script that uses it. It injects its own styles, so there is no stylesheet to link. The full list of cell options (`kind`, `label`, `accent`, `selected`, `target`, ...) is documented at the top of the file.

## Reusable Start Screen

Every game can open with the same instructions overlay, built by one shared module, `assets/js/game-start-screen.js`. It looks like the terminal overlay, shows over the game, and has a START button pinned at the bottom. Only the text changes from game to game:

```js
const startScreen = StartScreen.create({
    title: 'MY GAME',
    tagline: 'One line pitch.',
    sections: [
        { heading: 'CONTROLS', items: [['Arrows', 'Move'], 'A plain line of text'] },
        { heading: 'MODES', intro: 'Optional paragraph.', stacked: true, items: [['EASY', 'Long text ...']] }
    ],
    notice: 'This game is timed. The clock starts when you press START.',
    buttonLabel: 'START',
    onStart: function() { beginTheRun(); }
});
startScreen.show();
```

| Option | Purpose |
| --- | --- |
| `title`, `tagline` | Heading and the one-line pitch under it |
| `sections` | Instruction blocks: `heading`, `intro`, `items` and `stacked` |
| `items` | Plain strings, or `[label, text]` pairs drawn as a highlighted label beside (or, when `stacked`, above) its text |
| `notice` | Highlighted note pinned above the button, e.g. how the clock works |
| `extras` | DOM elements pinned in the footer between the notice and the button, e.g. a settings picker |
| `buttonLabel`, `onStart` | Button text, and the callback run once the screen has closed |

`show()` / `hide()` / `isVisible()` control the screen, so a game can show it again for a new run. Start your timer and hand control to the player inside `onStart`, and ignore gameplay input while the screen is showing (the raycaster does this with a `START` game state). It reuses `.widget-container` and `.btn` from `game.css` and injects its own styles, so just load the script. All text is inserted as plain text, never HTML. The full option list is documented at the top of the file.

## Reusable Touch Controls

Any keyboard game can be made playable on a phone with one shared module, `assets/js/game-touch-controls.js`. It does two things: it works out whether the player is on touch or a keyboard, and in touch mode it draws a floating thumbstick, an action button and a pause button that send the **same `keydown` / `keyup` events a keyboard would**. The game keeps a single input path and needs no touch-specific logic.

```js
const touch = TouchControls.create({
    isActive: function() { return gameState === 'EXPLORING'; },
    canInteract: function() { return facingTerminal(); },
    interactLabel: 'HACK'
});

// once per frame
touch.update();

// react when the mode changes (resize the view, swap help text ...)
TouchControls.onModeChange(function(mode) { ... });
```

| Option | Purpose |
| --- | --- |
| `isActive` | Returns true while the controls should be on screen; every held key is released when it turns false |
| `canInteract` | Returns true while the action is available; the action button lights up |
| `interactLabel`, `showPause` | Action button text, and whether to show the pause button |
| `keys` | Key codes sent: `up`, `down`, `left`, `right`, `interact`, `pause` (default arrows, `KeyE`, `Escape`) |

`TouchControls.isTouch()` / `mode()` report the current mode, and the page's `<html>` gets a `touch-mode` class while touch is in use, so CSS can restyle HUD and overlays (see the end of `game.css`). Detection starts from `(pointer: coarse)` and then follows the player: a touch (pointer or raw `touchstart`) switches to touch mode, a mouse click or physical game key switches back, and a mouse event right after a touch is ignored as its echo. Because some touchscreens pose as a mouse, `TouchControls.createModePicker({ onChange })` builds an AUTO / TOUCH / KEYBOARD picker for a start or settings screen (the raycaster passes it to the start screen through `extras`); TOUCH and KEYBOARD override detection and are remembered in `localStorage`, and `?controls=touch|keyboard` forces a mode for one visit. This manual control is for development: a page switches it off with `window.TouchControlsConfig = { allowOverride: false };` before the script loads. Then `createModePicker()` returns `null` (the start screen skips empty `extras`), `?controls=` and any saved choice are ignored, and `setPreference()` does nothing, leaving pure auto-detection. The raycaster sets that flag from `jekyll.environment` in `raycaster.md`, so production builds get it and every other build does not. `TouchControls.canOverride()` reports which. The controls inject their own styles, so just load the script. The full reference is at the top of the file.

In touch mode the raycaster sizes its canvas to the screen (`applyViewport()` in `raycaster.md`): portrait uses a 0.47 camera plane (about 50° field of view) and landscape keeps the desktop 0.66. Desktop stays a fixed 640×480.

## Asset Versioning

The game page loads its scripts and stylesheet through `_includes/asset-url.html`, which appends a version taken from each file's modification time, for example `game-map.js?v=1794985939`. The version changes only when that file changes, so a browser can never run a new page against an old cached script or stylesheet. This matters most with `jekyll serve`, which sends no cache headers and lets browsers keep old copies for days. Load any new game script or stylesheet the same way:

```html
<script src="{% include asset-url.html path='/assets/js/my-game.js' %}"></script>
```

If a page ever looks half-updated anyway, a hard reload (Ctrl+F5) bypasses the cache.

## Development-Only Features

Some things exist only outside production. "Production" means a build made with `JEKYLL_ENV=production`, which the deploy workflow sets only for `main`; every other build, including a plain `bundle exec jekyll serve`, is development. To preview exactly what production shows, run `JEKYLL_ENV=production bundle exec jekyll serve`.

| Feature | Where | Production |
| --- | --- | --- |
| **Test Layout** link in the site navigation | `_includes/header.html` (also shown in the game's pause menu) | Hidden |
| **CONTROLS** picker and `?controls=` override | `raycaster.md`, `game-touch-controls.js` | Hidden; touch or keyboard is auto-detected |

The Test Layout page itself (`/qwen`) is still built in production; only the link to it is hidden. Gate a new development-only feature in a template with `{% if jekyll.environment != "production" %}`.

## Contact

Questions, feedback, or just want to chat about the project?

📧 [blaine@bettencourt.dev](mailto:blaine@bettencourt.dev)

## License

Code is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) — free to use and modify with attribution, no commercial use.
