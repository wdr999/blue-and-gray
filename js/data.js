// Static game data: unit stats, board dimensions, terrain geometry.
// All coordinates are in inches, matching the source rules ("Chapter 15,
// American Civil War Wargames Rules"). The board is a 3ft x 3ft
// wargames table (36" x 36").

var ACW = window.ACW || {};

ACW.SCALE = 10; // px per inch, used by render.js

ACW.BOARD = {
  widthIn: 36,
  heightIn: 36
};

ACW.UNIT_TYPES = {
  infantry: {
    key: 'infantry',
    label: 'Infantry',
    abbrev: 'IN',
    move: 6,
    range: 12,
    dieMod: 0,
    frontageIn: 5,
    depthIn: 1.2,
    canEnterWoodsOrTown: true
  },
  zouaves: {
    key: 'zouaves',
    label: 'Zouaves',
    abbrev: 'ZO',
    move: 9,
    range: 12,
    dieMod: 2,
    frontageIn: 5,
    depthIn: 1.2,
    canEnterWoodsOrTown: true
  },
  cavalry: {
    key: 'cavalry',
    label: 'Cavalry',
    abbrev: 'CA',
    move: 12,
    range: 12,
    dieMod: -2,
    frontageIn: 5,
    depthIn: 1.2,
    canEnterWoodsOrTown: false
  },
  artillery: {
    key: 'artillery',
    label: 'Artillery',
    abbrev: 'AR',
    move: 6,
    range: 48,
    dieMod: -2,
    frontageIn: 2.5,
    depthIn: 1.2,
    canEnterWoodsOrTown: false
  }
};

ACW.ELIMINATION_HITS = 15;
ACW.ROAD_BONUS = 3;
ACW.FIELD_OF_FIRE_HALF_ANGLE = 45; // degrees either side of facing
ACW.TURN_LIMIT = 15; // house rule for a decisive endpoint

ACW.DEPLOYMENT_ZONES = {
  union: { x0: 0, x1: 5, y0: 0, y1: 36 },
  confederate: { x0: 31, x1: 36, y0: 0, y1: 36 }
};

// Facing convention: 0 degrees = due east (+x). Union deploys facing east,
// Confederate faces west.
ACW.DEFAULT_FACING = {
  union: 0,
  confederate: 180
};

// ---- Terrain features (randomized each load) ----
// Polygons are arrays of {x,y} in inches. River, road, town, and lake
// (marsh) each independently appear 0-1 times; woods always appear 1-2
// times. When present, the river always runs north-south and the road
// east-west (crossing it), so both stay clear of the left/right
// deployment zones regardless of what else is rolled.

function acwRand(lo, hi) { return lo + Math.random() * (hi - lo); }

function acwRectToPoly(r) {
  return [ {x:r.x0,y:r.y0}, {x:r.x1,y:r.y0}, {x:r.x1,y:r.y1}, {x:r.x0,y:r.y1} ];
}

function acwRectsOverlap(a, b) {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

ACW.generateTerrain = function () {
  var W = ACW.BOARD.widthIn, H = ACW.BOARD.heightIn;
  var zones = ACW.DEPLOYMENT_ZONES;
  var safeX0 = zones.union.x1 + 1;
  var safeX1 = zones.confederate.x0 - 1;

  var obstacles = [];

  // River (0-1): vertical band, kept clear of both deployment zones.
  var riverRect = null;
  if (Math.random() < 0.5) {
    var riverThickness = acwRand(1.5, 2.5);
    var riverX0 = acwRand(safeX0 + 2, safeX1 - riverThickness - 2);
    riverRect = { x0: riverX0, x1: riverX0 + riverThickness, y0: 0, y1: H };
    obstacles.push(riverRect);
  }

  // Road (0-1): horizontal band, perpendicular to the river.
  var roadRect = null;
  if (Math.random() < 0.5) {
    var roadThickness = acwRand(1.2, 2);
    var roadY0 = acwRand(4, H - roadThickness - 4);
    roadRect = { x0: 0, x1: W, y0: roadY0, y1: roadY0 + roadThickness };
    obstacles.push(roadRect);
  }

  // Crossings only matter if there's a river to cross: a bridge where the
  // road meets it (if there's a road), plus a ford elsewhere along it.
  var crossings = [];
  if (riverRect) {
    if (roadRect) {
      crossings.push({ rect: { x0: riverRect.x0, x1: riverRect.x1, y0: roadRect.y0, y1: roadRect.y1 }, kind: 'bridge' });
    }
    var fordHeight = acwRand(3, 5);
    var fordY0, fordAttempts = 0;
    do {
      fordY0 = acwRand(1, H - fordHeight - 1);
      fordAttempts++;
    } while (roadRect && fordAttempts < 20 && fordY0 + fordHeight > roadRect.y0 - 1 && fordY0 < roadRect.y1 + 1);
    crossings.push({ rect: { x0: riverRect.x0, x1: riverRect.x1, y0: fordY0, y1: fordY0 + fordHeight }, kind: 'ford' });
  }

  // Woods (always 1-2), town (0-1), lake/marsh (0-1): randomly sized/placed
  // rectangles, kept clear of the deployment zones and (mostly) clear of
  // each other and the river/road.
  function placeFeature(minW, maxW, minH, maxH) {
    var rect;
    for (var attempt = 0; attempt < 40; attempt++) {
      var w = acwRand(minW, maxW), h = acwRand(minH, maxH);
      var x0 = acwRand(safeX0, safeX1 - w);
      var y0 = acwRand(1, H - h - 1);
      rect = { x0: x0, x1: x0 + w, y0: y0, y1: y0 + h };
      var overlap = obstacles.some(function (o) { return acwRectsOverlap(rect, o); });
      if (!overlap) return rect;
    }
    return rect; // fallback: last attempt, even if it overlaps something
  }

  var woods = [];
  var woodsCount = 1 + Math.floor(Math.random() * 2); // 1-2 patches
  for (var i = 0; i < woodsCount; i++) {
    var woodsRect = placeFeature(4, 7, 6, 10);
    obstacles.push(woodsRect);
    woods.push(acwRectToPoly(woodsRect));
  }

  var town = [];
  if (Math.random() < 0.5) {
    var townRect = placeFeature(4, 6, 7, 10);
    obstacles.push(townRect);
    town.push(acwRectToPoly(townRect));
  }

  var marsh = [];
  if (Math.random() < 0.5) {
    var marshRect = placeFeature(3, 5, 5, 8);
    obstacles.push(marshRect);
    marsh.push(acwRectToPoly(marshRect));
  }

  return {
    woods: woods,
    town: town,
    marsh: marsh,
    river: riverRect ? [acwRectToPoly(riverRect)] : [],
    crossings: crossings,
    roads: roadRect ? [acwRectToPoly(roadRect)] : []
  };
};

ACW.TERRAIN = ACW.generateTerrain();

window.ACW = ACW;
