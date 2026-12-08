/**
 * Secure Vault Breaker 3D — Help Module
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

(function() {
    /**
     * Built-in help definition for the main 3D facility exploration mode.
     * Terminal mini-games are discovered dynamically from window.TerminalGames.
     */
    const MAIN_GAME_MODE = {
        id: 'main',
        title: '\u{1F510} Secure Vault Breaker 3D \u2014 Main Facility',
        summary: 'Explore the 3D facility, reshape walls, and hack every terminal as fast as you can.',
        entries: [
            ['OBJECTIVE', 'Explore the 20\u00D720 facility and hack all terminals (green TERMINAL tiles). Your run timer runs until the last terminal is cracked.'],
            ['MOVEMENT', 'Arrow keys \u2014 Up/Down to walk forward/backward, Left/Right to turn.'],
            ['TOUCH', 'Drag the left thumbstick to walk/turn, tap HACK when facing a terminal, and tap \u25AE\u25AE to pause.'],
            ['INTERACT', 'Face an unhacked terminal and press E (or tap HACK) to launch a random terminal mini-game.'],
            ['BUILD', 'Space = place wall  |  Shift = remove wall (keyboard only; border and terminal tiles cannot be edited).'],
            ['PAUSE', 'Escape (or \u25AE\u25AE on touch) to pause / resume the game and run timer.'],
            ['TERMINALS', 'Press Q (or click QUIT) to exit an open terminal at any time and re-engage to try again.'],
            ['MINIMAP', 'Top-left radar shows walls, terminals, your position, and facing direction.']
        ]
    };

    /**
     * Turns a raw game id (e.g. 'data-extraction') into a readable fallback title
     * when a registered game does not provide a help.title.
     * @param {string} id
     * @returns {string}
     */
    function formatFallbackTitle(id) {
        return String(id)
            .replace(/[-_]+/g, ' ')
            .replace(/\b\w/g, function(ch) { return ch.toUpperCase(); });
    }

    /**
     * Collects the main 3D facility mode followed by every mini-game currently
     * registered in window.TerminalGames, numbered 1..N.
     * @returns {Array<{ number: number, id: string, title: string, summary: string, entries: Array<[string, string]> }>}
     */
    function getGameModes() {
        const modes = [
            {
                number: 1,
                id: MAIN_GAME_MODE.id,
                title: MAIN_GAME_MODE.title,
                summary: MAIN_GAME_MODE.summary,
                entries: MAIN_GAME_MODE.entries
            }
        ];

        const registry = window.TerminalGames;
        let registered = [];
        if (registry && typeof registry.list === 'function') {
            registered = registry.list();
        } else if (registry && registry._registry) {
            registered = Object.keys(registry._registry).map(function(id) {
                return { id: id, game: registry._registry[id] };
            });
        }

        registered.forEach(function(item) {
            const meta = (item.game && item.game.help) ? item.game.help : {};
            const title = meta.title || formatFallbackTitle(item.id);
            const summary = meta.summary || 'Terminal mini-game.';
            const entries = Array.isArray(meta.entries) && meta.entries.length
                ? meta.entries
                : [['INFO', 'No detailed instructions registered for "' + item.id + '" yet.']];

            modes.push({
                number: modes.length + 1,
                id: item.id,
                title: title,
                summary: summary,
                entries: entries
            });
        });

        return modes;
    }

    /**
     * Prints a gold bordered banner to the browser DevTools console.
     * @param {string} heading
     */
    function printBanner(heading) {
        const width = Math.max(54, heading.length + 6);
        const line = '\u2550'.repeat(width);
        console.log('%c\u2554' + line + '\u2557', 'color:#ffd700;');
        console.log('%c  ' + heading, 'color:#ffd700; font-weight:bold; font-size:14px;');
        console.log('%c\u255A' + line + '\u255D', 'color:#ffd700;');
    }

    /**
     * Prints the numbered list of all available game modes and usage instructions.
     * @param {Array} modes
     */
    function printMenu(modes) {
        printBanner('SECURE VAULT BREAKER 3D  \u2014  HELP MENU');
        console.log('%cAvailable Game Modes:', 'color:#33ff33; font-weight:bold; font-size:12px;');
        modes.forEach(function(mode) {
            console.log(
                '%c  [' + mode.number + '] %c' + mode.title + ' %c(' + mode.id + ')',
                'color:#ffd700; font-weight:bold;',
                'color:#33ff33; font-weight:bold;',
                'color:#888;'
            );
            console.log('%c      ' + mode.summary, 'color:#ccc;');
        });
        console.log('%c' + '\u2500'.repeat(56), 'color:#444;');
        console.log(
            '%cSELECT A MODE: %cType %chelp(1)%c \u2013 %chelp(' + modes.length + ')%c (or %chelp("id")%c / %chelp("all")%c).',
            'color:#ffd700; font-weight:bold;',
            'color:#ccc;',
            'color:#33ff33; font-weight:bold;', 'color:#ccc;',
            'color:#33ff33; font-weight:bold;', 'color:#ccc;',
            'color:#33ff33; font-weight:bold;', 'color:#ccc;',
            'color:#33ff33; font-weight:bold;', 'color:#ccc;'
        );
        console.log(
            '%cINTERACTIVE:   %cType %chelp.interactive()%c to open a numbered prompt where you can type bare numbers (1\u2013' + modes.length + ').',
            'color:#ffd700; font-weight:bold;',
            'color:#ccc;',
            'color:#33ff33; font-weight:bold;', 'color:#ccc;'
        );
    }

    /**
     * Prints the detailed help menu for a single game mode.
     * @param {object} mode
     * @param {number} totalCount
     * @param {boolean} [suppressFooter]
     */
    function printModeHelp(mode, totalCount, suppressFooter) {
        printBanner('[' + mode.number + '] ' + mode.title);
        console.log('%c' + mode.summary, 'color:#ffd700; font-style:italic;');
        mode.entries.forEach(function(entry) {
            const label = String(entry[0]).padEnd(11, ' ');
            console.log('%c' + label + '%c' + entry[1], 'color:#33ff33; font-weight:bold;', 'color:#ccc;');
        });
        if (!suppressFooter) {
            console.log('%c' + '\u2500'.repeat(56), 'color:#444;');
            console.log(
                '%cTIP: %cType %chelp()%c for the game list, %chelp(1)%c\u2013%chelp(' + totalCount + ')%c for another mode, or %chelp.interactive()%c.',
                'color:#ffd700; font-weight:bold;',
                'color:#ccc;',
                'color:#33ff33; font-weight:bold;', 'color:#ccc;',
                'color:#33ff33; font-weight:bold;', 'color:#ccc;',
                'color:#33ff33; font-weight:bold;', 'color:#ccc;',
                'color:#33ff33; font-weight:bold;', 'color:#ccc;'
            );
        }
    }

    /**
     * Resolves a user selection (1-based number, numeric string, game id, or partial title)
     * to a matching mode object, or null if no match exists.
     * @param {number|string} selection
     * @param {Array} modes
     * @returns {object|null}
     */
    function findMode(selection, modes) {
        if (typeof selection === 'number' && Number.isInteger(selection)) {
            return modes[selection - 1] || null;
        }
        if (typeof selection === 'string') {
            const trimmed = selection.trim();
            if (/^\d+$/.test(trimmed)) {
                const idx = parseInt(trimmed, 10);
                return modes[idx - 1] || null;
            }
            const needle = trimmed.toLowerCase();
            if (!needle) return null;
            for (let i = 0; i < modes.length; i++) {
                if (modes[i].id.toLowerCase() === needle) return modes[i];
            }
            for (let i = 0; i < modes.length; i++) {
                if (modes[i].id.toLowerCase().indexOf(needle) !== -1 ||
                    modes[i].title.toLowerCase().indexOf(needle) !== -1) {
                    return modes[i];
                }
            }
        }
        return null;
    }

    /**
     * DevTools console help command.
     * - help()            -> displays a numbered list of all available game modes.
     * - help(n)           -> displays the help menu for game mode #n (e.g. help(1), help(2)).
     * - help('id')        -> displays help by game id or name (e.g. help('siege')).
     * - help('all')       -> displays help for every game mode.
     * - help.interactive()-> opens a numbered prompt so you can type a bare number.
     * - help.modes()      -> returns the list of discovered game modes.
     * @param {number|string} [selection] - Optional menu number, game id, or 'all'.
     */
    function helpCommand(selection) {
        const modes = getGameModes();

        if (selection === undefined || selection === null || selection === '') {
            printMenu(modes);
            return;
        }

        if (typeof selection === 'string' && selection.trim().toLowerCase() === 'all') {
            modes.forEach(function(mode) {
                printModeHelp(mode, modes.length, true);
            });
            console.log(
                '%cTIP: %cType %chelp()%c to return to the numbered menu or %chelp(n)%c for one mode.',
                'color:#ffd700; font-weight:bold;',
                'color:#ccc;',
                'color:#33ff33; font-weight:bold;', 'color:#ccc;',
                'color:#33ff33; font-weight:bold;', 'color:#ccc;'
            );
            return;
        }

        const matched = findMode(selection, modes);
        if (matched) {
            printModeHelp(matched, modes.length, false);
            return;
        }

        console.log(
            '%c[HELP] Unknown game mode: "' + selection + '". Choose a number from 1 to ' + modes.length + ', a game id, or "all".',
            'color:#ff5555; font-weight:bold;'
        );
        printMenu(modes);
    }

    /**
     * Opens an interactive browser prompt listing all numbered game modes so the
     * user can type a bare number (1..N) to display that game mode's help menu in
     * the DevTools console.
     */
    helpCommand.interactive = function() {
        const modes = getGameModes();
        printMenu(modes);

        if (typeof window.prompt !== 'function') {
            console.log('%c[HELP] Interactive prompt is unavailable in this environment. Use help(1) \u2013 help(' + modes.length + ') instead.', 'color:#ffd700;');
            return;
        }

        const listLines = modes.map(function(m) {
            return m.number + '. ' + m.title + ' (' + m.id + ')';
        }).join('\n');

        let errorPrefix = '';
        while (true) {
            const message = errorPrefix +
                'SECURE VAULT BREAKER 3D \u2014 HELP MENU\n\n' +
                listLines + '\n\n' +
                'Enter a number (1\u2013' + modes.length + '), a game name, or "all" (Cancel to exit):';
            const input = window.prompt(message);
            if (input === null) {
                console.log('%c[HELP] Interactive help closed.', 'color:#888;');
                return;
            }
            const trimmed = input.trim();
            if (!trimmed || /^(q|quit|exit)$/i.test(trimmed)) {
                console.log('%c[HELP] Interactive help closed.', 'color:#888;');
                return;
            }
            if (trimmed.toLowerCase() === 'all') {
                helpCommand('all');
                return;
            }
            const matched = findMode(trimmed, modes);
            if (matched) {
                printModeHelp(matched, modes.length, false);
                return;
            }
            errorPrefix = 'Invalid choice "' + trimmed + '". Please enter 1\u2013' + modes.length + ' or "all".\n\n';
        }
    };

    /**
     * Returns a plain summary array of all currently available game modes.
     * @returns {Array<{ number: number, id: string, title: string, summary: string }>}
     */
    helpCommand.modes = function() {
        return getGameModes().map(function(m) {
            return { number: m.number, id: m.id, title: m.title, summary: m.summary };
        });
    };

    window.help = helpCommand;

    /**
     * Appends one plain-text line to the in-terminal log area with consistent styling.
     * @param {HTMLElement} logArea
     * @param {string} text
     * @param {string} [color]
     * @param {boolean} [bold]
     * @param {boolean} [spaced]
     */
    function appendLogLine(logArea, text, color, bold, spaced) {
        const div = document.createElement('div');
        div.className = 'log-entry';
        div.style.color = color || '#ffd700';
        if (bold) div.style.fontWeight = 'bold';
        if (spaced) div.style.marginTop = '10px';
        div.textContent = text;
        logArea.appendChild(div);
    }

    /**
     * Appends formatted game instructions to the in-terminal log area.
     * Displays the main facility controls plus all registered terminal mini-games
     * (or a single game mode when gameId is provided).
     * Called when the player types "help" into the terminal guess input.
     * @param {HTMLElement} logArea - The log area element inside the terminal overlay.
     * @param {string} [gameId] - Optional mode id to filter to a single game mode.
     */
    function showInGameHelp(logArea, gameId) {
        if (!logArea) return;
        const modes = getGameModes();
        const toShow = gameId
            ? modes.filter(function(m) { return m.id === gameId; })
            : modes;

        appendLogLine(logArea, '[HELP] ==== GAME MODES & INSTRUCTIONS ====', '#ffd700', true, true);
        toShow.forEach(function(mode) {
            appendLogLine(logArea, '[HELP] [' + mode.number + '] ' + mode.title, '#33ff33', true, true);
            mode.entries.forEach(function(entry) {
                appendLogLine(logArea, '[HELP] ' + entry[0] + ': ' + entry[1], '#ffd700', false, false);
            });
        });
        appendLogLine(
            logArea,
            '[HELP] DevTools Console: Open DevTools and type help() for an interactive numbered menu (help(1)\u2013help(' + modes.length + ') or help.interactive()).',
            '#33ff33',
            false,
            true
        );

        logArea.scrollTop = logArea.scrollHeight;
        const guessInput = document.getElementById('guessInput');
        const isTouch = !!(window.TouchControls && TouchControls.isTouch());
        if (guessInput && !isTouch) guessInput.focus();
    }

    window.showInGameHelp = showInGameHelp;

    console.log(
        '%c[VAULT BREAKER] Type %chelp()%c in the console for the numbered game help menu (or %chelp.interactive()%c).',
        'color:#ffd700;',
        'color:#33ff33; font-weight:bold;',
        'color:#ffd700;',
        'color:#33ff33; font-weight:bold;',
        'color:#ffd700;'
    );
})();
