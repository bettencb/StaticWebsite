/**
 * Secure Vault Breaker 3D — Reusable Touch Controls
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

/**
 * Touch controls for a game that is played with the keyboard. It does two jobs:
 *
 * 1. Works out whether the player is using touch or a keyboard. It starts from what the
 *    device reports ((pointer: coarse), with navigator.maxTouchPoints as a fallback) and then
 *    follows the player: a touch switches to touch mode, a mouse click or a physical game key
 *    switches to keyboard mode, so touch laptops and tablets with keyboards work both ways.
 *    Add ?controls=touch or ?controls=keyboard to the page address to force one mode.
 *    The mode is mirrored as a "touch-mode" class on <html>, so a page can restyle itself with CSS.
 *
 * 2. Draws an on-screen thumbstick, an action button and a pause button, and turns them into
 *    the same keydown / keyup events a keyboard would send. The game keeps its one keyboard
 *    code path and needs no touch-specific logic. Load this script, then:
 *
 *      const touch = TouchControls.create({
 *          isActive: function() { return gameState === 'EXPLORING'; },
 *          canInteract: function() { return facingTerminal(); },
 *          interactLabel: 'HACK'
 *      });
 *      // once per frame:
 *      touch.update();
 *      // react to the mode changing (resize the view, swap help text ...):
 *      TouchControls.onModeChange(function(mode) { ... });
 *
 * Config:
 *   isActive      - returns true while the controls should be on screen (default: always).
 *                   When it turns false every held key is released.
 *   canInteract   - returns true while the action is available; the action button lights up.
 *   interactLabel - text of the action button (default 'ACT').
 *   showPause     - show the pause button (default true).
 *   keys          - key codes the controls send: { up, down, left, right, interact, pause },
 *                   defaulting to ArrowUp, ArrowDown, ArrowLeft, ArrowRight, KeyE and Escape.
 *   container     - element the controls are added to (default document.body).
 *
 * The thumbstick is floating: it appears under the thumb anywhere in the lower-left area.
 * Up and down hold the up / down keys, left and right hold the left / right keys. Each control
 * tracks its own pointer, so the player can walk and press the action button together.
 *
 * The controls are only visible in touch mode. They inject their own styles, so there is no
 * stylesheet to link. The controller returned by create() has update(), release() and the
 * root element. TouchControls also has mode(), isTouch() and onModeChange(fn).
 */
