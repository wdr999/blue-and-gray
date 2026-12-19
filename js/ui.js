// Screen flow, input handling, and the movement/shooting interaction state machine.
(function () {
  var ACW = window.ACW;
  var geom = ACW.geom;
  var rules = ACW.rules;
  var state = ACW.state;

  var svgDeploy, svgBattle, battleHandlersAttached = false;

  function $(id) { return document.getElementById(id); }
  function sideLabel(side) { return side === 'union' ? 'Union' : 'Confederate'; }
  function typeLabel(type) { return ACW.UNIT_TYPES[type].label; }

  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(function (s) { s.classList.remove('active'); });
    $(id).classList.add('active');
  }

  // ---------- Setup screen ----------

  function boundsForType(type) {
    return type === 'infantry' ? { min: 3, max: 4 } : { min: 0, max: 2 };
  }

  function refreshSetupUI() {
    document.querySelectorAll('.army-form').forEach(function (form) {
      var side = form.classList.contains('union') ? 'union' : 'confederate';
      var total = 0;
      form.querySelectorAll('.unit-stepper').forEach(function (stepper) {
        var type = stepper.getAttribute('data-type');
        var count = state.composition[side][type];
        stepper.querySelector('.count').textContent = count;
        total += count;
      });
      var totalEl = form.querySelector('.total-count');
      totalEl.textContent = total;
      totalEl.parentElement.classList.toggle('invalid', total !== 6);
    });
  }

  function wireSteppers() {
    document.querySelectorAll('.unit-stepper').forEach(function (stepper) {
      var side = stepper.getAttribute('data-side');
      var type = stepper.getAttribute('data-type');
      var bounds = boundsForType(type);
      stepper.querySelector('.inc').addEventListener('click', function () {
        if (state.composition[side][type] < bounds.max) state.composition[side][type]++;
        refreshSetupUI();
      });
      stepper.querySelector('.dec').addEventListener('click', function () {
        if (state.composition[side][type] > bounds.min) state.composition[side][type]--;
        refreshSetupUI();
      });
    });
  }

  function totalFor(side) {
    var c = state.composition[side];
    return c.infantry + c.artillery + c.zouaves + c.cavalry;
  }

  document.querySelectorAll('.btn-randomize').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var side = btn.getAttribute('data-side');
      state.composition[side] = ACW.randomComposition();
      refreshSetupUI();
    });
  });

  $('btn-to-deployment').addEventListener('click', function () {
    if (totalFor('union') !== 6 || totalFor('confederate') !== 6) {
      $('setup-error').textContent = 'Each side must field exactly 6 units.';
      return;
    }
    $('setup-error').textContent = '';

    state.turnLimit = parseInt(document.querySelector('input[name="turn-limit"]:checked').value, 10);
    var mode = document.querySelector('input[name="opponent-mode"]:checked').value;
    if (mode === 'twoPlayer') {
      state.gameMode = 'twoPlayer';
      state.aiSide = null;
    } else {
      state.gameMode = 'vsAI';
      state.aiSide = mode === 'aiUnion' ? 'union' : 'confederate';
    }

    ACW.buildDeploymentQueue();
    openDeployment();
  });

  // ---------- Deployment screen ----------

  function openDeployment() {
    svgDeploy = $('board-svg');
    ACW.render.initBoard(svgDeploy, { showDeploymentZones: true });
    ACW.render.drawUnits(svgDeploy);
    updateDeploymentHint();
    showScreen('screen-deployment');
  }

  // Called after every change to the deployment, so it also saves.
  function updateDeploymentHint(done) {
    ACW.save.write('deployment');
    if (done || state.deploymentQueue.length === 0) {
      $('deployment-hint').textContent = 'All units deployed. Click "Begin Battle" to start!';
      $('btn-to-battle').disabled = false;
      return;
    }
    var next = state.deploymentQueue[0];
    $('deployment-hint').textContent = 'Next: ' + sideLabel(next.side) + ' — ' + typeLabel(next.type) +
      ' (click inside the highlighted deployment zone)';
  }

  function screenToInches(svg, evt) {
    var pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    var loc = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: loc.x / ACW.SCALE, y: loc.y / ACW.SCALE };
  }

  $('board-svg').addEventListener('click', function (evt) {
    if (state.deploymentQueue.length === 0) return;
    var p = screenToInches(svgDeploy, evt);
    var next = state.deploymentQueue[0];
    var zone = ACW.DEPLOYMENT_ZONES[next.side];
    var typeDef = ACW.UNIT_TYPES[next.type];
    // Shrink the clickable region by the unit's own half-footprint so the
    // whole base (not just its centre) ends up on the board.
    var halfDepth = typeDef.depthIn / 2, halfFrontage = typeDef.frontageIn / 2;
    var xMin = zone.x0 + halfDepth, xMax = zone.x1 - halfDepth;
    var yMin = zone.y0 + halfFrontage, yMax = zone.y1 - halfFrontage;
    if (p.x < xMin || p.x > xMax || p.y < yMin || p.y > yMax) {
      $('deployment-hint').textContent = 'The whole unit must fit inside the highlighted ' + sideLabel(next.side) + ' deployment zone.';
      return;
    }
    var tooClose = state.units.some(function (u) {
      var otherDef = ACW.UNIT_TYPES[u.type];
      return geom.dist(u, p) < (typeDef.frontageIn / 2 + otherDef.frontageIn / 2);
    });
    if (tooClose) {
      $('deployment-hint').textContent = 'Too close to another unit — pick another spot.';
      return;
    }
    ACW.addUnit(next.side, next.type, p.x, p.y);
    state.deploymentQueue.shift();
    ACW.render.drawUnits(svgDeploy);
    updateDeploymentHint();
  });

  // Places every unit still in the deployment queue at a random valid spot
  // within its side's zone, banding units by index so they don't crowd each
  // other, then nudging away from anything already on the table.
  function randomPointInBand(side, typeDef, yLo, yHi) {
    var zone = ACW.DEPLOYMENT_ZONES[side];
    var halfDepth = typeDef.depthIn / 2;
    var halfFrontage = typeDef.frontageIn / 2;
    var xMin = zone.x0 + halfDepth, xMax = zone.x1 - halfDepth;
    if (xMax < xMin) { xMin = zone.x0; xMax = zone.x1; }
    // Clamp the band to the zone shrunk by half the unit's frontage, so its
    // base can't land past the top/bottom edge of the board.
    var zoneYMin = zone.y0 + halfFrontage, zoneYMax = zone.y1 - halfFrontage;
    var yMin = Math.max(yLo, zoneYMin), yMax = Math.min(yHi, zoneYMax);
    if (yMax < yMin) { yMin = zoneYMin; yMax = zoneYMax; }
    if (yMax < yMin) { yMin = zone.y0; yMax = zone.y1; }
    var best = null;
    for (var attempt = 0; attempt < 30; attempt++) {
      var y = yMin + Math.random() * (yMax - yMin);
      var x = xMin + Math.random() * (xMax - xMin);
      var pt = { x: x, y: y };
      var overlap = state.units.some(function (u) {
        var otherDef = ACW.UNIT_TYPES[u.type];
        return geom.dist(u, pt) < (typeDef.frontageIn / 2 + otherDef.frontageIn / 2);
      });
      if (!overlap) return pt;
      best = pt;
    }
    return best;
  }

  function deployRemainingRandomly() {
    var bySide = { union: [], confederate: [] };
    state.deploymentQueue.forEach(function (entry) { bySide[entry.side].push(entry); });
    ['union', 'confederate'].forEach(function (side) {
      var list = bySide[side];
      if (list.length === 0) return;
      var zone = ACW.DEPLOYMENT_ZONES[side];
      var bandHeight = (zone.y1 - zone.y0) / list.length;
      list.forEach(function (entry, i) {
        var typeDef = ACW.UNIT_TYPES[entry.type];
        var yLo = zone.y0 + i * bandHeight, yHi = zone.y0 + (i + 1) * bandHeight;
        var pt = randomPointInBand(side, typeDef, yLo, yHi);
        ACW.addUnit(entry.side, entry.type, pt.x, pt.y);
      });
    });
    state.deploymentQueue = [];
    ACW.render.drawUnits(svgDeploy);
    updateDeploymentHint();
  }

  $('btn-deploy-random').addEventListener('click', deployRemainingRandomly);

  // Regenerates the terrain layout without touching anything already
  // deployed. Terrain has no bearing on where units may be placed (only on
  // movement later), so this is safe to use at any point during deployment.
  $('btn-redraw-terrain').addEventListener('click', function () {
    ACW.TERRAIN = ACW.generateTerrain();
    ACW.render.initBoard(svgDeploy, { showDeploymentZones: true });
    ACW.render.drawUnits(svgDeploy);
    ACW.save.write('deployment');
  });

  function rollActivations(side) {
    state.activationsAllowed = ACW.rollD6();
    state.activationsUsed = 0;
    ACW.log(sideLabel(side) + ' rolls a ' + state.activationsAllowed + ' for activations this turn.');
  }

  // Rolls a d6 to decide who moves first this turn (1-3 Union, 4-6
  // Confederate) and sets state.firstSide accordingly.
  function rollFirstSide() {
    var roll = ACW.rollD6();
    state.firstSide = roll <= 3 ? 'union' : 'confederate';
    ACW.log('Roll for initiative: ' + roll + ' — ' + sideLabel(state.firstSide) + ' moves first this turn.');
  }

  // Rolls activations and draws this turn's Chance Card for `side`, then
  // checks whether either effect (Demoralization/Enemy Panic hits) ended
  // the game.
  function startTurn(side) {
    rollActivations(side);
    ACW.drawChanceCard(side);
    checkVictory();
  }

  function openBattle() {
    svgBattle = $('board-svg-battle');
    ACW.render.initBoard(svgBattle, { showDeploymentZones: false });
    if (!battleHandlersAttached) { attachBattleHandlers(); battleHandlersAttached = true; }
    showScreen('screen-battle');
    refreshBattleUI();
    runAiTurnIfNeeded();
  }

  $('btn-to-battle').addEventListener('click', function () {
    state.turnNumber = 1;
    state.phase = 'movement';
    ACW.resetSideFlags('union');
    ACW.resetSideFlags('confederate');
    ACW.log('Battle begins.');
    rollFirstSide();
    state.activeSide = state.firstSide;
    startTurn(state.activeSide);
    openBattle();
  });

  // ---------- Battle screen ----------

  function activationsLeft() {
    return state.activationsAllowed - state.activationsUsed;
  }

  function canUnitMove(u) {
    var bonus = ACW.hasInitiativeBonus(u);
    return !u.eliminated && !u.confusedThisTurn && (!u.moved || bonus) && (activationsLeft() > 0 || bonus);
  }

  function canUnitShoot(u) {
    var bonus = ACW.hasInitiativeBonus(u);
    return !u.eliminated && !u.noAmmoThisTurn && ((!u.moved && !u.fired) || bonus) && (activationsLeft() > 0 || bonus);
  }

  function eligibleUnits() {
    return state.units.filter(function (u) {
      if (u.side !== state.activeSide) return false;
      return state.phase === 'movement' ? canUnitMove(u) : canUnitShoot(u);
    });
  }

  function setInstruction(text, isError) {
    var line = $('instruction-line');
    line.textContent = text;
    line.classList.toggle('error', !!isError);
  }

  function defaultInstruction() {
    if (state.aiThinking) {
      return '🤖 ' + sideLabel(state.activeSide) + ' (AI) is thinking...';
    }
    if (state.mode === 'idle' && activationsLeft() <= 0) {
      return 'No activations remaining this turn (rolled ' + state.activationsAllowed + ') — click End Phase.';
    }
    if (state.phase === 'movement') {
      return state.mode === 'awaiting-facing'
        ? 'Click a point to set facing, or click the same spot to keep current facing.'
        : (state.mode === 'awaiting-move-destination'
          ? 'Click a destination inside the solid ring — the faint outer ring only applies if the whole move stays on a road.'
          : 'Click one of your unmoved units to move it (' + activationsLeft() + ' activation' + (activationsLeft() === 1 ? '' : 's') + ' left).');
    }
    return state.mode === 'awaiting-shot-target'
      ? 'Click a highlighted enemy unit to fire, or a blank area to cancel.'
      : 'Click one of your unfired units to select it as a shooter (' + activationsLeft() + ' activation' + (activationsLeft() === 1 ? '' : 's') + ' left).';
  }

  function refreshBattleUI() {
    $('turn-number').textContent = state.turnNumber + ' / ' + state.turnLimit;
    var sideSuffix = state.gameMode === 'vsAI' ? (state.activeSide === state.aiSide ? ' (AI)' : ' (You)') : '';
    $('active-side-label').textContent = sideLabel(state.activeSide) + sideSuffix + ' — ' +
      (state.phase === 'movement' ? 'Movement Phase' : 'Shooting Phase');
    $('btn-end-phase').textContent = state.phase === 'movement' ? 'End Movement Phase' : 'End Shooting Phase & Pass Turn';
    $('btn-end-phase').disabled = state.aiThinking;
    $('btn-cancel-action').disabled = state.aiThinking;
    $('activations-label').textContent = '🎲 Activations: ' + state.activationsUsed + ' / ' + state.activationsAllowed + ' used';

    var opts = { selectedId: state.selectedUnitId };
    if (state.selectedUnitId) {
      var sel = ACW.getUnit(state.selectedUnitId);
      if (state.phase === 'shooting' && state.mode === 'awaiting-shot-target') {
        opts.targetableIds = state.units
          .filter(function (u) { return !u.eliminated && u.side !== sel.side && rules.isValidTarget(sel, u).ok; })
          .map(function (u) { return u.id; });
      }
    }
    ACW.render.drawUnits(svgBattle, opts);
    ACW.render.clearOverlay(svgBattle);

    if (state.selectedUnitId) {
      var unit = ACW.getUnit(state.selectedUnitId);
      var typeDef = ACW.UNIT_TYPES[unit.type];
      if (state.phase === 'movement' && state.mode === 'awaiting-move-destination') {
        ACW.render.drawRangeCircle(svgBattle, unit, typeDef.move, typeDef.move + ACW.ROAD_BONUS);
      } else if (state.phase === 'movement' && state.mode === 'awaiting-facing' && state.pendingMove) {
        ACW.render.drawMarker(svgBattle, state.pendingMove, '#ffd23f');
      } else if (state.phase === 'shooting' && state.mode === 'awaiting-shot-target') {
        ACW.render.drawFieldOfFire(svgBattle, unit, typeDef.range, ACW.FIELD_OF_FIRE_HALF_ANGLE, rules.isInTown(unit));
      }
    }

    setInstruction(defaultInstruction(), false);
    renderRoster();
    renderLog();
    ACW.save.write('battle');

    if (state.gameOver) showVictoryModal();
  }

  function renderRoster() {
    var box = $('roster-list');
    box.innerHTML = '';
    ['union', 'confederate'].forEach(function (side) {
      var header = document.createElement('div');
      header.className = 'roster-side-header ' + side;
      header.textContent = sideLabel(side);
      box.appendChild(header);
      state.units.filter(function (u) { return u.side === side; }).forEach(function (u) {
        var row = document.createElement('div');
        row.className = 'roster-row' + (u.eliminated ? ' eliminated' : '');
        var status = '';
        if (u.eliminated) {
          status = 'eliminated';
        } else if (u.side === state.activeSide) {
          status = state.phase === 'movement' ? (u.moved ? 'moved' : 'ready') : (u.fired ? 'fired' : (u.moved ? 'moved (can\'t fire)' : 'ready'));
          if (u.confusedThisTurn) status += ', confused';
          if (u.noAmmoThisTurn) status += ', no ammo';
          if (ACW.hasInitiativeBonus(u)) status += ', ★ initiative';
        }
        row.textContent = typeLabel(u.type) + ' — ' + u.hits + '/' + ACW.ELIMINATION_HITS + (status ? ' — ' + status : '');
        box.appendChild(row);
      });
    });
  }

  function renderLog() {
    var box = $('battle-log');
    box.innerHTML = state.log.map(function (line) { return '<div>' + line + '</div>'; }).join('');
    box.scrollTop = box.scrollHeight;
  }

  // ---- Actions ----

  function selectUnitForMovement(unit) {
    state.selectedUnitId = unit.id;
    state.mode = 'awaiting-move-destination';
    state.pendingMove = null;
    refreshBattleUI();
  }

  function selectUnitForShooting(unit) {
    state.selectedUnitId = unit.id;
    state.mode = 'awaiting-shot-target';
    refreshBattleUI();
  }

  function attemptMove(unit, destPt) {
    var res = rules.validateMovePath(unit.type, { x: unit.x, y: unit.y }, destPt, state.units, unit.id);
    if (!res.ok) { setInstruction(res.reason, true); return; }
    state.pendingMove = { x: destPt.x, y: destPt.y, usedRoad: res.usedRoad, distance: res.distance };
    state.mode = 'awaiting-facing';
    refreshBattleUI();
  }

  function commitFacing(unit, facingPt) {
    var pm = state.pendingMove;
    var d = geom.dist(pm, facingPt);
    var facing = d > 0.5 ? geom.angleOf(pm, facingPt) : unit.facing;
    var typeDef = ACW.UNIT_TYPES[unit.type];
    if (!rules.footprintFitsOnBoard(pm, typeDef, facing)) {
      setInstruction('That facing would leave part of the unit off the table — pick another facing.', true);
      return;
    }
    var usingBonus = ACW.hasInitiativeBonus(unit) && unit.moved;
    unit.x = pm.x; unit.y = pm.y; unit.facing = facing; unit.moved = true;
    if (usingBonus) { state.initiativeBonusAvailable = false; } else { state.activationsUsed++; }
    ACW.log(sideLabel(unit.side) + ' ' + typeLabel(unit.type) + ' moves ' + pm.distance.toFixed(1) + '"' + (pm.usedRoad ? ' by road' : '') + (usingBonus ? ' (bonus move)' : '') + '.');
    state.selectedUnitId = null; state.mode = 'idle'; state.pendingMove = null;
    refreshBattleUI();
  }

  function attemptShot(shooter, target) {
    var valid = rules.isValidTarget(shooter, target);
    if (!valid.ok) { setInstruction(valid.reason, true); return; }
    var result = rules.rollShot(shooter.type);
    var inCover = rules.isInCover(target);
    var finalHits = rules.applyCover(result.hits, inCover);
    target.hits += finalHits;
    var usingBonus = ACW.hasInitiativeBonus(shooter) && (shooter.fired || shooter.moved);
    shooter.fired = true;
    if (usingBonus) { state.initiativeBonusAvailable = false; } else { state.activationsUsed++; }
    ACW.log(sideLabel(shooter.side) + ' ' + typeLabel(shooter.type) + ' fires on ' + sideLabel(target.side) + ' ' +
      typeLabel(target.type) + ': rolled ' + result.roll + ' → ' + finalHits + ' hit' + (finalHits === 1 ? '' : 's') +
      (inCover ? ' (cover halves it)' : '') + (usingBonus ? ' (bonus shot)' : '') + ' → total ' + target.hits + '/' + ACW.ELIMINATION_HITS + '.');
    if (target.hits >= ACW.ELIMINATION_HITS) {
      target.eliminated = true;
      ACW.log(sideLabel(target.side) + ' ' + typeLabel(target.type) + ' is eliminated!');
    }
    state.selectedUnitId = null; state.mode = 'idle';
    checkVictory();
    refreshBattleUI();
  }

  function checkVictory() {
    var unionAlive = ACW.livingUnits('union').length;
    var confAlive = ACW.livingUnits('confederate').length;
    if (unionAlive === 0 || confAlive === 0) {
      state.gameOver = true;
      state.winner = (unionAlive === 0 && confAlive === 0) ? null : (unionAlive === 0 ? 'confederate' : 'union');
    }
  }

  function endGameByAttrition() {
    var unionSuffered = state.units.filter(function (u) { return u.side === 'union'; }).reduce(function (s, u) { return s + u.hits; }, 0);
    var confSuffered = state.units.filter(function (u) { return u.side === 'confederate'; }).reduce(function (s, u) { return s + u.hits; }, 0);
    state.gameOver = true;
    if (unionSuffered === confSuffered) state.winner = null;
    else state.winner = unionSuffered < confSuffered ? 'union' : 'confederate';
  }

  function showVictoryModal() {
    var title, text;
    if (state.winner === null) {
      title = 'Draw';
      text = 'Turn limit reached with equal losses on both sides.';
    } else {
      title = sideLabel(state.winner) + ' Victory!';
      text = state.gameOver && ACW.livingUnits(ACW.otherSide(state.winner)).length === 0
        ? 'The enemy army has been wiped out.'
        : 'Turn limit reached — ' + sideLabel(state.winner) + ' inflicted more losses than they suffered.';
    }
    $('victory-title').textContent = title;
    $('victory-text').textContent = text;
    $('victory-modal').classList.remove('hidden');
  }

  function startOver() {
    ACW.save.discard();
    location.reload();
  }

  $('btn-new-game').addEventListener('click', startOver);

  document.querySelectorAll('.btn-abandon').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (window.confirm('Abandon this game and start a new one?')) startOver();
    });
  });

  $('btn-cancel-action').addEventListener('click', function () {
    if (state.aiThinking) return;
    state.selectedUnitId = null; state.mode = 'idle'; state.pendingMove = null;
    refreshBattleUI();
  });

  // Shared by the human's "End Phase" button and the AI's own turn
  // sequencer: advances movement -> shooting, or (from shooting) passes the
  // turn to the other side, rolling their activations/chance card and
  // handing off to the AI if that side is computer-controlled.
  function endPhase() {
    state.selectedUnitId = null; state.mode = 'idle'; state.pendingMove = null;
    if (state.phase === 'movement') {
      state.phase = 'shooting';
    } else {
      var finishedSide = state.activeSide;
      var secondSide = ACW.otherSide(state.firstSide);
      if (finishedSide === secondSide) {
        // Both sides have now gone — the turn is complete.
        state.turnNumber++;
        if (state.turnNumber > state.turnLimit) {
          endGameByAttrition();
          refreshBattleUI();
          return;
        }
        rollFirstSide();
        state.activeSide = state.firstSide;
      } else {
        // The side that went first just finished; the other goes next,
        // still within this same numbered turn.
        state.activeSide = secondSide;
      }
      ACW.resetSideFlags(state.activeSide);
      state.phase = 'movement';
      ACW.log('— Turn ' + state.turnNumber + ': ' + sideLabel(state.activeSide) + ' —');
      startTurn(state.activeSide);
    }
    refreshBattleUI();
    runAiTurnIfNeeded();
  }

  $('btn-end-phase').addEventListener('click', function () {
    if (state.aiThinking) return;
    endPhase();
  });

  function attachBattleHandlers() {
    svgBattle.addEventListener('click', function (evt) {
      if (state.gameOver || state.aiThinking) return;
      var unitGroup = evt.target.closest('[data-unit-id]');
      // While choosing a facing, or a destination next to the moving unit's
      // own base, a tap on a unit is really a tap on the table.
      if (unitGroup && state.phase === 'movement' &&
          (state.mode === 'awaiting-facing' ||
           (state.mode === 'awaiting-move-destination' &&
            parseInt(unitGroup.getAttribute('data-unit-id'), 10) === state.selectedUnitId))) {
        unitGroup = null;
      }
      if (unitGroup) {
        evt.stopPropagation();
        onUnitClicked(parseInt(unitGroup.getAttribute('data-unit-id'), 10));
        return;
      }
      onBoardClicked(screenToInches(svgBattle, evt));
    });
  }

  function onUnitClicked(id) {
    var u = ACW.getUnit(id);
    if (!u || u.eliminated) return;

    if (state.phase === 'movement') {
      if (state.mode === 'idle' || (state.mode === 'awaiting-move-destination' && u.id !== state.selectedUnitId)) {
        if (u.side === state.activeSide && canUnitMove(u)) selectUnitForMovement(u);
      }
      return;
    }

    // shooting phase
    if (state.mode === 'idle') {
      if (u.side === state.activeSide && canUnitShoot(u)) selectUnitForShooting(u);
      return;
    }
    if (state.mode === 'awaiting-shot-target') {
      if (u.side === state.activeSide) {
        if (u.id !== state.selectedUnitId && canUnitShoot(u)) selectUnitForShooting(u);
        return;
      }
      var shooter = ACW.getUnit(state.selectedUnitId);
      attemptShot(shooter, u);
    }
  }

  function onBoardClicked(pt) {
    if (state.phase === 'movement') {
      if (state.mode === 'awaiting-move-destination' && state.selectedUnitId) {
        attemptMove(ACW.getUnit(state.selectedUnitId), pt);
      } else if (state.mode === 'awaiting-facing' && state.selectedUnitId) {
        commitFacing(ACW.getUnit(state.selectedUnitId), pt);
      }
      return;
    }
    if (state.mode === 'awaiting-shot-target') {
      state.selectedUnitId = null; state.mode = 'idle';
      refreshBattleUI();
    }
  }

  // ---------- AI opponent ----------
  // A lightweight, not-terribly-clever computer player: each of its units
  // marches toward the nearest living enemy and fires on whichever valid
  // target is closest to elimination. It drives itself through the same
  // attemptMove/commitFacing/attemptShot/endPhase functions the human uses,
  // just on a short timer so its turn is watchable rather than instant.

  var AI_STEP_DELAY_MS = 400;

  function isAiControlled(side) {
    return state.gameMode === 'vsAI' && side === state.aiSide;
  }

  function aiNearestEnemy(unit) {
    var enemies = ACW.livingUnits(ACW.otherSide(unit.side));
    var best = null, bestDist = Infinity;
    enemies.forEach(function (e) {
      var d = geom.dist(unit, e);
      if (d < bestDist) { bestDist = d; best = e; }
    });
    return best;
  }

  // Tries a handful of destinations (toward the nearest enemy, at various
  // distances/angles) crossed with a handful of facings, and returns the
  // first fully-valid {dest, facingPt} pair, or null if the unit is boxed
  // in enough that no move is possible — which is fine, it just stands pat.
  function planAIMove(unit) {
    var typeDef = ACW.UNIT_TYPES[unit.type];
    var enemy = aiNearestEnemy(unit);
    var baseAngle = enemy ? geom.angleOf(unit, enemy) : unit.facing;
    var moveDist = Math.min(typeDef.move, enemy ? geom.dist(unit, enemy) : typeDef.move);
    var angleOffsets = [0, 25, -25, 50, -50, 90, -90, 135, -135];
    var distFractions = [1, 0.75, 0.5, 0.25];

    for (var a = 0; a < angleOffsets.length; a++) {
      var angle = baseAngle + angleOffsets[a];
      var rad = angle * Math.PI / 180;
      for (var d = 0; d < distFractions.length; d++) {
        var dist = Math.max(0.5, moveDist * distFractions[d]);
        var dest = { x: unit.x + Math.cos(rad) * dist, y: unit.y + Math.sin(rad) * dist };
        var moveRes = rules.validateMovePath(unit.type, { x: unit.x, y: unit.y }, dest, state.units, unit.id);
        if (!moveRes.ok) continue;

        var facingCandidates = [baseAngle, angle, unit.facing, 0, 90, 180, 270];
        for (var f = 0; f < facingCandidates.length; f++) {
          if (rules.footprintFitsOnBoard(dest, typeDef, facingCandidates[f])) {
            var frad = facingCandidates[f] * Math.PI / 180;
            return {
              dest: dest,
              facingPt: { x: dest.x + Math.cos(frad), y: dest.y + Math.sin(frad) }
            };
          }
        }
      }
    }
    return null;
  }

  // Prefers whichever valid target is closest to elimination, tie-broken by
  // distance, so the AI tends to finish off units it (or an ally) already hurt.
  function aiChooseTarget(shooter) {
    var candidates = ACW.livingUnits(ACW.otherSide(shooter.side))
      .filter(function (e) { return rules.isValidTarget(shooter, e).ok; });
    candidates.sort(function (a, b) {
      if (b.hits !== a.hits) return b.hits - a.hits;
      return geom.dist(shooter, a) - geom.dist(shooter, b);
    });
    return candidates.length ? candidates[0] : null;
  }

  function pickNextAIUnitForMovement() {
    return eligibleUnits().filter(function (u) { return !u.aiSkippedMove; })[0] || null;
  }

  function pickNextAIUnitForShooting() {
    return eligibleUnits().filter(function (u) { return !u.aiSkippedShot; })[0] || null;
  }

  function runAiTurnIfNeeded() {
    if (state.gameOver || state.aiThinking) return;
    if (!isAiControlled(state.activeSide)) return;
    state.aiThinking = true;
    refreshBattleUI();
    setTimeout(aiStep, AI_STEP_DELAY_MS);
  }

  function aiStep() {
    if (state.gameOver) { state.aiThinking = false; refreshBattleUI(); return; }

    if (state.phase === 'movement') {
      var mover = pickNextAIUnitForMovement();
      if (mover) {
        var plan = planAIMove(mover);
        if (plan) {
          attemptMove(mover, plan.dest);
          commitFacing(mover, plan.facingPt);
        } else {
          mover.aiSkippedMove = true;
        }
        setTimeout(aiStep, AI_STEP_DELAY_MS);
        return;
      }
      endPhase();
      setTimeout(aiStep, AI_STEP_DELAY_MS);
      return;
    }

    if (state.phase === 'shooting') {
      var shooter = pickNextAIUnitForShooting();
      if (shooter) {
        var target = aiChooseTarget(shooter);
        if (target) {
          attemptShot(shooter, target);
        } else {
          shooter.aiSkippedShot = true;
        }
        setTimeout(aiStep, AI_STEP_DELAY_MS);
        return;
      }
      endPhase();
      state.aiThinking = false;
      refreshBattleUI();
      runAiTurnIfNeeded();
      return;
    }
  }

  // ---------- boot ----------

  function resumeSavedGame() {
    var saved = ACW.save.read();
    if (!saved) return;
    Object.assign(state, saved.state); // same object: other code holds a reference
    ACW.TERRAIN = saved.terrain;
    // A half-made choice (unit picked, facing not yet set) is simply dropped.
    state.selectedUnitId = null;
    state.mode = 'idle';
    state.pendingMove = null;
    state.aiThinking = false;
    if (saved.screen === 'deployment') openDeployment();
    else openBattle();
  }

  wireSteppers();
  refreshSetupUI();
  resumeSavedGame();
})();
