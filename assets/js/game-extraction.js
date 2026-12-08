/**
 * Secure Vault Breaker 3D — Data Extraction Terminal Game
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

(function() {
    const TILE = GameMap.TILE;
    let exState = null;
    let exMap = null;
    let _onComplete = null;

    /**
     * Initialises the data extraction game for a given terminal. Builds the 5×5
     * map (exit in the bottom-right corner), then randomly places the player [P],
     * data core [C], and drone [D] on it, keeping them off the exit tile. The
     * drone randomly picks a horizontal or vertical axis to patrol and a starting
     * direction, clamped at the map edges. Writes the dashboard, grid mount, and
     * control buttons into the terminal overlay, then renders the initial board.
     * @param {{ code: number[], hacked: boolean }} terminalObj - The terminal being hacked.
     * @param {function(HTMLElement): void} onComplete - Called with the log area element
     *   when the player successfully extracts the data core and reaches the exit.
     */
    function setupExtraction(terminalObj, onComplete) {
        _onComplete = onComplete;

        exMap = new GameMap(5, 5);
        exMap.set(exMap.width - 1, exMap.height - 1, TILE.EXIT);

        const p = exMap.randomCell(function(x, y, tile) {
            return tile !== TILE.EXIT;
        });
        const c = exMap.randomCell(function(x, y, tile) {
            return tile !== TILE.EXIT && !(x === p.x && y === p.y);
        });
        const d = exMap.randomCell(function(x, y, tile) {
            return tile !== TILE.EXIT && !(x === p.x && y === p.y) && !(x === c.x && y === c.y);
        });
        const px = p.x, py = p.y, cx = c.x, cy = c.y, dx = d.x, dy = d.y;

        const daxis = Math.random() < 0.5 ? 'h' : 'v';
        let ddir;
        if (daxis === 'h') {
            if (dx === 0) ddir = 1;
            else if (dx === exMap.width - 1) ddir = -1;
            else ddir = Math.random() < 0.5 ? 1 : -1;
        } else {
            if (dy === 0) ddir = 1;
            else if (dy === exMap.height - 1) ddir = -1;
            else ddir = Math.random() < 0.5 ? 1 : -1;
        }

        exState = { px, py, cx, cy, dx, dy, daxis, ddir, hasCore: false, turnsLeft: 10, gameOver: false };

        const droneLabel = daxis === 'h'
            ? 'Row ' + (dy + 1) + ', bounces left \u2194 right each turn'
            : 'Col ' + (dx + 1) + ', bounces up \u2195 down each turn';
        const droneLog = daxis === 'h'
            ? 'it bounces on row ' + (dy + 1) + ' each turn'
            : 'it bounces on col ' + (dx + 1) + ' each turn';

        document.getElementById('term-title').innerText = '\u{1F4E1} DATA EXTRACTION';
        document.getElementById('term-dashboard').innerHTML =
            '<div><strong>Status:</strong> <span id="term-status">\u{1F7E2} Grid Active - Plan Your Route</span></div>' +
            '<div><strong>Turns Remaining:</strong> <span id="term-attempts">10</span></div>' +
            '<div><strong>Objective:</strong> Reach <span style="color:#ffcc00">[C]</span> then <span style="color:#00ff88">[X]</span></div>' +
            '<div><strong>Drone [D]:</strong> ' + droneLabel + '</div>';
        document.getElementById('term-input-area').innerHTML =
            '<div id="ext-board-wrap" style="width:100%">' +
                '<div id="ext-grid"></div>' +
                '<div class="ext-controls">' +
                    '<div></div>' +
                    '<button class="btn" onclick="handleExtractionMove(0,-1)">\u25B2</button>' +
                    '<div></div>' +
                    '<button class="btn" onclick="handleExtractionMove(-1,0)">\u25C4</button>' +
                    '<button class="btn" onclick="handleExtractionMove(0,1)">\u25BC</button>' +
                    '<button class="btn" onclick="handleExtractionMove(1,0)">\u25BA</button>' +
                '</div>' +
            '</div>';
        document.getElementById('logArea').innerHTML =
            '<div class="log-entry">[SYS] Data extraction protocol initiated.</div>' +
            '<div class="log-entry">[SYS] Navigate [P] to [C] core, then reach [X] exit.</div>' +
            '<div class="log-entry">[SYS] Avoid [D] drone \u2014 ' + droneLog + '.</div>' +
            '<div class="log-entry">[SYS] Use arrow keys or buttons. Q to abort.</div>';
        renderExtractionBoard();
    }

    /**
     * Redraws the extraction map through the shared GameMap renderer from the
     * current exState. Each cell is dressed by its occupant: player for [P],
     * enemy for [D], item for [C] (and [P+C] once the core is held), clash for a
     * player/drone collision. The exit [X] and empty cells keep the map's default
     * look. Also refreshes the turns-remaining counter in the dashboard.
     */
    function renderExtractionBoard() {
        if (!exState) return;
        const grid = document.getElementById('ext-grid');
        if (!grid) return;
        exMap.renderGrid(grid, function(col, row) {
            const isPlayer = (col === exState.px && row === exState.py);
            const isDrone  = (col === exState.dx && row === exState.dy);
            const isCore   = (!exState.hasCore && col === exState.cx && row === exState.cy);
            if (isPlayer && isDrone) return { kind: 'clash', label: '!!' };
            if (isPlayer) return { kind: exState.hasCore ? 'item' : 'player', label: exState.hasCore ? 'P+C' : 'P' };
            if (isDrone) return { kind: 'enemy', label: 'D' };
            if (isCore) return { kind: 'item', label: 'C' };
        });
        document.getElementById('term-attempts').innerText = exState.turnsLeft;
    }

    /**
     * Global handler called by the directional buttons and arrow keys. Moves
     * the player one step in the given direction, then advances the drone one
     * step along its locked axis (horizontal or vertical), bouncing at grid
     * edges. Checks for drone interception, exit conditions (with and without
     * the core), and turn-limit expiry after each move. Calls onComplete on a
     * successful extraction.
     * @param {number} dx - Column delta: -1 (left), 0, or 1 (right).
     * @param {number} dy - Row delta: -1 (up), 0, or 1 (down).
     */
    window.handleExtractionMove = function(dx, dy) {
        if (!exState || exState.gameOver) return;
        const logArea = document.getElementById('logArea');
        const newX = exState.px + dx;
        const newY = exState.py + dy;

        if (!exMap.inBounds(newX, newY)) {
            logArea.innerHTML += '<div class="log-entry" style="color:#ff3333;">[ERR] Out of bounds. Choose another direction.</div>';
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        exState.px = newX;
        exState.py = newY;

        if (!exState.hasCore && exState.px === exState.cx && exState.py === exState.cy) {
            exState.hasCore = true;
            logArea.innerHTML += '<div class="log-entry" style="color:#ffcc00;">[DATA] Core package acquired. Reach the exit!</div>';
            document.getElementById('term-status').innerText = '\u{1F7E1} Core Acquired \u2014 Reach Exit';
            document.getElementById('term-status').style.color = '#ffcc00';
        }

        if (exState.daxis === 'h') {
            exState.dx += exState.ddir;
            if (exState.dx === 0 || exState.dx === exMap.width - 1) exState.ddir *= -1;
        } else {
            exState.dy += exState.ddir;
            if (exState.dy === 0 || exState.dy === exMap.height - 1) exState.ddir *= -1;
        }

        if (exState.px === exState.dx && exState.py === exState.dy) {
            exState.gameOver = true;
            renderExtractionBoard();
            document.getElementById('term-status').innerText = '\u{1F534} INTERCEPTED';
            document.getElementById('term-status').style.color = '#ff3333';
            logArea.innerHTML +=
                '<div class="log-entry" style="color:#ff3333; font-weight:bold; margin-top:10px;">[CRITICAL] Drone interception. Route compromised.</div>' +
                '<div class="log-entry" style="color:#ff3333;">[CRITICAL] Exit and re-engage to restart extraction.</div>';
            document.querySelectorAll('.ext-controls .btn').forEach(function(b) { b.disabled = true; });
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        if (exMap.get(exState.px, exState.py) === TILE.EXIT) {
            if (exState.hasCore) {
                exState.gameOver = true;
                renderExtractionBoard();
                document.getElementById('term-status').innerText = '\u{1F7E2} EXTRACTION COMPLETE';
                document.getElementById('term-status').style.color = '#33ff33';
                logArea.innerHTML +=
                    '<div class="log-entry" style="color:#33ff33; font-weight:bold; margin-top:10px;">[SUCCESS] Data core extracted. Terminal access granted.</div>';
                document.querySelectorAll('.ext-controls .btn').forEach(function(b) { b.disabled = true; });
                _onComplete(logArea);
                logArea.scrollTop = logArea.scrollHeight;
                return;
            } else {
                exState.gameOver = true;
                renderExtractionBoard();
                document.getElementById('term-status').innerText = '\u{1F534} EXTRACTION FAILED';
                document.getElementById('term-status').style.color = '#ff3333';
                logArea.innerHTML +=
                    '<div class="log-entry" style="color:#ff3333; font-weight:bold; margin-top:10px;">[CRITICAL] Exit reached without core. Mission failed.</div>' +
                    '<div class="log-entry" style="color:#ff3333;">[CRITICAL] Exit and re-engage to restart extraction.</div>';
                document.querySelectorAll('.ext-controls .btn').forEach(function(b) { b.disabled = true; });
                logArea.scrollTop = logArea.scrollHeight;
                return;
            }
        }

        exState.turnsLeft--;
        if (exState.turnsLeft <= 0) {
            exState.gameOver = true;
            renderExtractionBoard();
            document.getElementById('term-status').innerText = '\u{1F534} TIME OUT';
            document.getElementById('term-status').style.color = '#ff3333';
            logArea.innerHTML +=
                '<div class="log-entry" style="color:#ff3333; font-weight:bold; margin-top:10px;">[CRITICAL] Turn limit exceeded. Extraction failed.</div>' +
                '<div class="log-entry" style="color:#ff3333;">[CRITICAL] Exit and re-engage to restart extraction.</div>';
            document.querySelectorAll('.ext-controls .btn').forEach(function(b) { b.disabled = true; });
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        renderExtractionBoard();
        logArea.scrollTop = logArea.scrollHeight;
    };

    TerminalGames.register('extraction', {
        setup: setupExtraction,
        /**
         * Handles keypresses while the extraction terminal is open.
         * Arrow keys move the player and advance the drone; default scroll
         * behaviour is suppressed so the page does not jump.
         * @param {string} code - KeyboardEvent.code value.
         * @param {KeyboardEvent} event - The original keyboard event.
         */
        handleKey: function(code, event) {
            if (code === 'ArrowUp')    { event.preventDefault(); handleExtractionMove(0, -1); }
            if (code === 'ArrowDown')  { event.preventDefault(); handleExtractionMove(0, 1); }
            if (code === 'ArrowLeft')  { event.preventDefault(); handleExtractionMove(-1, 0); }
            if (code === 'ArrowRight') { event.preventDefault(); handleExtractionMove(1, 0); }
        },
        help: {
            title: '\u{1F4E1} Data Extraction',
            summary: 'Steer [P] on a 5\u00D75 grid to collect core [C] and reach exit [X] while avoiding drone [D].',
            entries: [
                ['OBJECTIVE', 'Move your agent [P] onto the data core [C] to pick it up ([P+C]), then reach exit [X] (bottom-right) within 10 turns.'],
                ['CONTROLS', 'Arrow keys (\u2191 \u2193 \u2190 \u2192) or the on-screen directional buttons to move 1 tile per turn.'],
                ['DRONE [D]', 'Patrols one fixed row or column (shown in the dashboard), moving 1 tile after every step you take and bouncing at edges.'],
                ['FAILURE', 'Ending a move on the drone\'s tile, reaching [X] without [C], or exceeding 10 turns fails the extraction.'],
                ['QUIT', 'Press Q (or click QUIT) to abort and re-engage the terminal to restart.']
            ]
        }
    });
})();
