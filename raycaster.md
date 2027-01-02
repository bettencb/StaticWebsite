---
layout: game
title: Secure Vault Breaker 3D
---
<canvas id="game-canvas"></canvas>

<div id="timer-display">Time:
  <span id="time-val">00:00</span>
</div>
<div id="hud">Terminals Remaining:
  <span id="hud-terminals">0</span>
</div>
<div id="crosshair"></div>
<canvas
  id="minimap"
  width="160"
  height="160"></canvas>
<div id="interaction-prompt">Press 'E' to Interact</div>

<div id="terminal-overlay">
  <button
    class="btn btn-exit"
    id="term-close"
    onclick="closeTerminal()">&#10005; QUIT</button>
  <div class="widget-container">
    <h2 id="term-title">&#128272; SECURE VAULT BREAKER</h2>
    <div class="dashboard" id="term-dashboard">
      <div>
        <strong>Status:</strong>
        <span id="term-status">&#128994; Online - Awaiting Input</span>
      </div>
      <div>
        <strong>Target:</strong>
        4-Digit Sequence</div>
      <div>
        <strong>Valid Characters:</strong>
        Digits 0 through 9</div>
      <div>
        <strong>Firewall Limit:</strong>
        <span id="term-attempts">10</span>
        Attempts Remaining</div>
    </div>
    <div class="input-area" id="term-input-area">
      <input
        type="text"
        id="guessInput"
        maxlength="4"
        placeholder="____"
        autocomplete="off">
      <button
        class="btn"
        id="submitBtn"
        onclick="submitCodebreaker()">HACK</button>
      <button class="btn btn-exit" onclick="closeTerminal()">QUIT [Q]</button>
    </div>
    <div id="term-log-row">
      <div class="log-area" id="logArea"></div>
      <div id="term-side"></div>
    </div>
  </div>
</div>

<div id="pause-overlay">
  <div id="pause-nav-wrapper">
    {% include header.html %}
  </div>
  <div id="pause-title">&#9646;&#9646; PAUSED</div>
  <button class="btn" onclick="resumeGame()">RESUME [ESC]</button>
</div>

<div id="victory-overlay">
  <div class="widget-container">
    <h2>ROOT ACCESS GRANTED</h2>
    <div class="log-area" style="height: auto; border: none; padding: 20px 0;">
      <p style="font-size: 1.2em; color: #33ff33; margin-bottom: 15px;">[ ALL NODES COMPROMISED ]</p>
      <p style="color: #ccc;">The ICE is shattered. The mainframe is yours.</p>
      <p style="color: #33ff33; font-weight: bold; font-size: 1.1em; margin: 15px 0;">Time to Crack:
        <span id="final-time">00:00</span>
      </p>
      <p style="color: #ccc; margin-bottom: 25px;">Do you wish to wipe your tracks, re-initiate the simulation, and crack a new network?</p>
      <div style="display: flex; gap: 20px; justify-content: center;">
        <button
          class="btn"
          style="background-color: #ffd700; color: #000;"
          onclick="restartGame()">YES [REBOOT]</button>
        <button class="btn btn-exit" onclick="closeVictory()">NO [STAY]</button>
      </div>
    </div>
  </div>
</div>

<script>
    // The manual CONTROLS picker and the ?controls= override are for development only. They exist
    // in every build except the production deploy: JEKYLL_ENV=production, which the deploy workflow
    // sets for main (.github/workflows/jekyll.yml). Production just auto-detects touch or keyboard.
    window.TouchControlsConfig = { allowOverride: {% if jekyll.environment == "production" %}false{% else %}true{% endif %} };
