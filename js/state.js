// Central mutable game state.
var ACW = window.ACW || {};

ACW.state = {
  composition: {
    union: { infantry: 4, artillery: 1, zouaves: 0, cavalry: 1 },
    confederate: { infantry: 4, artillery: 1, zouaves: 1, cavalry: 0 }
  },

  units: [], // {id, side, type, x, y, facing, hits, moved, fired, eliminated}
  nextUnitId: 1,

  deploymentQueue: [], // ordered list of {side, type} left to place
  currentDeploySide: 'union',

  turnNumber: 1,
  turnLimit: ACW.TURN_LIMIT,
  activeSide: 'union',
  firstSide: 'union', // whichever side won this turn's roll to move first
  phase: 'movement', // 'movement' | 'shooting'

  gameMode: 'twoPlayer', // 'twoPlayer' | 'vsAI'
  aiSide: null,           // 'union' | 'confederate' | null
  aiThinking: false,      // true while the AI is auto-playing its turn

  activationsAllowed: 0, // d6 rolled at the start of each side's turn
  activationsUsed: 0,    // units activated (moved, or held & fired) so far this turn

  initiativeUnitId: null,      // unit granted a bonus action by an Initiative chance card this turn
  initiativeBonusAvailable: false,

  selectedUnitId: null,
  mode: 'idle', // 'idle' | 'awaiting-move-destination' | 'awaiting-facing' | 'awaiting-shot-target'
  pendingMove: null,

  gameOver: false,
  winner: null,

  log: []
};

ACW.otherSide = function (side) {
  return side === 'union' ? 'confederate' : 'union';
};

ACW.rollD6 = function () {
  return 1 + Math.floor(Math.random() * 6);
};

// Random valid composition: 3-4 Infantry, then distributes the remainder
// (2 or 3 units) across Artillery/Zouaves/Cavalry, each capped at 0-2.
ACW.randomComposition = function () {
  var infantry = 3 + Math.floor(Math.random() * 2);
  var remaining = 6 - infantry;
  var options = [];
  for (var a = 0; a <= 2; a++) {
    for (var z = 0; z <= 2; z++) {
      for (var c = 0; c <= 2; c++) {
        if (a + z + c === remaining) options.push({ artillery: a, zouaves: z, cavalry: c });
      }
    }
  }
  var pick = options[Math.floor(Math.random() * options.length)];
  return { infantry: infantry, artillery: pick.artillery, zouaves: pick.zouaves, cavalry: pick.cavalry };
};

ACW.buildDeploymentQueue = function () {
  var order = ['infantry', 'artillery', 'zouaves', 'cavalry'];
  var unionList = [], confList = [];
  order.forEach(function (type) {
    for (var i = 0; i < ACW.state.composition.union[type]; i++) unionList.push({ side: 'union', type: type });
    for (var j = 0; j < ACW.state.composition.confederate[type]; j++) confList.push({ side: 'confederate', type: type });
  });
  // Alternate placement, Union first.
  var queue = [];
  var max = Math.max(unionList.length, confList.length);
  for (var k = 0; k < max; k++) {
    if (unionList[k]) queue.push(unionList[k]);
    if (confList[k]) queue.push(confList[k]);
  }
  ACW.state.deploymentQueue = queue;
};

ACW.addUnit = function (side, type, x, y) {
  var unit = {
    id: ACW.state.nextUnitId++,
    side: side,
    type: type,
    x: x,
    y: y,
    facing: ACW.DEFAULT_FACING[side],
    hits: 0,
    moved: false,
    fired: false,
    confusedThisTurn: false,
    noAmmoThisTurn: false,
    aiSkippedMove: false,  // this AI turn only: already considered and declined to move
    aiSkippedShot: false,  // this AI turn only: already considered and declined to shoot
    eliminated: false
  };
  ACW.state.units.push(unit);
  return unit;
};

ACW.getUnit = function (id) {
  return ACW.state.units.find(function (u) { return u.id === id; });
};

ACW.livingUnits = function (side) {
  return ACW.state.units.filter(function (u) { return u.side === side && !u.eliminated; });
};

ACW.log = function (msg) {
  ACW.state.log.push(msg);
};

ACW.resetSideFlags = function (side) {
  ACW.state.units.forEach(function (u) {
    if (u.side === side) {
      u.moved = false; u.fired = false;
      u.confusedThisTurn = false; u.noAmmoThisTurn = false;
      u.aiSkippedMove = false; u.aiSkippedShot = false;
    }
  });
};

window.ACW = ACW;