(function() {
    const STYLE_ID = 'game-touch-controls-styles';
    const MODE_CLASS = 'touch-mode';
    const MODE_TOUCH = 'touch';
    const MODE_KEYBOARD = 'keyboard';

    // A push shorter than this fraction of the stick's travel is ignored. Turning needs a
    // firmer push than walking, so walking in a straight line does not drift sideways.
    const WALK_DEADZONE = 0.25;
    const TURN_DEADZONE = 0.4;

    const DEFAULT_KEYS = {
        up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
        interact: 'KeyE', pause: 'Escape'
    };

    // Physical keys that prove a keyboard is in use. Soft keyboards report no key code.
    const KEYBOARD_HINT_KEYS = new Set([
        'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ', 'KeyW',
        'Space', 'ShiftLeft', 'ShiftRight', 'Escape', 'Tab'
    ]);

    const STYLES = [
        '.tc-root{display:none;position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:6;' +
            '--tc-size:clamp(120px,34vmin,170px);' +
            '-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}',
        '.touch-mode .tc-root.tc-active{display:block}',
        // Large invisible area that catches the thumb, so the stick needs no precise aim.
        '.tc-zone{position:absolute;left:0;bottom:0;width:55%;height:calc(var(--tc-size) * 2 + 48px);' +
            'pointer-events:auto;touch-action:none}',
        '.tc-base{position:absolute;left:calc(16px + env(safe-area-inset-left,0px));' +
            'bottom:calc(22px + env(safe-area-inset-bottom,0px));width:var(--tc-size);height:var(--tc-size);' +
            'box-sizing:border-box;border-radius:50%;border:2px solid rgba(51,255,51,0.55);background:rgba(0,0,0,0.35);' +
            'box-shadow:0 0 14px rgba(51,255,51,0.25);pointer-events:none;opacity:0.7}',
        '.tc-base.tc-live{opacity:1}',
        '.tc-arrow{position:absolute;width:0;height:0;border-style:solid;border-color:transparent;opacity:0.8}',
        '.tc-a-up{top:8px;left:50%;margin-left:-8px;border-width:0 8px 12px 8px;border-bottom-color:#33ff33}',
        '.tc-a-down{bottom:8px;left:50%;margin-left:-8px;border-width:12px 8px 0 8px;border-top-color:#33ff33}',
        '.tc-a-left{left:8px;top:50%;margin-top:-8px;border-width:8px 12px 8px 0;border-right-color:#33ff33}',
        '.tc-a-right{right:8px;top:50%;margin-top:-8px;border-width:8px 0 8px 12px;border-left-color:#33ff33}',
        '.tc-knob{position:absolute;left:50%;top:50%;width:calc(var(--tc-size) * 0.42);height:calc(var(--tc-size) * 0.42);' +
            'margin:calc(var(--tc-size) * -0.21) 0 0 calc(var(--tc-size) * -0.21);border-radius:50%;' +
            'background:rgba(51,255,51,0.45);border:2px solid #33ff33;box-sizing:border-box;' +
            'box-shadow:0 0 12px rgba(51,255,51,0.5)}',
        '.tc-btn{position:absolute;pointer-events:auto;touch-action:none;-webkit-appearance:none;appearance:none;' +
            'display:flex;align-items:center;justify-content:center;padding:0;border-radius:50%;' +
            'border:2px solid #33ff33;background:rgba(0,0,0,0.45);color:#33ff33;' +
            "font:bold 1em 'Courier New',Courier,monospace;letter-spacing:1px;opacity:0.55;cursor:pointer}",
        '.tc-btn.tc-pressed{transform:scale(0.92)}',
        '.tc-interact{right:calc(18px + env(safe-area-inset-right,0px));bottom:calc(34px + env(safe-area-inset-bottom,0px));' +
            'width:calc(var(--tc-size) * 0.78);height:calc(var(--tc-size) * 0.78);font-size:1.1em}',
        // Lit up only while the action is available, so the player knows when to tap it.
        '.tc-interact.tc-ready{opacity:1;background:#33ff33;color:#000;box-shadow:0 0 22px rgba(51,255,51,0.8);' +
            'animation:tc-pulse 1s ease-in-out infinite}',
        '.tc-pause{top:calc(var(--tc-pause-top,44px) + env(safe-area-inset-top,0px));' +
            'right:calc(12px + env(safe-area-inset-right,0px));width:44px;height:44px;font-size:14px;letter-spacing:-2px;opacity:0.75}',
        '@keyframes tc-pulse{50%{box-shadow:0 0 34px rgba(51,255,51,1)}}',
        '@media (prefers-reduced-motion:reduce){.tc-interact.tc-ready{animation:none}}'
    ].join('\n');

    const listeners = [];
    const override = queryOverride();
    let mode = override || guessMode();

    /**
     * Reads ?controls=touch|keyboard from the page address.
     * @returns {string|null} The forced mode, or null when none is requested.
     */
    function queryOverride() {
        const value = new URLSearchParams(window.location.search).get('controls');
        return (value === MODE_TOUCH || value === MODE_KEYBOARD) ? value : null;
    }

    /**
     * Best first guess from the device. A coarse primary pointer (a finger) means touch;
     * a device with a fine pointer anywhere (mouse, trackpad) means keyboard. Without media
     * query support, falls back to counting touch points.
     * @returns {string} 'touch' or 'keyboard'.
     */
    function guessMode() {
        if (window.matchMedia) {
            if (window.matchMedia('(pointer: coarse)').matches) return MODE_TOUCH;
            if (window.matchMedia('(any-pointer: fine)').matches) return MODE_KEYBOARD;
        }
        return navigator.maxTouchPoints > 0 ? MODE_TOUCH : MODE_KEYBOARD;
    }

    function applyModeClass() {
        document.documentElement.classList.toggle(MODE_CLASS, mode === MODE_TOUCH);
    }

    /**
     * Switches the input mode, updates the page class and tells every listener.
     * @param {string} next - 'touch' or 'keyboard'.
     */
    function setMode(next) {
        if (next === mode) return;
        mode = next;
        applyModeClass();
        listeners.slice().forEach(function(fn) { fn(mode); });
    }

    // Follow the player between touch and keyboard, unless the address forced a mode.
    // Synthetic key events (sent by the controls below) are not trusted and never count.
    if (!override) {
        document.addEventListener('pointerdown', function(e) {
            if (e.pointerType === 'touch') setMode(MODE_TOUCH);
            else if (e.pointerType === 'mouse') setMode(MODE_KEYBOARD);
        }, true);
        document.addEventListener('keydown', function(e) {
            if (e.isTrusted && KEYBOARD_HINT_KEYS.has(e.code)) setMode(MODE_KEYBOARD);
        }, true);
    }
    applyModeClass();

    function injectStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = STYLES;
        // First in <head>, so any page stylesheet can still override the shared look.
        document.head.insertBefore(style, document.head.firstChild);
    }

    /**
     * Creates an element, optionally with a class name and plain text content.
     * @param {string} tag - Element name.
     * @param {string} [className] - Class attribute.
     * @param {string} [text] - Text content (never parsed as HTML).
     * @returns {HTMLElement}
     */
    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    /**
     * Converts a key code to the KeyboardEvent.key value a real press would carry.
     * @param {string} code - e.g. 'KeyE', 'ArrowUp'.
     * @returns {string}
     */
    function keyFor(code) {
        if (code.indexOf('Key') === 0) return code.slice(3).toLowerCase();
        if (code.indexOf('Digit') === 0) return code.slice(5);
        if (code === 'Space') return ' ';
        return code;
    }

    function fire(type, code) {
        document.dispatchEvent(new KeyboardEvent(type, { code: code, key: keyFor(code), bubbles: true, cancelable: true }));
    }

    /**
     * Builds the controls and adds them to the page, hidden until touch mode is on and
     * config.isActive() allows it.
     * @param {object} config - See the config reference at the top of this file.
     * @returns {{ update: function, release: function, element: HTMLElement }}
     */
    function create(config) {
        config = config || {};
        injectStyles();

        const keys = Object.assign({}, DEFAULT_KEYS, config.keys);
        const root = el('div', 'tc-root');
        const zone = el('div', 'tc-zone');
        const base = el('div', 'tc-base');
        ['up', 'down', 'left', 'right'].forEach(function(dir) {
            base.appendChild(el('span', 'tc-arrow tc-a-' + dir));
        });
        const knob = el('div', 'tc-knob');
        base.appendChild(knob);
        zone.appendChild(base);
        root.appendChild(zone);

        const label = config.interactLabel || 'ACT';
        const interactButton = el('button', 'tc-btn tc-interact', label);
        interactButton.type = 'button';
        interactButton.setAttribute('aria-label', label);
        root.appendChild(interactButton);

        if (config.showPause !== false) {
            const pauseButton = el('button', 'tc-btn tc-pause', '\u25AE\u25AE');
            pauseButton.type = 'button';
            pauseButton.setAttribute('aria-label', 'Pause');
            root.appendChild(pauseButton);
            bindButton(pauseButton, function() { tap(keys.pause); });
        }
        bindButton(interactButton, function() { tap(keys.interact); });

        // Never show the long-press menu on the controls.
        root.addEventListener('contextmenu', function(e) { e.preventDefault(); });

        const held = {};
        let stickPointer = null;
        let center = { x: 0, y: 0 };
        let travel = 1;
        let active = false;
        let ready = false;

        function hold(code, down) {
            if (!!held[code] === down) return;
            held[code] = down;
            fire(down ? 'keydown' : 'keyup', code);
        }

        function tap(code) {
            fire('keydown', code);
            fire('keyup', code);
        }

        /**
         * Runs the action when the button is tapped. It fires on click, after the finger lifts,
         * not on pointer down: the action usually opens an overlay, and one that appeared under
         * the finger would receive the tap's click and trigger whatever is beneath it.
         * Pointer down only shows the pressed look.
         */
        function bindButton(button, onPress) {
            button.addEventListener('pointerdown', function(e) {
                e.preventDefault();
                button.classList.add('tc-pressed');
            });
            ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(type) {
                button.addEventListener(type, function() { button.classList.remove('tc-pressed'); });
            });
            button.addEventListener('click', function() {
                button.blur();
                onPress();
            });
        }

        /**
         * Moves the stick base under the thumb (kept inside the zone) and records its centre.
         */
        function placeBase(e) {
            const rect = zone.getBoundingClientRect();
            const radius = base.offsetWidth / 2;
            const x = Math.min(Math.max(e.clientX - rect.left, radius), rect.width - radius);
            const y = Math.min(Math.max(e.clientY - rect.top, radius), rect.height - radius);
            base.style.left = (x - radius) + 'px';
            base.style.top = (y - radius) + 'px';
            base.style.bottom = 'auto';
            base.classList.add('tc-live');
            center = { x: rect.left + x, y: rect.top + y };
            travel = Math.max(radius - knob.offsetWidth / 2, 1);
        }

        /**
         * Slides the knob toward the thumb (limited to the stick's travel) and holds
         * or releases the direction keys to match.
         */
        function moveKnob(e) {
            let dx = e.clientX - center.x;
            let dy = e.clientY - center.y;
            const length = Math.hypot(dx, dy);
            if (length > travel) { dx *= travel / length; dy *= travel / length; }
            knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
            hold(keys.up, dy / travel < -WALK_DEADZONE);
            hold(keys.down, dy / travel > WALK_DEADZONE);
            hold(keys.left, dx / travel < -TURN_DEADZONE);
            hold(keys.right, dx / travel > TURN_DEADZONE);
        }

        function endStick() {
            stickPointer = null;
            knob.style.transform = '';
            base.style.left = base.style.top = base.style.bottom = '';
            base.classList.remove('tc-live');
            hold(keys.up, false);
            hold(keys.down, false);
            hold(keys.left, false);
            hold(keys.right, false);
        }

        zone.addEventListener('pointerdown', function(e) {
            if (stickPointer !== null) return;
            e.preventDefault();
            stickPointer = e.pointerId;
            zone.setPointerCapture(e.pointerId);
            placeBase(e);
            moveKnob(e);
        });
        zone.addEventListener('pointermove', function(e) {
            if (e.pointerId !== stickPointer) return;
            e.preventDefault();
            moveKnob(e);
        });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function(type) {
            zone.addEventListener(type, function(e) {
                if (e.pointerId === stickPointer) endStick();
            });
        });

        /**
         * Lets go of the stick and every held key, so nothing stays stuck down.
         */
        function release() {
            endStick();
            interactButton.classList.remove('tc-pressed');
        }

        window.addEventListener('blur', release);
        document.addEventListener('visibilitychange', function() { if (document.hidden) release(); });
        onModeChange(function(next) { if (next !== MODE_TOUCH) release(); });

        (config.container || document.body).appendChild(root);

        /**
         * Call once per frame. Shows or hides the controls as config.isActive() changes,
         * releases every key when they hide, and lights the action button while
         * config.canInteract() is true. The page is only touched when something changes.
         */
        function update() {
            const nowActive = typeof config.isActive === 'function' ? !!config.isActive() : true;
            if (nowActive !== active) {
                active = nowActive;
                root.classList.toggle('tc-active', active);
                if (!active) release();
            }
            const nowReady = active && typeof config.canInteract === 'function' && !!config.canInteract();
            if (nowReady !== ready) {
                ready = nowReady;
                interactButton.classList.toggle('tc-ready', ready);
            }
        }

        return { update: update, release: release, element: root };
    }

    function onModeChange(fn) {
        listeners.push(fn);
    }

    window.TouchControls = {
        create: create,
        mode: function() { return mode; },
        isTouch: function() { return mode === MODE_TOUCH; },
        onModeChange: onModeChange
    };
})();
