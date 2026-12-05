/**
 * Secure Vault Breaker 3D — Reusable Start Screen
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

/**
 * Reusable start screen. A game builds one from a plain config object and shows it
 * over the game, so every game opens with the same instructions overlay and only
 * the text changes. It looks like the terminal overlay (it reuses the .widget-container
 * and .btn classes from game.css) and injects its own styles, so there is no
 * stylesheet to link. Load this script, then:
 *
 *   const startScreen = StartScreen.create({
 *       title: 'MY GAME',
 *       tagline: 'One line pitch.',
 *       sections: [
 *           { heading: 'CONTROLS', items: [['Arrows', 'Move'], 'A plain line of text'] },
 *           { heading: 'MODES', intro: 'Optional paragraph.', stacked: true, items: [['EASY', 'Long text ...']] }
 *       ],
 *       notice: 'This game is timed. The clock starts when you press START.',
 *       buttonLabel: 'START',
 *       onStart: function() { beginTheRun(); }
 *   });
 *   startScreen.show();
 *
 * Config:
 *   title       - heading of the screen.            tagline     - one line under the heading.
 *   sections    - instruction blocks, in order:
 *       heading - section title.                    intro   - paragraph under the title.
 *       items   - lines of text; a [label, text] pair is drawn as a highlighted label
 *                 beside its text (or above it when the section is stacked).
 *       stacked - put each label above its text, for long descriptions.
 *   notice      - highlighted note pinned above the button (e.g. how the clock works).
 *   extras      - DOM elements (e.g. a settings picker) pinned in the footer between the notice
 *                 and the button; empty (null) entries are skipped. Build fresh elements for
 *                 each create() call.
 *   buttonLabel - text of the start button (default 'START').
 *   onStart     - called once the player presses the button, after the screen has closed.
 *   id          - element id of the overlay (default 'start-screen').
 *   container   - element the overlay is added to (default document.body).
 *
 * All text is inserted as plain text, never as HTML. The controller returned by
 * create() has show(), hide(), isVisible() and the overlay element.
 */