</script>
<script src="{% include asset-url.html path='/assets/js/game-help.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/terminal-registry.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-map.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-textures.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-raycast-view.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-start-screen.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-touch-controls.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-codebreaker.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-extraction.js' %}"></script>
<script src="{% include asset-url.html path='/assets/js/game-siege.js' %}"></script>
<script>
    /**
     * Secure Vault Breaker 3D
     * Copyright (c) 2026 bettencb (https://github.com/bettencb)
     *
     * Licensed under CC BY-NC 4.0.
     * Free to use and modify with attribution. Commercial use prohibited.
     * https://creativecommons.org/licenses/by-nc/4.0/
     */
  
    const canvas = document.getElementById('game-canvas');
    const view = RaycastView.create(canvas);
  
    const TILE = GameMap.TILE;
    const minimapCanvas = document.getElementById('minimap');
    const minimapZoom = 12;
  
    // Desktop renders a fixed 640x480 view with a 0.66 camera plane (about 67 degrees across).
    // In touch mode applyViewport() sizes the view to the phone screen instead.
    const DESKTOP_VIEW = { width: 640, height: 480, plane: 0.66 };
    const TOUCH_MAX_WIDTH = 640;
    const TOUCH_PORTRAIT_PLANE = 0.47;
  
    let screenWidth = DESKTOP_VIEW.width;
    let screenHeight = DESKTOP_VIEW.height;
    let planeLength = DESKTOP_VIEW.plane;
    // Height in pixels of a wall slice one unit away; farther walls shrink from it.
    let wallScale = DESKTOP_VIEW.height;
    canvas.width = screenWidth;
    canvas.height = screenHeight;
  
    // START (start screen showing), EXPLORING, TERMINAL, PAUSED or VICTORY
    let gameState = 'START';
  
    let timerStarted = false;
    let gameFinished = false;
    let startTime = 0;
    let pausedAt = 0;
    let totalPausedMs = 0;
  
    const mapWidth = 20;
    const mapHeight = 20;
    let worldMap = null;
    let terminals = {};
    let totalTerminals = 0;
    let hackedTerminals = 0;
  
    const player = {
        x: 2.5, y: 2.5,
        dirX: -1.0, dirY: 0.0,
        planeX: 0.0, planeY: planeLength,
        moveSpeed: 4.0, rotSpeed: 3.0
    };
  
    const keys = {
        ArrowUp: false, ArrowDown: false,
        ArrowLeft: false, ArrowRight: false,
        Space: false, Shift: false
    };
  
    /**
     * Builds the 20x20 world map from scratch with the shared GameMap. The outer
     * ring is always solid wall; interior cells are randomly walled at ~15%
     * density. Then randomly places 1-4 terminals (tile TERMINAL, set into an
     * existing wall) away from the player spawn, each assigned a freshly
     * generated 4-digit secret code. Calls updateHUD() when done.
     */
    function initMap() {
        worldMap = new GameMap(mapWidth, mapHeight);
        worldMap.fillBorder(TILE.WALL);
        worldMap.scatter(TILE.WALL, 0.15, worldMap.interior());
  
        worldMap.set(2, 2, TILE.FLOOR); worldMap.set(3, 2, TILE.FLOOR); worldMap.set(2, 3, TILE.FLOOR);
  
        totalTerminals = Math.floor(Math.random() * 4) + 1;
        let placed = 0;
        while(placed < totalTerminals) {
            let spot = worldMap.randomCell(function(x, y, tile) {
                return tile === TILE.WALL && (x > 4 || y > 4);
            }, worldMap.interior());
            worldMap.set(spot.x, spot.y, TILE.TERMINAL);
            let code = [];
            for (let i = 0; i < 4; i++) code.push(Math.floor(Math.random() * 10));
            terminals[spot.x + ',' + spot.y] = { x: spot.x, y: spot.y, hacked: false, code: code };
            placed++;
        }
        updateHUD();
    }
  
    /**
     * Refreshes the on-screen HUD counter to show how many terminals are still
     * unhacked out of the total (e.g. "2 / 3").
     */
    function updateHUD() {
        document.getElementById('hud-terminals').innerText = (totalTerminals - hackedTerminals) + ' / ' + totalTerminals;
    }
  
    /**
     * Sizes the render canvas for the current input mode. Desktop keeps the fixed 640x480
     * view. In touch mode the canvas takes the phone screen's aspect ratio (at most 640
     * columns wide) so the picture is never stretched. A portrait screen gets a narrower
     * field of view (plane 0.47, about 50 degrees); landscape keeps the desktop 0.66. The wall
     * scale follows the plane so walls keep their proportions. The camera plane is rescaled in
     * place, so the direction the player faces never changes. Runs on load, on resize and
     * whenever the input mode changes.
     */
    function applyViewport() {
        let width = DESKTOP_VIEW.width;
        let height = DESKTOP_VIEW.height;
        let plane = DESKTOP_VIEW.plane;
        let scale = DESKTOP_VIEW.height;
        if (TouchControls.isTouch()) {
            const viewW = Math.max(window.innerWidth, 1);
            const viewH = Math.max(window.innerHeight, 1);
            width = Math.min(viewW, TOUCH_MAX_WIDTH);
            height = Math.max(Math.round(width * viewH / viewW), 1);
            if (viewH > viewW) plane = TOUCH_PORTRAIT_PLANE;
            scale = (width / 2) / plane;
        }
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        screenWidth = width;
        screenHeight = height;
        wallScale = scale;
        player.planeX *= plane / planeLength;
        player.planeY *= plane / planeLength;
        planeLength = plane;
    }
  
    /**
     * Global keydown handler. Ignores gameplay keys while the start screen is
     * showing, so the run (and its timer) only begins from the start button.
     * Escape toggles the pause overlay from any non-terminal state.
     * While EXPLORING: tracks held arrow keys, Space/Shift trigger wall
     * placement or removal, and E opens the nearest unhacked terminal.
     * While TERMINAL: Q closes the overlay; all other keys are forwarded
     * to the active mini-game via its handleKey() method.
     */
    document.addEventListener('keydown', function(e) {
        if (e.code === 'Escape') {
            e.preventDefault();
            if (gameState === 'EXPLORING') { pauseGame(); return; }
            if (gameState === 'PAUSED')    { resumeGame(); return; }
        }
        if (gameState === 'EXPLORING') {
            if (keys.hasOwnProperty(e.code)) keys[e.code] = true;
            if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
                e.preventDefault();
                editWorld(e.code === 'Space');
            }
            if (e.code === 'KeyE') interact();
        } else if (gameState === 'TERMINAL') {
            if (e.code === 'KeyQ') { closeTerminal(); return; }
            if (activeGame && activeGame.handleKey) activeGame.handleKey(e.code, e);
        }
    });
  
    /**
     * Global keyup handler. Clears the held-key flag for any tracked key
     * so movement and rotation stop as soon as the key is released.
     */
    document.addEventListener('keyup', function(e) {
        if (keys.hasOwnProperty(e.code)) keys[e.code] = false;
    });
  
    /**
     * Returns the map tile coordinates of the cell directly in front of the player,
     * calculated by stepping one unit along the player's direction vector.
     * @returns {{x: number, y: number}} Map grid coordinates of the faced tile.
     */
    function getFacedBlock() {
        let checkX = Math.floor(player.x + player.dirX * 1.0);
        let checkY = Math.floor(player.y + player.dirY * 1.0);
        return {x: checkX, y: checkY};
    }
  
    /**
     * Places or removes a wall at the tile the player is currently facing.
     * The map itself refuses to touch border tiles and terminal tiles to prevent
     * map corruption. Also prevents the player from walling themselves into their own tile.
     * @param {boolean} build - true to place a wall, false to remove one.
     */
    function editWorld(build) {
        let target = getFacedBlock();
        if (build) {
            if (Math.floor(player.x) !== target.x || Math.floor(player.y) !== target.y) {
                worldMap.placeWall(target.x, target.y);
            }
        } else {
            worldMap.removeWall(target.x, target.y);
        }
    }
  
    /**
     * Returns the terminal on the tile directly in front of the player, or null when
     * the player is not facing one.
     * @returns {Object|null} The terminal ({ x, y, hacked, code }), or null.
     */
    function getFacedTerminal() {
        let target = getFacedBlock();
        if (worldMap.get(target.x, target.y) !== TILE.TERMINAL) return null;
        return terminals[target.x + ',' + target.y] || null;
    }
  
    /**
     * Triggered when the player presses E (or taps the HACK button). If the tile directly
     * in front of the player is an unhacked terminal, opens the hacking overlay for it.
     */
    function interact() {
        let term = getFacedTerminal();
        if (term && !term.hacked) openTerminal(term);
    }
  
    let currentTerminal = null;
    let activeGame = null;
  
    /**
     * Opens the terminal overlay for the given terminal object. Sets game
     * state to TERMINAL, picks a random mini-game from the registry, and
     * calls that game's setup() with the terminal and the completeTerminalHack
     * callback so the game can signal a successful hack. The touch-aid slot
     * beside the log (#term-side) is emptied first, so a previous game's pad never lingers.
     * @param {{ code: number[], hacked: boolean }} terminalObj - The terminal to open.
     */
    function openTerminal(terminalObj) {
        currentTerminal = terminalObj;
        gameState = 'TERMINAL';
        keys.ArrowUp = keys.ArrowDown = keys.ArrowLeft = keys.ArrowRight = false;
        activeGame = TerminalGames.pick();
        document.getElementById('terminal-overlay').style.display = 'flex';
        document.getElementById('term-side').innerHTML = '';
        if (activeGame) activeGame.setup(terminalObj, completeTerminalHack);
    }
  
    /**
     * Hides the terminal overlay, clears the active terminal reference, and returns
     * game state to EXPLORING. Refocuses the game canvas for keyboard input.
     */
    function closeTerminal() {
        document.getElementById('terminal-overlay').style.display = 'none';
        gameState = 'EXPLORING';
        currentTerminal = null;
        activeGame = null;
        canvas.focus();
    }
  
    /**
     * Marks the current terminal as hacked, increments the hacked counter,
     * and refreshes the HUD. If all terminals are now hacked, records the
     * final time, appends a mission-accomplished log entry, and schedules
     * the victory screen to appear after a short delay.
     * @param {HTMLElement} logArea - The log area element inside the terminal overlay.
     */
    function completeTerminalHack(logArea) {
        currentTerminal.hacked = true;
        hackedTerminals++;
        updateHUD();
        if (hackedTerminals >= totalTerminals) {
            gameFinished = true;
            document.getElementById('final-time').innerText = formatTime(performance.now() - startTime - totalPausedMs);
            logArea.innerHTML += '<div class="log-entry" style="color:#ffd700; font-size:1.2em; margin-top:15px; font-weight:bold;">[!] ALL TERMINALS HACKED. MISSION ACCOMPLISHED.</div>';
            setTimeout(showVictoryScreen, 1500);
        }
    }
  
    /**
     * Hides the terminal overlay and displays the victory overlay. Sets game state
     * to VICTORY. Called automatically 1.5 s after the last terminal is hacked.
     */
    function showVictoryScreen() {
        document.getElementById('terminal-overlay').style.display = 'none';
        document.getElementById('victory-overlay').style.display = 'flex';
        gameState = 'VICTORY';
    }
  
    /**
     * Pauses the game. Records the current timestamp so paused time can later be
     * subtracted from the run timer. Clears held movement keys and shows the
     * pause overlay (which includes the site navigation).
     */
    function pauseGame() {
        gameState = 'PAUSED';
        pausedAt = performance.now();
        keys.ArrowUp = keys.ArrowDown = keys.ArrowLeft = keys.ArrowRight = false;
        document.getElementById('pause-overlay').style.display = 'flex';
    }
  
    /**
     * Resumes a paused game. Adds the duration of the pause to totalPausedMs so
     * the run timer stays accurate, then hides the pause overlay and returns to
     * EXPLORING state.
     */
    function resumeGame() {
        if (timerStarted && !gameFinished) {
            totalPausedMs += performance.now() - pausedAt;
        }
        document.getElementById('pause-overlay').style.display = 'none';
        gameState = 'EXPLORING';
        canvas.focus();
    }
  
    /**
     * Dismisses the victory overlay without resetting the game, letting the player
     * continue exploring the already-cleared map. Returns state to EXPLORING.
     */
    function closeVictory() {
        document.getElementById('victory-overlay').style.display = 'none';
        gameState = 'EXPLORING';
        canvas.focus();
    }
  
    /**
     * Fully resets all game state and prepares a new run. Repositions the player at
     * spawn, wipes the world map, clears all terminal data, resets the timer, and
     * calls initMap() to generate a fresh map with new terminals and codes. The
     * start screen is shown again; the new run's clock starts only when its
     * start button is pressed.
     */
    function restartGame() {
        document.getElementById('victory-overlay').style.display = 'none';
        document.getElementById('interaction-prompt').style.display = 'none';
        gameState = 'START';
        player.x = 2.5; player.y = 2.5;
        player.dirX = -1.0; player.dirY = 0.0;
        player.planeX = 0.0; player.planeY = planeLength;
        terminals = {};
        hackedTerminals = 0;
        timerStarted = false;
        gameFinished = false;
        totalPausedMs = 0;
        document.getElementById('time-val').innerText = "00:00";
        initMap();
        showStartScreen();
    }
  
    /**
     * Converts a millisecond duration into a zero-padded MM:SS string.
     * @param {number} ms - Duration in milliseconds.
     * @returns {string} Formatted time string, e.g. "02:05".
     */
    function formatTime(ms) {
        let totalSeconds = Math.floor(ms / 1000);
        let minutes = Math.floor(totalSeconds / 60);
        let seconds = totalSeconds % 60;
        return minutes.toString().padStart(2, '0') + ':' + seconds.toString().padStart(2, '0');
    }
  
    let lastTime = 0;
  
    /**
     * Main requestAnimationFrame loop. Computes the time delta since the last
     * frame, updates the on-screen timer, calls updatePlayer() when exploring,
     * refreshes the touch controls,
     * then calls renderFrame() every frame regardless of state.
     * @param {DOMHighResTimeStamp} timestamp - Time provided by rAF.
     */
    function gameLoop(timestamp) {
        let frameTime = (timestamp - lastTime) / 1000.0;
        if (isNaN(frameTime)) frameTime = 0.016;
        frameTime = Math.min(frameTime, 0.1); // a stalled tab must not become one huge step
        lastTime = timestamp;
  
        if (timerStarted && !gameFinished && gameState !== 'PAUSED') {
            document.getElementById('time-val').innerText = formatTime(performance.now() - startTime - totalPausedMs);
        }
  
        if (gameState === 'EXPLORING') updatePlayer(frameTime);
        touchControls.update();
        renderFrame();
        requestAnimationFrame(gameLoop);
    }
  
    // The player is a circle, so nobody can press flat against (or into) a wall.
    const PLAYER_RADIUS = 0.4;
    // Neighbouring cells as offsets. Sides come before corners, so that sliding along a flat
    // wall never catches on the seam between two blocks.
    const NEIGHBOURS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

    /**
     * Pushes the player out of any wall their body overlaps. Walking is corrected at once;
     * a wall built right beside the player eases them away over a few frames.
     * @param {number} maxPush - Largest correction per wall, in map units.
     */
    function keepClearOfWalls(maxPush) {
        const cellX = Math.floor(player.x);
        const cellY = Math.floor(player.y);
        NEIGHBOURS.forEach(function([offsetX, offsetY]) {
            const x = cellX + offsetX;
            const y = cellY + offsetY;
            if (worldMap.isFloor(x, y)) return;
            // From the nearest point of the block to the player.
            const awayX = player.x - Math.max(x, Math.min(player.x, x + 1));
            const awayY = player.y - Math.max(y, Math.min(player.y, y + 1));
            const distance = Math.hypot(awayX, awayY);
            if (distance >= PLAYER_RADIUS) return;
            const push = Math.min(PLAYER_RADIUS - distance, maxPush);
            player.x += (distance > 0 ? awayX / distance : -offsetX) * push;
            player.y += (distance > 0 ? awayY / distance : -offsetY) * push;
        });
    }

    /**
     * Updates the player's position and facing direction based on currently held
     * arrow keys. Movement is frame-rate independent via frameTime. Collision
     * detection is done per axis so the player can slide along walls, then the
     * player's radius is kept clear of every neighbouring wall.
     * Rotation is applied via 2D rotation matrix to both the direction vector
     * and the camera plane vector.
     * @param {number} frameTime - Seconds elapsed since the last frame.
     */
    function updatePlayer(frameTime) {
        // Touch steering is harder, so touch mode moves 10% slower and turns 25% slower.
        const touch = TouchControls.isTouch();
        let moveStep = player.moveSpeed * (touch ? 0.9 : 1) * frameTime;
        let rotStep = player.rotSpeed * (touch ? 0.75 : 1) * frameTime;
  
        if (keys.ArrowUp) {
            if(worldMap.isFloor(Math.floor(player.x + player.dirX * moveStep), Math.floor(player.y))) player.x += player.dirX * moveStep;
            if(worldMap.isFloor(Math.floor(player.x), Math.floor(player.y + player.dirY * moveStep))) player.y += player.dirY * moveStep;
        }
        if (keys.ArrowDown) {
            if(worldMap.isFloor(Math.floor(player.x - player.dirX * moveStep), Math.floor(player.y))) player.x -= player.dirX * moveStep;
            if(worldMap.isFloor(Math.floor(player.x), Math.floor(player.y - player.dirY * moveStep))) player.y -= player.dirY * moveStep;
        }
        keepClearOfWalls(moveStep);
        if (keys.ArrowRight) {
            let oldDirX = player.dirX;
            player.dirX = player.dirX * Math.cos(-rotStep) - player.dirY * Math.sin(-rotStep);
            player.dirY = oldDirX * Math.sin(-rotStep) + player.dirY * Math.cos(-rotStep);
            let oldPlaneX = player.planeX;
            player.planeX = player.planeX * Math.cos(-rotStep) - player.planeY * Math.sin(-rotStep);
            player.planeY = oldPlaneX * Math.sin(-rotStep) + player.planeY * Math.cos(-rotStep);
        }
        if (keys.ArrowLeft) {
            let oldDirX = player.dirX;
            player.dirX = player.dirX * Math.cos(rotStep) - player.dirY * Math.sin(rotStep);
            player.dirY = oldDirX * Math.sin(rotStep) + player.dirY * Math.cos(rotStep);
            let oldPlaneX = player.planeX;
            player.planeX = player.planeX * Math.cos(rotStep) - player.planeY * Math.sin(rotStep);
            player.planeY = oldPlaneX * Math.sin(rotStep) + player.planeY * Math.cos(rotStep);
        }
    }
  
    // As in Wolfenstein 3D, the camera sits a little behind the player, so a wall right in
    // front still shows most of a tile instead of a few giant texels. This must stay below
    // PLAYER_RADIUS, which keeps the camera from ever ending up inside a wall.
    const CAMERA_SETBACK = 0.35;

    /**
     * Renders one complete frame: the ray cast view of the world (game-raycast-view.js),
     * then the interaction prompt when a terminal is faced, then the minimap.
     */
    function renderFrame() {
        view.render({
            map: worldMap,
            camera: {
                x: player.x - player.dirX * CAMERA_SETBACK,
                y: player.y - player.dirY * CAMERA_SETBACK,
                dirX: player.dirX, dirY: player.dirY,
                planeX: player.planeX, planeY: player.planeY
            },
            wallScale: wallScale,
            time: performance.now(),
            isHacked: function(x, y) {
                const term = terminals[x + ',' + y];
                return !!term && term.hacked;
            }
        });

        if (gameState === 'EXPLORING') {
            let target = getFacedBlock();
            let prompt = document.getElementById('interaction-prompt');
            const facingTerminal = worldMap.get(target.x, target.y) === TILE.TERMINAL;
            // The prompt says what is targeted, so the crosshair gets out of the screen's way.
            document.getElementById('crosshair').style.visibility = facingTerminal ? 'hidden' : 'visible';
            if (facingTerminal) {
                let term = terminals[target.x + ',' + target.y];
                if (term.hacked) {
                    prompt.innerText = "TERMINAL HACKED";
                    prompt.style.color = "#ff3333";
                } else {
                    prompt.innerText = TouchControls.isTouch() ? "Tap HACK" : "Press 'E' to Hack";
                    prompt.style.color = "#33ff33";
                }
                prompt.style.display = 'block';
            } else {
                prompt.style.display = 'none';
            }
        }
  
        drawMinimap();
    }
  
    /**
     * Draws the player-centred minimap onto the minimap canvas through the shared
     * GameMap renderer, so it uses the same tile look as every other map. The map
     * scrolls with the player; a glowing dot marks the player's position and a
     * short line indicates their facing direction. World +Y is drawn upwards so
     * the minimap matches the direction the camera turns.
     */
    function drawMinimap() {
        worldMap.renderMinimap(minimapCanvas, {
            x: player.x,
            y: player.y,
            zoom: minimapZoom,
            flipY: true,
            markers: [{ kind: 'player', x: player.x, y: player.y, dirX: player.dirX, dirY: player.dirY }]
        });
    }
  
    /**
     * Called by the start screen when the player presses its start button. This is
     * the only place a run begins: it hands control to the player and starts the
     * run timer, so the clock never runs while the start screen is showing.
     */
    function beginRun() {
        gameState = 'EXPLORING';
        timerStarted = true;
        startTime = performance.now();
        canvas.focus();
    }
  
    // Instructions shown over the game before each run, worded for the player's input
    // (touch or keyboard). Reusable for any game: load game-start-screen.js and change
    // only this text (see README).
    const startScreenConfig = (touch) => ({
        title: '\u{1F510} SECURE VAULT BREAKER 3D',
        tagline: 'You are a hacker inside a procedurally generated facility. Crack every terminal \u2014 fast.',
        sections: [
            {
                heading: 'OBJECTIVE',
                intro: 'Explore the facility and hack every terminal. Terminals are the glowing green TERMINAL tiles set into the walls, and the counter at the top right shows how many are left. Hack them all to win.'
            },
            {
                heading: 'CONTROLS',
                items: touch ? [
                    ['Left stick', 'Touch and drag in the lower left: up / down to walk, left / right to turn'],
                    ['HACK', 'Hack the terminal you are facing (the button lights up when you are close enough)'],
                    ['\u25AE\u25AE', 'Pause / resume'],
                    ['QUIT', 'Close an open terminal']
                ] : [
                    ['\u2191 / \u2193', 'Walk forward / backward'],
                    ['\u2190 / \u2192', 'Turn left / right'],
                    ['E', 'Hack the terminal you are facing'],
                    ['Space', 'Place a wall on the block you are facing'],
                    ['Shift', 'Remove the wall you are facing'],
                    ['Esc', 'Pause / resume'],
                    ['Q', 'Quit an open terminal']
                ]
            },
            {
                heading: 'HACKING A TERMINAL',
                intro: touch
                    ? 'Every terminal opens one of three mini-games at random. Tap QUIT to leave at any time, then face the terminal and tap HACK to try again.'
                    : 'Every terminal opens one of three mini-games at random. Press Q to leave at any time, then face the terminal and press E to try again.',
                stacked: true,
                items: [
                    ['CODEBREAKER', 'Crack a hidden 4-digit code (digits 0\u20139) in 10 attempts. ' + (touch ? 'Tap a guess on the number pad beside the log, then press HACK. ' : 'Type a guess and press Enter or HACK. ') + 'Each digit is scored \u{1F7E2} right digit, right place, \u{1F7E1} right digit, wrong place, or \u{1F534} digit not in the code.'],
                    ['DATA EXTRACTION', 'On a 5\u00D75 grid, steer your agent [P] with the arrow keys (or the on-screen buttons) to the data core [C], then to the exit [X], within 10 moves. A drone [D] patrols one row or column, bouncing between the edges, and moves after every step you take. The terminal tells you which row or column. End a move on the drone\u2019s square, or reach the exit without the core, and the extraction fails.'],
                    ['SIEGE OF THE SPIRE', 'Two Stone Golems [G1, G2] march toward your base on the bottom row. Command three heroes: Knight [1] takes half damage but strikes at short range, Archer [2] shoots from far away, and Mage [3] hits every golem in range at once. Pick a hero with 1 / 2 / 3 or Tab, move with the arrow keys, strike with Space and hold position with W. Each action costs a turn, then the golems move; they change stance every two turns. Destroy both within 10 turns before either reaches the base, and keep your squad alive.']
                ]
            }
        ],
        notice: '\u23F1 THIS RUN IS TIMED. Your clock starts only when you press START below, keeps running while you hack (' + (touch ? 'the pause button pauses it' : 'Esc pauses it') + '), and stops when the last terminal is cracked.',
        // Dev-only: lets a developer pick touch or keyboard by hand. It is null (so skipped) in production.
        extras: [TouchControls.createModePicker({ onChange: function() { showStartScreen(true); } })],
        buttonLabel: 'START',
        onStart: beginRun
    });
  
    let startScreen = null;
    let startScreenIsTouch = false;
  
    /**
     * Shows the start screen, worded for the current input mode. The overlay is rebuilt only
     * when the mode changed since it was built. While it is open that happens only when
     * rebuildIfOpen is set, which the picker does after the player's own choice; an automatic
     * switch caused by a touch is left alone, so it cannot swallow the START button press.
     * @param {boolean} [rebuildIfOpen] - Also rebuild an open start screen.
     */
    function showStartScreen(rebuildIfOpen) {
        const touch = TouchControls.isTouch();
        const stale = !startScreen || touch !== startScreenIsTouch;
        if (stale && (rebuildIfOpen || !startScreen || !startScreen.isVisible())) {
            if (startScreen) startScreen.element.remove();
            startScreen = StartScreen.create(startScreenConfig(touch));
            startScreenIsTouch = touch;
        }
        startScreen.show();
    }
  
    // Touch controls: a thumbstick, a HACK button and a pause button that send the same
    // key events as the keyboard, so there is a single input path. They show only while exploring.
    const touchControls = TouchControls.create({
        isActive: function() { return gameState === 'EXPLORING'; },
        canInteract: function() {
            const term = getFacedTerminal();
            return !!term && !term.hacked;
        },
        interactLabel: 'HACK'
    });
  
    applyViewport();
    window.addEventListener('resize', applyViewport);
    TouchControls.onModeChange(applyViewport);
  
    initMap();
    showStartScreen();
    requestAnimationFrame(gameLoop);
</script>