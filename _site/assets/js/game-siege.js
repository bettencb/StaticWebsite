/**
 * Secure Vault Breaker 3D — Siege of the Spire Terminal Game (v4 - Split Layout)
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

(function() {
    let sState = null;
    let _onComplete = null;
    let _layoutObserver = null;

    const STANCES = ['AGGRESSIVE', 'DEFENSIVE', 'CHARGING'];
    const UNIT_ORDER = ['knight', 'archer', 'mage'];

    /**
     * Expands the terminal container to accommodate the side-by-side layout
     * and attaches an observer to restore the original styles when closed or
     * when another game loads.
     */
    function applySplitContainerStyles() {
        const container = document.querySelector('#terminal-overlay .widget-container');
        const dash = document.getElementById('term-dashboard');
        const logArea = document.getElementById('logArea');
        const overlay = document.getElementById('terminal-overlay');

        if (container) {
            container.style.maxWidth = '860px';
            container.style.width = '92vw';
        }
        // Hide the default top dashboard and bottom logArea since we render them in the left pane
        if (dash) dash.style.display = 'none';
        if (logArea) logArea.style.display = 'none';

        if (overlay && !_layoutObserver) {
            _layoutObserver = new MutationObserver(function() {
                const isSiegeMounted = !!document.getElementById('siege-split-wrap');
                if (overlay.style.display === 'none' || !isSiegeMounted) {
                    if (container) {
                        container.style.maxWidth = '';
                        container.style.width = '';
                    }
                    if (dash) dash.style.display = '';
                    if (logArea) logArea.style.display = '';
                }
            });
            _layoutObserver.observe(overlay, { attributes: true, childList: true, subtree: true });
        }
    }

    /**
     * Initialises the 5x5 Siege of the Spire game in a centered 2-column split view:
     * Left Column: Status/Instructions, Unit Selector Cards, and Combat Log.
     * Right Column: 5x5 Tactical Grid and Movement/Action Controls.
     * @param {{ code: number[], hacked: boolean }} terminalObj - The terminal being hacked.
     * @param {function(HTMLElement): void} onComplete - Called with the log area element
     *   when both Golems are destroyed.
     */
    function setupSiege(terminalObj, onComplete) {
        _onComplete = onComplete;

        const stanceOrder = STANCES.slice().sort(function() { return Math.random() - 0.5; });

        // Generate 2 distinct random positions in rows 0..2, cols 0..4
        const g1x = Math.floor(Math.random() * 5);
        const g1y = Math.floor(Math.random() * 3);
        let g2x, g2y;
        do {
            g2x = Math.floor(Math.random() * 5);
            g2y = Math.floor(Math.random() * 3);
        } while (g2x === g1x && g2y === g1y);

        sState = {
            turn: 1,
            maxTurns: 10,
            gameOver: false,
            selectedUnit: 'knight',
            stanceOrder: stanceOrder,
            stanceIdx: 0,
            stance: stanceOrder[0],
            golems: [
                { id: 1, sym: 'G1', x: g1x, y: g1y, hp: 30, maxHp: 30, baseAtk: 8, alive: true },
                { id: 2, sym: 'G2', x: g2x, y: g2y, hp: 30, maxHp: 30, baseAtk: 8, alive: true }
            ],
            units: {
                knight: {
                    key: 'knight', hotkey: '1', name: 'Knight', sym: 'K', color: '#4da6ff',
                    x: 2, y: 3, hp: 32, maxHp: 32,
                    atkRange: 1, dmg: 14, defReduction: 0.5, alive: true,
                    desc: 'Tank (-50% DMG taken) | Range: 1 (Cardinal) | 14 DMG'
                },
                archer: {
                    key: 'archer', hotkey: '2', name: 'Archer', sym: 'A', color: '#33ff33',
                    x: 1, y: 3, hp: 18, maxHp: 18,
                    atkRange: 3, dmg: 12, defReduction: 0.0, alive: true,
                    desc: 'Long Range Sniper | Range: 3 (Manhattan) | 12 DMG'
                },
                mage: {
                    key: 'mage', hotkey: '3', name: 'Mage', sym: 'M', color: '#cc66ff',
                    x: 3, y: 3, hp: 16, maxHp: 16,
                    atkRange: 2, dmg: 18, defReduction: 0.0, alive: true,
                    desc: 'Heavy Area Blast | Range: 2 (Diagonals) | 18 DMG'
                }
            }
        };

        document.getElementById('term-title').innerText = '\u2694\uFE0F SIEGE OF THE SPIRE';

        document.getElementById('term-input-area').innerHTML =
            '<div id="siege-split-wrap" style="display:flex; flex-direction:row; gap:24px; width:100%; align-items:center; justify-content:center; flex-wrap:wrap;">' +
                // LEFT COLUMN: Instructions, Status, Unit Switcher, and Combat Log
                '<div id="siege-left-pane" style="flex:1 1 340px; max-width:420px; display:flex; flex-direction:column; gap:10px; text-align:left;">' +
                    '<div id="siege-info-box" style="background:#0a140a; border:1px solid #225522; padding:10px 12px; border-radius:4px; font-size:13px; line-height:1.45;"></div>' +
                    '<div style="background:#0a180a; border:1px solid #33ff33; padding:8px 10px; border-radius:4px; text-align:center;">' +
                        '<div style="font-size:11px; color:#ffd700; font-weight:bold; letter-spacing:0.5px; margin-bottom:6px;">' +
                            '\u{1F3AE} SWITCH HERO: KEYS [1] [2] [3] / [TAB] / CLICK BELOW' +
                        '</div>' +
                        '<div id="siege-unit-tabs" style="display:flex; flex-direction:column; gap:5px; width:100%;"></div>' +
                    '</div>' +
                    '<div id="siege-log" class="log-area" style="height:145px; overflow-y:auto; margin:0; padding:8px; background:#050805; border:1px solid #224422; font-size:12px;"></div>' +
                '</div>' +

                // RIGHT COLUMN: 5x5 Grid + D-Pad & Action Buttons
                '<div id="siege-right-pane" style="flex:0 0 auto; display:flex; flex-direction:column; gap:10px; align-items:center; justify-content:center;">' +
                    '<div class="ext-grid" id="siege-grid" style="margin:0;"></div>' +
                    '<div class="ext-controls" style="margin:2px 0;">' +
                        '<div></div>' +
                        '<button class="btn siege-ctrl" onclick="handleSiegeMove(0,-1)">\u25B2</button>' +
                        '<div></div>' +
                        '<button class="btn siege-ctrl" onclick="handleSiegeMove(-1,0)">\u25C4</button>' +
                        '<button class="btn siege-ctrl" onclick="handleSiegeMove(0,1)">\u25BC</button>' +
                        '<button class="btn siege-ctrl" onclick="handleSiegeMove(1,0)">\u25BA</button>' +
                    '</div>' +
                    '<div style="display:flex; flex-direction:column; gap:6px; width:100%; max-width:260px;">' +
                        '<button class="btn siege-ctrl" id="siege-atk-btn" onclick="handleSiegeAttack()" style="width:100%;">\u2694\uFE0F ATTACK [SPACE]</button>' +
                        '<div style="display:flex; gap:6px; width:100%;">' +
                            '<button class="btn siege-ctrl" onclick="cycleSiegeUnit()" style="flex:1; padding:6px 4px; font-size:11px;">UNIT [TAB]</button>' +
                            '<button class="btn siege-ctrl" onclick="handleSiegeWait()" style="flex:1; padding:6px 4px; font-size:11px;">WAIT [W]</button>' +
                            '<button class="btn btn-exit" onclick="closeTerminal()" style="flex:1; padding:6px 4px; font-size:11px;">QUIT [Q]</button>' +
                        '</div>' +
                    '</div>' +
                '</div>' +
            '</div>';

        applySplitContainerStyles();

        const logEl = getSiegeLog();
        logEl.innerHTML =
            '<div class="log-entry">[SYS] Two Stone Golems [G1, G2] detected! Destroy both before either reaches Row 5 (Base).</div>' +
            '<div class="log-entry" style="color:#ffd700;">[TIP] Use <strong>1/2/3</strong> to pick a hero, <strong>Arrows</strong> to move, and <strong>Space</strong> to strike.</div>' +
            '<div class="log-entry" style="color:#ffcc00;">[TURN 1] Golems enter <strong>' + sState.stance + '</strong> stance!</div>';

        renderSiegeUI();
    }

    /**
     * Returns the active log container inside the left pane.
     */
    function getSiegeLog() {
        return document.getElementById('siege-log') || document.getElementById('logArea');
    }

    /**
     * Checks whether the specified unit can hit a target cell (tx, ty).
     */
    function canUnitHit(unit, tx, ty) {
        if (!unit || !unit.alive) return false;
        const dx = Math.abs(unit.x - tx);
        const dy = Math.abs(unit.y - ty);
        if (dx === 0 && dy === 0) return false;
        if (unit.key === 'mage') {
            return Math.max(dx, dy) <= unit.atkRange;
        }
        return (dx + dy) <= unit.atkRange;
    }

    /**
     * Returns all living Golems currently inside the active unit's attack range,
     * sorted by lowest HP first.
     */
    function getTargetableGolems(unit) {
        if (!sState || !unit || !unit.alive) return [];
        return sState.golems.filter(function(g) {
            return g.alive && canUnitHit(unit, g.x, g.y);
        }).sort(function(a, b) {
            return a.hp - b.hp;
        });
    }

    /**
     * Computes the next projected tile for a given living Golem.
     */
    function getGolemNextStep(g) {
        if (!g.alive) return null;
        if (sState.stance === 'CHARGING') {
            return { x: g.x, y: Math.min(4, g.y + 2) };
        }
        let nearest = null;
        let bestDist = 999;
        UNIT_ORDER.forEach(function(k) {
            const u = sState.units[k];
            if (u.alive) {
                const d = Math.abs(g.x - u.x) + Math.abs(g.y - u.y);
                if (d < bestDist) {
                    bestDist = d;
                    nearest = u;
                }
            }
        });
        let dx = 0, dy = 1;
        if (nearest) {
            if (nearest.y > g.y) dy = 1;
            else if (nearest.x !== g.x) { dy = 0; dx = nearest.x > g.x ? 1 : -1; }
            else if (nearest.y < g.y) dy = -1;
        }
        return {
            x: Math.max(0, Math.min(4, g.x + dx)),
            y: Math.max(0, Math.min(4, g.y + dy))
        };
    }

    /**
     * Refreshes the left status pane, unit selector buttons, 5x5 tactical grid, and action buttons.
     */
    function renderSiegeUI() {
        if (!sState) return;
        const activeUnit = sState.units[sState.selectedUnit];

        let stanceInfo = '';
        if (sState.stance === 'AGGRESSIVE') stanceInfo = 'Moves 1 toward squad, +4 DMG';
        else if (sState.stance === 'DEFENSIVE') stanceInfo = 'Moves 1, Armor Up (-50% DMG)';
        else if (sState.stance === 'CHARGING') stanceInfo = 'Charges 2 spaces South!';

        const golemSummary = sState.golems.map(function(g) {
            if (!g.alive) return '<span style="color:#666;">[' + g.sym + ': DESTROYED]</span>';
            return '<span style="color:#ff4444; font-weight:bold;">[' + g.sym + ': ' + g.hp + '/' + g.maxHp + ' HP]</span>';
        }).join(' ');

        const infoBox = document.getElementById('siege-info-box');
        if (infoBox && !sState.gameOver) {
            infoBox.innerHTML =
                '<div style="margin-bottom:4px;"><strong>Status:</strong> <span id="siege-status-text" style="color:#33ff33;">\u{1F7E2} Defend Bottom Row (Base)</span></div>' +
                '<div style="margin-bottom:4px;"><strong>Turn:</strong> <span id="term-attempts" style="color:#fff; font-weight:bold;">' + sState.turn + ' / ' + sState.maxTurns + '</span> &nbsp;|&nbsp; ' + golemSummary + '</div>' +
                '<div style="margin-bottom:4px;"><strong>Golem Stance:</strong> <span style="color:#ffcc00;">' + sState.stance + ' (' + stanceInfo + ')</span></div>' +
                '<div><strong>Active Hero:</strong> <span style="color:' + activeUnit.color + '; font-weight:bold;">[' + activeUnit.sym + '] ' + activeUnit.name + '</span> &mdash; <span style="color:#ccc; font-size:12px;">' + activeUnit.desc + '</span></div>';
        }

        // Render stacked Unit Selector Buttons in Left Pane
        const tabsEl = document.getElementById('siege-unit-tabs');
        if (tabsEl) {
            tabsEl.innerHTML = '';
            UNIT_ORDER.forEach(function(k) {
                const u = sState.units[k];
                const isSelected = (sState.selectedUnit === k);
                const btn = document.createElement('button');
                btn.className = 'btn';
                btn.style.padding = '5px 10px';
                btn.style.fontSize = '12px';
                btn.style.width = '100%';
                btn.style.textAlign = 'left';
                btn.style.display = 'flex';
                btn.style.justifyContent = 'space-between';
                if (!u.alive) {
                    btn.disabled = true;
                    btn.style.opacity = '0.35';
                    btn.innerHTML = '<span>Key [' + u.hotkey + '] ' + u.name + ' [' + u.sym + ']</span><span>KO</span>';
                } else {
                    btn.style.borderColor = isSelected ? '#ffd700' : u.color;
                    btn.style.color = isSelected ? '#000' : u.color;
                    btn.style.backgroundColor = isSelected ? u.color : '#111';
                    btn.style.fontWeight = isSelected ? 'bold' : 'normal';
                    btn.style.boxShadow = isSelected ? ('0 0 8px ' + u.color) : 'none';
                    btn.innerHTML =
                        '<span>' + (isSelected ? '\u25B6 ' : '') + 'Key [' + u.hotkey + '] ' + u.name + ' [' + u.sym + ']</span>' +
                        '<span>' + u.hp + '/' + u.maxHp + ' HP | Rng:' + u.atkRange + '</span>';
                    btn.onclick = function() { selectSiegeUnit(k); };
                }
                tabsEl.appendChild(btn);
            });
        }

        // Render 5x5 Grid in Right Pane
        const gridEl = document.getElementById('siege-grid');
        if (gridEl) {
            gridEl.innerHTML = '';

            const projectedSteps = [];
            sState.golems.forEach(function(g) {
                const st = getGolemNextStep(g);
                if (st) projectedSteps.push(st);
            });

            for (let row = 0; row < 5; row++) {
                for (let col = 0; col < 5; col++) {
                    const cell = document.createElement('div');
                    cell.className = 'ext-cell';
                    cell.style.position = 'relative';

                    let golemHere = null;
                    sState.golems.forEach(function(g) {
                        if (g.alive && g.x === col && g.y === row) golemHere = g;
                    });

                    let occupant = null;
                    UNIT_ORDER.forEach(function(k) {
                        const u = sState.units[k];
                        if (u.alive && u.x === col && u.y === row) occupant = u;
                    });

                    const inRange = canUnitHit(activeUnit, col, row);

                    if (golemHere) {
                        cell.classList.add('ec-drone');
                        cell.innerHTML = '<div style="line-height:1.1; font-size:11px;">' + golemHere.sym + '<br><span style="font-size:10px;">' + golemHere.hp + 'HP</span></div>';
                        if (inRange && !sState.gameOver) {
                            cell.style.outline = '2px solid #ffd700';
                            cell.style.boxShadow = '0 0 10px #ffd700';
                            cell.style.cursor = 'pointer';
                            cell.title = 'Click to strike ' + golemHere.sym + '!';
                            cell.onclick = (function(gid) {
                                return function() { handleSiegeAttack(gid); };
                            })(golemHere.id);
                        }
                    } else if (occupant) {
                        const isSel = (occupant.key === sState.selectedUnit);
                        cell.classList.add(isSel ? 'ec-core' : 'ec-player');
                        cell.innerHTML = '<div style="line-height:1.05; font-size:12px;">' + occupant.sym + '<br><span style="font-size:9px;">[' + occupant.hotkey + ']</span></div>';
                        cell.style.color = isSel ? '#000' : occupant.color;
                        cell.style.borderColor = isSel ? '#ffd700' : occupant.color;
                        if (isSel) {
                            cell.style.backgroundColor = occupant.color;
                            cell.style.boxShadow = '0 0 10px ' + occupant.color;
                        } else {
                            cell.style.backgroundColor = '#112211';
                        }
                        cell.style.cursor = 'pointer';
                        cell.title = 'Click or press [' + occupant.hotkey + '] to select ' + occupant.name;
                        cell.onclick = (function(uk) {
                            return function() { selectSiegeUnit(uk); };
                        })(occupant.key);
                    } else {
                        cell.classList.add('ec-empty');
                        const isProjected = projectedSteps.some(function(p) { return p.x === col && p.y === row; });
                        if (row === 4) {
                            cell.innerText = isProjected ? '\u26A0BASE' : 'BASE';
                            cell.style.fontSize = '9px';
                            cell.style.color = isProjected ? '#ff4444' : '#336633';
                        } else if (isProjected) {
                            cell.innerText = '\u2193';
                            cell.style.color = '#ff5555';
                            cell.title = 'Golem projected move';
                        }

                        const isAdjMove = activeUnit && activeUnit.alive &&
                            (Math.abs(activeUnit.x - col) + Math.abs(activeUnit.y - row) === 1);
                        if (isAdjMove && !sState.gameOver) {
                            cell.style.cursor = 'pointer';
                            cell.onclick = (function(dx, dy) {
                                return function() { handleSiegeMove(dx, dy); };
                            })(col - activeUnit.x, row - activeUnit.y);
                        }
                    }

                    if (inRange && !golemHere) {
                        cell.style.borderColor = 'rgba(255, 215, 0, 0.45)';
                    }

                    gridEl.appendChild(cell);
                }
            }
        }

        // Update Attack Button state
        const atkBtn = document.getElementById('siege-atk-btn');
        if (atkBtn) {
            const targets = getTargetableGolems(activeUnit);
            let previewDmg = activeUnit ? activeUnit.dmg : 0;
            if (sState.stance === 'DEFENSIVE') previewDmg = Math.max(1, Math.round(previewDmg * 0.5));

            if (targets.length > 0 && !sState.gameOver) {
                atkBtn.disabled = false;
                atkBtn.style.backgroundColor = '#ffd700';
                atkBtn.style.color = '#000';
                atkBtn.style.fontWeight = 'bold';
                if (activeUnit.key === 'mage' && targets.length > 1) {
                    atkBtn.innerText = '\u2694\uFE0F BLAST BOTH (' + previewDmg + ' DMG) [SPACE]';
                } else {
                    atkBtn.innerText = '\u2694\uFE0F STRIKE ' + targets[0].sym + ' (' + previewDmg + ' DMG) [SPACE]';
                }
            } else {
                atkBtn.disabled = true;
                atkBtn.style.backgroundColor = '';
                atkBtn.style.color = '#666';
                atkBtn.innerText = 'OUT OF RANGE [SPACE]';
            }
        }
    }

    window.selectSiegeUnit = function(unitKey) {
        if (!sState || sState.gameOver) return;
        const u = sState.units[unitKey];
        if (!u || !u.alive) return;
        sState.selectedUnit = unitKey;
        renderSiegeUI();
    };

    window.cycleSiegeUnit = function() {
        if (!sState || sState.gameOver) return;
        const curIdx = UNIT_ORDER.indexOf(sState.selectedUnit);
        for (let i = 1; i <= UNIT_ORDER.length; i++) {
            const nextKey = UNIT_ORDER[(curIdx + i) % UNIT_ORDER.length];
            if (sState.units[nextKey].alive) {
                sState.selectedUnit = nextKey;
                renderSiegeUI();
                return;
            }
        }
    };

    function ensureLivingSelection() {
        if (sState.units[sState.selectedUnit].alive) return;
        for (let i = 0; i < UNIT_ORDER.length; i++) {
            const k = UNIT_ORDER[i];
            if (sState.units[k].alive) {
                sState.selectedUnit = k;
                return;
            }
        }
    }

    window.handleSiegeMove = function(dx, dy) {
        if (!sState || sState.gameOver) return;
        const logArea = getSiegeLog();
        const u = sState.units[sState.selectedUnit];
        if (!u || !u.alive) return;

        const nx = u.x + dx;
        const ny = u.y + dy;

        if (nx < 0 || nx > 4 || ny < 0 || ny > 4) {
            logArea.innerHTML += '<div class="log-entry" style="color:#ff3333;">[ERR] Out of bounds.</div>';
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        // Bumping into a living Golem attacks it directly
        for (let i = 0; i < sState.golems.length; i++) {
            const g = sState.golems[i];
            if (g.alive && g.x === nx && g.y === ny) {
                handleSiegeAttack(g.id);
                return;
            }
        }

        // Stepping onto a teammate switches active selection to that teammate (costs 0 turns)
        for (let i = 0; i < UNIT_ORDER.length; i++) {
            const other = sState.units[UNIT_ORDER[i]];
            if (other.alive && other.x === nx && other.y === ny) {
                sState.selectedUnit = other.key;
                logArea.innerHTML += '<div class="log-entry" style="color:' + other.color + ';">[SWITCH] Selected <strong>' + other.name + ' [' + other.sym + ']</strong>.</div>';
                logArea.scrollTop = logArea.scrollHeight;
                renderSiegeUI();
                return;
            }
        }

        u.x = nx;
        u.y = ny;
        logArea.innerHTML += '<div class="log-entry" style="color:' + u.color + ';">[' + u.name.toUpperCase() + '] Moved to (' + (nx + 1) + ', ' + (ny + 1) + ').</div>';

        advanceTurn(logArea);
    };

    window.handleSiegeAttack = function(preferredGolemId) {
        if (!sState || sState.gameOver) return;
        const logArea = getSiegeLog();
        const u = sState.units[sState.selectedUnit];

        const targets = getTargetableGolems(u);
        if (targets.length === 0) {
            logArea.innerHTML += '<div class="log-entry" style="color:#ff3333;">[ERR] No Golem in ' + u.name + '\'s range (' + u.atkRange + '). Move closer or press [1/2/3] to switch units.</div>';
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        let dmg = u.dmg;
        if (sState.stance === 'DEFENSIVE') {
            dmg = Math.max(1, Math.round(dmg * 0.5));
        }

        if (u.key === 'mage' && targets.length > 1) {
            targets.forEach(function(g) {
                g.hp = Math.max(0, g.hp - dmg);
                logArea.innerHTML += '<div class="log-entry" style="color:#cc66ff;">[MAGE AOE] Arcane blast hits <strong>' + g.sym + '</strong> for <strong>' + dmg + ' DMG</strong>!</div>';
                if (g.hp <= 0) {
                    g.alive = false;
                    logArea.innerHTML += '<div class="log-entry" style="color:#33ff33; font-weight:bold;">[!] Stone Golem ' + g.sym + ' shattered!</div>';
                }
            });
        } else {
            let target = targets[0];
            if (preferredGolemId) {
                const found = targets.find(function(g) { return g.id === preferredGolemId; });
                if (found) target = found;
            }
            target.hp = Math.max(0, target.hp - dmg);
            logArea.innerHTML += '<div class="log-entry" style="color:#33ff33;">[' + u.name.toUpperCase() + '] Strikes <strong>' + target.sym + '</strong> for <strong>' + dmg + ' DMG</strong>!' +
                (sState.stance === 'DEFENSIVE' ? ' (Reduced by Defensive Stance)' : '') + '</div>';
            if (target.hp <= 0) {
                target.alive = false;
                logArea.innerHTML += '<div class="log-entry" style="color:#33ff33; font-weight:bold;">[!] Stone Golem ' + target.sym + ' shattered!</div>';
            }
        }

        const anyGolemAlive = sState.golems.some(function(g) { return g.alive; });
        if (!anyGolemAlive) {
            sState.gameOver = true;
            renderSiegeUI();
            const stEl = document.getElementById('siege-status-text');
            if (stEl) {
                stEl.innerText = '\u{1F7E2} ALL GOLEMS DESTROYED';
                stEl.style.color = '#33ff33';
            }
            disableSiegeControls();
            logArea.innerHTML +=
                '<div class="log-entry" style="color:#33ff33; font-weight:bold; margin-top:10px;">[SUCCESS] Both Stone Golems defeated! Spire sector unlocked.</div>';
            _onComplete(logArea);
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        advanceTurn(logArea);
    };

    window.handleSiegeWait = function() {
        if (!sState || sState.gameOver) return;
        const logArea = getSiegeLog();
        logArea.innerHTML += '<div class="log-entry">[SQUAD] Holding position...</div>';
        advanceTurn(logArea);
    };

    function advanceTurn(logArea) {
        executeGolemsPhase(logArea);
        if (sState.gameOver) {
            renderSiegeUI();
            logArea.scrollTop = logArea.scrollHeight;
            return;
        }

        sState.turn++;
        if (sState.turn > sState.maxTurns) {
            triggerSiegeLoss(logArea, 'Turn limit (10) expired before both Golems were destroyed.');
            return;
        }

        if ((sState.turn - 1) % 2 === 0) {
            sState.stanceIdx = (sState.stanceIdx + 1) % sState.stanceOrder.length;
            sState.stance = sState.stanceOrder[sState.stanceIdx];
            logArea.innerHTML += '<div class="log-entry" style="color:#ffcc00;">[TURN ' + sState.turn + '] Golems shift to <strong>' + sState.stance + '</strong> stance!</div>';
        }

        ensureLivingSelection();
        renderSiegeUI();
        logArea.scrollTop = logArea.scrollHeight;
    }

    function executeGolemsPhase(logArea) {
        const stance = sState.stance;

        for (let idx = 0; idx < sState.golems.length; idx++) {
            const g = sState.golems[idx];
            if (!g.alive) continue;

            if (stance === 'CHARGING') {
                for (let s = 0; s < 2; s++) {
                    const ny = g.y + 1;
                    if (ny > 4) break;

                    const otherGolem = sState.golems.some(function(og) {
                        return og.alive && og.id !== g.id && og.x === g.x && og.y === ny;
                    });
                    if (otherGolem) break;

                    let blocker = null;
                    UNIT_ORDER.forEach(function(k) {
                        const u = sState.units[k];
                        if (u.alive && u.x === g.x && u.y === ny) blocker = u;
                    });

                    if (blocker) {
                        const dmg = Math.round((g.baseAtk + 2) * (1 - blocker.defReduction));
                        blocker.hp = Math.max(0, blocker.hp - dmg);
                        logArea.innerHTML += '<div class="log-entry" style="color:#ff6666;">[' + g.sym + '] Charges into <strong>' + blocker.name + '</strong> for <strong>' + dmg + ' DMG</strong>!</div>';
                        if (blocker.hp <= 0) {
                            blocker.alive = false;
                            logArea.innerHTML += '<div class="log-entry" style="color:#ff3333;">[!] ' + blocker.name + ' is knocked out!</div>';
                        }
                        break;
                    } else {
                        g.y = ny;
                    }
                }
            } else {
                const rawAtk = g.baseAtk + (stance === 'AGGRESSIVE' ? 4 : 0);

                let nearest = null;
                let bestDist = 999;
                UNIT_ORDER.forEach(function(k) {
                    const u = sState.units[k];
                    if (u.alive) {
                        const d = Math.abs(g.x - u.x) + Math.abs(g.y - u.y);
                        if (d < bestDist) {
                            bestDist = d;
                            nearest = u;
                        }
                    }
                });

                if (!nearest || bestDist > 1) {
                    let dx = 0, dy = 1;
                    if (nearest) {
                        if (nearest.y > g.y) dy = 1;
                        else if (nearest.x !== g.x) { dy = 0; dx = nearest.x > g.x ? 1 : -1; }
                        else if (nearest.y < g.y) dy = -1;
                    }
                    const nx = g.x + dx;
                    const ny = g.y + dy;

                    const blockedByUnit = UNIT_ORDER.some(function(k) {
                        const u = sState.units[k];
                        return u.alive && u.x === nx && u.y === ny;
                    });
                    const blockedByGolem = sState.golems.some(function(og) {
                        return og.alive && og.id !== g.id && og.x === nx && og.y === ny;
                    });

                    if (nx >= 0 && nx <= 4 && ny >= 0 && ny <= 4 && !blockedByUnit && !blockedByGolem) {
                        g.x = nx;
                        g.y = ny;
                    }
                }

                for (let i = 0; i < UNIT_ORDER.length; i++) {
                    const u = sState.units[UNIT_ORDER[i]];
                    if (u.alive && (Math.abs(g.x - u.x) + Math.abs(g.y - u.y) === 1)) {
                        const dmg = Math.round(rawAtk * (1 - u.defReduction));
                        u.hp = Math.max(0, u.hp - dmg);
                        logArea.innerHTML += '<div class="log-entry" style="color:#ff6666;">[' + g.sym + '] Smashes <strong>' + u.name + '</strong> for <strong>' + dmg + ' DMG</strong>!' +
                            (u.defReduction > 0 ? ' (Knight armor absorbed 50%)' : '') + '</div>';
                        if (u.hp <= 0) {
                            u.alive = false;
                            logArea.innerHTML += '<div class="log-entry" style="color:#ff3333;">[!] ' + u.name + ' is knocked out!</div>';
                        }
                        break;
                    }
                }
            }

            if (g.y >= 4) {
                triggerSiegeLoss(logArea, 'Stone Golem ' + g.sym + ' breached your Base Line!');
                return;
            }
        }

        const anyAlive = UNIT_ORDER.some(function(k) { return sState.units[k].alive; });
        if (!anyAlive) {
            triggerSiegeLoss(logArea, 'Your entire squad has been wiped out!');
        }
    }

    function disableSiegeControls() {
        document.querySelectorAll('.siege-ctrl').forEach(function(b) { b.disabled = true; });
    }

    function triggerSiegeLoss(logArea, reason) {
        sState.gameOver = true;
        renderSiegeUI();
        const stEl = document.getElementById('siege-status-text');
        if (stEl) {
            stEl.innerText = '\u{1F534} SIEGE FAILED';
            stEl.style.color = '#ff3333';
        }
        disableSiegeControls();
        logArea.innerHTML +=
            '<div class="log-entry" style="color:#ff3333; font-weight:bold; margin-top:10px;">[CRITICAL] ' + reason + '</div>' +
            '<div class="log-entry" style="color:#ff3333;">[CRITICAL] Exit [Q] and re-engage terminal to try again.</div>';
        logArea.scrollTop = logArea.scrollHeight;
    }

    TerminalGames.register('siege', {
        setup: setupSiege,
        handleKey: function(code, event) {
            if (code === 'Digit1' || code === 'Numpad1') { event.preventDefault(); selectSiegeUnit('knight'); }
            if (code === 'Digit2' || code === 'Numpad2') { event.preventDefault(); selectSiegeUnit('archer'); }
            if (code === 'Digit3' || code === 'Numpad3') { event.preventDefault(); selectSiegeUnit('mage'); }
            if (code === 'Tab')        { event.preventDefault(); cycleSiegeUnit(); }
            if (code === 'ArrowUp')    { event.preventDefault(); handleSiegeMove(0, -1); }
            if (code === 'ArrowDown')  { event.preventDefault(); handleSiegeMove(0, 1); }
            if (code === 'ArrowLeft')  { event.preventDefault(); handleSiegeMove(-1, 0); }
            if (code === 'ArrowRight') { event.preventDefault(); handleSiegeMove(1, 0); }
            if (code === 'Space' || code === 'Enter') { event.preventDefault(); handleSiegeAttack(); }
            if (code === 'KeyW')       { event.preventDefault(); handleSiegeWait(); }
        }
    });
})();