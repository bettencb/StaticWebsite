/**
 * Secure Vault Breaker 3D — Codebreaker Terminal Game
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

(function() {
    let attemptsLeft = 10;
    let isGameOver = false;
    let _currentTerminal = null;
    let _onComplete = null;

    // Keys of the touch number pad, in grid order.
    const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', '\u232B'];
    const KEY_BACKSPACE = '\u232B';
    const KEY_CLEAR = 'CLR';

    /**
     * True while the player is on touch controls. Then the guess input is not focused
     * by script, so the phone's on-screen keyboard stays down and the number pad is used.
     * @returns {boolean}
     */
    function isTouchPlay() {
        return !!(window.TouchControls && TouchControls.isTouch());
    }

    /**
     * Applies one number pad press to the guess input: a digit (up to the 4-digit limit),
     * CLR to empty it, or backspace to remove the last digit.
     * @param {string} key - One of KEYPAD_KEYS.
     */
    function pressKeypad(key) {
        const input = document.getElementById('guessInput');
        if (isGameOver || !input) return;
        if (key === KEY_BACKSPACE) input.value = input.value.slice(0, -1);
        else if (key === KEY_CLEAR) input.value = '';
        else if (input.value.length < 4) input.value += key;
    }

    /**
     * Builds the number pad shown beside the log in touch mode. The slot it goes in
     * (#term-side) is only displayed by CSS while touch controls are in use.
     * @returns {HTMLElement}
     */
    function buildKeypad() {
        const pad = document.createElement('div');
        pad.className = 'cb-keypad';
        pad.setAttribute('role', 'group');
        pad.setAttribute('aria-label', 'Number pad');
        KEYPAD_KEYS.forEach(function(key) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn cb-key';
            button.textContent = key;
            if (key === KEY_BACKSPACE) button.setAttribute('aria-label', 'Backspace');
            if (key === KEY_CLEAR) button.setAttribute('aria-label', 'Clear');
            button.addEventListener('click', function() { pressKeypad(key); });
            pad.appendChild(button);
        });
        return pad;
    }

    function disableKeypad() {
        document.querySelectorAll('.cb-key').forEach(function(button) { button.disabled = true; });
    }

    /**
     * Initialises the codebreaker game for a given terminal. Resets attempt
     * count and game-over flag, writes the dashboard and input UI into the
     * terminal overlay, adds the number pad beside the log for touch play,
     * and focuses the guess input (except on touch, where that would raise
     * the on-screen keyboard).
     * @param {{ code: number[], hacked: boolean }} terminalObj - The terminal being hacked.
     * @param {function(HTMLElement): void} onComplete - Called with the log area element
     *   when the player cracks the code successfully.
     */
    function setupCodebreaker(terminalObj, onComplete) {
        _currentTerminal = terminalObj;
        _onComplete = onComplete;
        attemptsLeft = 10;
        isGameOver = false;

        document.getElementById('term-title').innerText = '\u{1F512} SECURE VAULT BREAKER';
        document.getElementById('term-dashboard').innerHTML =
            '<div><strong>Status:</strong> <span id="term-status">\u{1F7E2} Online - Awaiting Input</span></div>' +
            '<div><strong>Target:</strong> 4-Digit Sequence</div>' +
            '<div><strong>Valid Characters:</strong> Digits 0 through 9</div>' +
            '<div><strong>Firewall Limit:</strong> <span id="term-attempts">10</span> Attempts Remaining</div>';
        // inputmode="none" keeps the on-screen keyboard down on touch, where the number pad is used.
        document.getElementById('term-input-area').innerHTML =
            '<input type="text" id="guessInput" maxlength="4" placeholder="____" autocomplete="off"' +
                (isTouchPlay() ? ' inputmode="none"' : '') + '>' +
            '<button class="btn" id="submitBtn" onclick="submitCodebreaker()">HACK</button>' +
            '<button class="btn btn-exit" onclick="closeTerminal()">QUIT [Q]</button>';
        document.getElementById('logArea').innerHTML =
            '<div class="log-entry">[SYS] Terminal connection established.</div>' +
            '<div class="log-entry">[SYS] Target encrypted. Digits 0-9 required.</div>' +
            '<div class="log-entry">[SYS] Awaiting input...</div>';
        document.getElementById('term-side').appendChild(buildKeypad());
        if (!isTouchPlay()) setTimeout(function() { document.getElementById('guessInput').focus(); }, 50);
    }

    /**
     * Global handler called by the HACK button and the Enter key. Reads the
     * current value of the guess input, validates it, runs Wordle-style
     * positional feedback (🟢 exact / 🟡 wrong place / 🔴 wrong), and either
     * calls onComplete on a perfect match or reports lockout at 0 attempts.
     * Typing "help" instead of a code displays in-terminal instructions.
     */
    window.submitCodebreaker = function() {
        if (isGameOver || !_currentTerminal) return;

        const guessStr = document.getElementById('guessInput').value;
        const logArea = document.getElementById('logArea');

        if (guessStr.trim().toLowerCase() === 'help') {
            document.getElementById('guessInput').value = '';
            showInGameHelp(logArea);
            return;
        }

        if (guessStr.length !== 4) {
            logArea.innerHTML += '<div class="log-entry" style="color:#ff3333;">[ERR] SEQUENCE MUST BE EXACTLY 4 DIGITS LONG.</div>';
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }
        if (!/^[0-9]{4}$/.test(guessStr)) {
            logArea.innerHTML += '<div class="log-entry" style="color:#ff3333;">[ERR] INVALID CHARACTERS DETECTED. USE 0-9 ONLY.</div>';
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        const guessArr = guessStr.split('').map(Number);
        attemptsLeft--;
        document.getElementById('term-attempts').innerText = attemptsLeft;

        let targetCopy = _currentTerminal.code.slice();
        let guessCopy = guessArr.slice();
        let feedback = ['\u{1F534}', '\u{1F534}', '\u{1F534}', '\u{1F534}'];

        for (let i = 0; i < 4; i++) {
            if (guessCopy[i] === targetCopy[i]) {
                feedback[i] = '\u{1F7E2}';
                targetCopy[i] = null;
                guessCopy[i] = null;
            }
        }
        for (let i = 0; i < 4; i++) {
            if (guessCopy[i] !== null) {
                let matchIndex = targetCopy.indexOf(guessCopy[i]);
                if (matchIndex > -1) {
                    feedback[i] = '\u{1F7E1}';
                    targetCopy[matchIndex] = null;
                }
            }
        }

        const attemptNum = 10 - attemptsLeft;
        const attemptFormat = attemptNum.toString().padStart(2, '0');
        logArea.innerHTML += '<div class="log-entry">* <strong>Attempt ' + attemptFormat + ':</strong> <code>' + guessArr.join(' ') + '</code> &rarr; ' + feedback.join(' ') + '</div>';
        document.getElementById('guessInput').value = '';

        if (feedback.every(function(f) { return f === '\u{1F7E2}'; })) {
            isGameOver = true;
            document.getElementById('term-status').innerText = '\u{1F7E2} SYSTEM BYPASSED';
            document.getElementById('guessInput').disabled = true;
            document.getElementById('submitBtn').disabled = true;
            disableKeypad();
            logArea.innerHTML +=
                '<div class="log-entry" style="color:#33ff33; font-weight:bold; margin-top:15px;">[SUCCESS] Perfect match detected.</div>' +
                '<div class="log-entry">[SUCCESS] Decryption successful. Terminal unlocked.</div>';
            _onComplete(logArea);
        } else if (attemptsLeft === 0) {
            isGameOver = true;
            document.getElementById('term-status').innerText = '\u{1F534} ACCESS DENIED';
            document.getElementById('term-status').style.color = '#ff3333';
            document.getElementById('guessInput').disabled = true;
            document.getElementById('submitBtn').disabled = true;
            disableKeypad();
            logArea.innerHTML +=
                '<div class="log-entry" style="color:#ff3333; margin-top:15px; font-weight:bold;">[CRITICAL] Maximum firewall attempts reached.</div>' +
                '<div class="log-entry" style="color:#ff3333;">[CRITICAL] Correct sequence was: <strong>' + _currentTerminal.code.join('') + '</strong></div>' +
                '<div class="log-entry" style="color:#ff3333;">[CRITICAL] Terminal locked. Exit and re-engage to try again.</div>';
        }

        logArea.scrollTop = logArea.scrollHeight;
        if (!isGameOver && !isTouchPlay()) document.getElementById('guessInput').focus();
    };

    TerminalGames.register('codebreaker', {
        setup: setupCodebreaker,
        /**
         * Handles keypresses while the codebreaker terminal is open.
         * Submits the current guess when Enter is pressed.
         * @param {string} code - KeyboardEvent.code value.
         * @param {KeyboardEvent} event - The original keyboard event.
         */
        handleKey: function(code, event) {
            if (code === 'Enter') submitCodebreaker();
        },
        help: {
            title: '\u{1F512} Codebreaker',
            summary: 'Crack a hidden 4-digit security code (0\u20139) within 10 attempts.',
            entries: [
                ['OBJECTIVE', 'Deduce the terminal\'s secret 4-digit code (digits 0\u20139; digits may repeat) before attempts run out.'],
                ['CONTROLS', 'Type 4 digits and press Enter or click HACK. On touch, tap digits on the number pad (CLR = clear, \u232B = delete).'],
                ['FEEDBACK', '\u{1F7E2} right digit & position  |  \u{1F7E1} right digit, wrong place  |  \u{1F534} digit not in code'],
                ['LIMITS', '10 attempts per terminal. Running out locks the terminal until you quit (Q) and re-engage.'],
                ['IN-GAME', 'Type "help" into the guess box and press HACK for quick tips inside the terminal log.'],
                ['QUIT', 'Press Q (or click QUIT) at any time to leave the terminal.']
            ]
        }
    });
})();