(function() {
    const STYLE_ID = 'game-start-screen-styles';
    const DEFAULT_ID = 'start-screen';
    const DEFAULT_BUTTON_LABEL = 'START';

    // Same palette as the terminal overlay: green panel, gold for warnings and highlights.
    const STYLES = [
        '.start-screen{position:absolute;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.85);' +
            'display:none;justify-content:center;align-items:center;z-index:25;outline:none}',
        '.start-screen .widget-container{box-sizing:border-box;width:680px;max-width:94vw;max-height:92vh;' +
            'display:flex;flex-direction:column}',
        '.start-screen .widget-container h2{flex:none}',
        '.ss-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding-right:8px;font-size:0.9em;line-height:1.4;color:#ccc}',
        '.ss-tagline{margin:0 0 14px;color:#ffd700;text-align:center}',
        '.ss-section{margin:0 0 14px}',
        '.ss-heading{margin:0 0 6px;padding-bottom:4px;border-bottom:1px dashed #225522;color:#33ff33;' +
            'font-size:1em;letter-spacing:2px}',
        '.ss-intro{margin:0 0 6px}',
        '.ss-list{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px}',
        '.ss-plain{grid-column:1 / -1}',
        '.ss-label{color:#33ff33;font-weight:bold}',
        '.ss-stacked{grid-template-columns:1fr}',
        '.ss-stacked .ss-label{margin-top:6px}',
        '.ss-footer{flex:none;margin-top:14px;text-align:center}',
        '.ss-notice{margin:0 0 14px;padding:10px 12px;border:1px solid #ffd700;background:#1a1500;' +
            'color:#ffd700;font-size:0.9em;line-height:1.4}',
        '.ss-start{padding:12px 40px;font-size:1.1em;letter-spacing:2px}',
        // Short windows: tighten the pinned footer so the instructions keep room to scroll.
        '@media (max-height:640px){.start-screen .widget-container{padding:12px}' +
            '.start-screen .widget-container h2{font-size:1.2em;margin-bottom:8px;padding-bottom:6px}' +
            '.ss-footer{margin-top:8px}.ss-notice{margin-bottom:8px;padding:6px 10px;font-size:0.8em}' +
            '.ss-start{padding:8px 32px}}'
    ].join('\n');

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
     * Builds one instruction block: an optional heading and intro paragraph followed
     * by its items. A [label, text] item becomes a highlighted label with its text;
     * any other item is a plain line spanning the full width.
     * @param {{ heading: string, intro: string, items: Array, stacked: boolean }} section
     * @returns {HTMLElement}
     */
    function buildSection(section) {
        const block = el('div', 'ss-section');
        if (section.heading) block.appendChild(el('h3', 'ss-heading', section.heading));
        if (section.intro) block.appendChild(el('p', 'ss-intro', section.intro));
        if (section.items && section.items.length) {
            const list = el('div', 'ss-list' + (section.stacked ? ' ss-stacked' : ''));
            section.items.forEach(function(item) {
                if (Array.isArray(item)) {
                    list.appendChild(el('span', 'ss-label', item[0]));
                    list.appendChild(el('span', 'ss-text', item[1]));
                } else {
                    list.appendChild(el('span', 'ss-plain', item));
                }
            });
            block.appendChild(list);
        }
        return block;
    }

    /**
     * Builds the overlay: a heading, the scrolling instructions, and a footer that
     * stays pinned with the notice and the start button.
     * @param {object} config - The config passed to StartScreen.create().
     * @param {string} id - Element id for the overlay.
     * @returns {HTMLElement} The overlay, not yet attached to the page.
     */
    function buildOverlay(config, id) {
        const overlay = el('div', 'start-screen');
        overlay.id = id;
        overlay.tabIndex = -1;
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', id + '-title');

        const panel = el('div', 'widget-container');
        const title = el('h2', '', config.title || '');
        title.id = id + '-title';
        panel.appendChild(title);

        const body = el('div', 'ss-body');
        if (config.tagline) body.appendChild(el('p', 'ss-tagline', config.tagline));
        (config.sections || []).forEach(function(section) {
            body.appendChild(buildSection(section));
        });
        panel.appendChild(body);

        const footer = el('div', 'ss-footer');
        if (config.notice) footer.appendChild(el('div', 'ss-notice', config.notice));
        (config.extras || []).filter(Boolean).forEach(function(node) { footer.appendChild(node); });
        footer.appendChild(el('button', 'btn ss-start', config.buttonLabel || DEFAULT_BUTTON_LABEL));
        panel.appendChild(footer);

        overlay.appendChild(panel);
        return overlay;
    }

    /**
     * Builds a start screen from the config, adds it to the page (hidden), and
     * returns its controller. The button, and Enter anywhere on the screen, closes
     * the screen and then calls config.onStart once.
     * @param {object} config - See the config reference at the top of this file.
     * @returns {{ show: function, hide: function, isVisible: function, element: HTMLElement }}
     */
    function create(config) {
        config = config || {};
        injectStyles();

        const overlay = buildOverlay(config, config.id || DEFAULT_ID);
        const button = overlay.querySelector('.ss-start');
        const body = overlay.querySelector('.ss-body');
        let visible = false;

        function show() {
            overlay.style.display = 'flex';
            visible = true;
            body.scrollTop = 0;
            button.focus();
        }

        function hide() {
            overlay.style.display = 'none';
            visible = false;
        }

        function start() {
            if (!visible) return;
            hide();
            if (typeof config.onStart === 'function') config.onStart();
        }

        button.addEventListener('click', start);
        // Enter works wherever focus is on the screen, except on another button (an extras
        // picker), where it must press that button. Space already clicks the focused button.
        overlay.addEventListener('keydown', function(e) {
            if (e.code === 'Enter' || e.code === 'NumpadEnter') {
                if (e.target !== button && e.target.tagName === 'BUTTON') return;
                e.preventDefault();
                e.stopPropagation();
                start();
            }
        });

        (config.container || document.body).appendChild(overlay);

        return {
            show: show,
            hide: hide,
            isVisible: function() { return visible; },
            element: overlay
        };
    }

    window.StartScreen = { create: create };
})();
