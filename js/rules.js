// Implements the rules from "Chapter 15, American Civil War Wargames Rules":
// movement/terrain restrictions, field of fire, and casualty resolution.
var ACW = window.ACW || {};
var geom = ACW.geom;

ACW.rules = {

  isInAnyPolygon: function (pt, polygons) {
    for (var i = 0; i < polygons.length; i++) {
      if (geom.pointInPolygon(pt, polygons[i])) return true;
    }
    return false;
  },

  isInWoods: function (pt) { return ACW.rules.isInAnyPolygon(pt, ACW.TERRAIN.woods); },
  isInTown: function (pt) { return ACW.rules.isInAnyPolygon(pt, ACW.TERRAIN.town); },
  isInMarsh: function (pt) { return ACW.rules.isInAnyPolygon(pt, ACW.TERRAIN.marsh); },
  isInRiverBand: function (pt) { return ACW.rules.isInAnyPolygon(pt, ACW.TERRAIN.river); },
  isOnRoad: function (pt) { return ACW.rules.isInAnyPolygon(pt, ACW.TERRAIN.roads); },

  isInCover: function (pt) {
    return ACW.rules.isInWoods(pt) || ACW.rules.isInTown(pt);
  },

  isInAnyCrossing: function (pt) {
    var crossings = ACW.TERRAIN.crossings;
    for (var i = 0; i < crossings.length; i++) {
      if (geom.pointInRect(pt, crossings[i].rect)) return true;
    }
    return false;
  },

  isOnBoard: function (pt) {
    return pt.x >= 0 && pt.x <= ACW.BOARD.widthIn && pt.y >= 0 && pt.y <= ACW.BOARD.heightIn;
  },

  // The four corners of a unit's footprint (depthIn x frontageIn) centred at
  // `center` and rotated to `facingDeg`.
  footprintCorners: function (center, typeDef, facingDeg) {
    var hd = typeDef.depthIn / 2, hf = typeDef.frontageIn / 2;
    var local = [{ x: -hd, y: -hf }, { x: hd, y: -hf }, { x: hd, y: hf }, { x: -hd, y: hf }];
    var rad = facingDeg * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    return local.map(function (p) {
      return { x: center.x + p.x * cos - p.y * sin, y: center.y + p.x * sin + p.y * cos };
    });
  },

  // Whether a unit's whole footprint (not just its centre) would land on
  // the table at the given position/facing.
  footprintFitsOnBoard: function (center, typeDef, facingDeg) {
    var corners = ACW.rules.footprintCorners(center, typeDef, facingDeg);
    return corners.every(function (c) {
      return c.x >= -0.01 && c.x <= ACW.BOARD.widthIn + 0.01 &&
        c.y >= -0.01 && c.y <= ACW.BOARD.heightIn + 0.01;
    });
  },

  // Checks a straight-line move from `from` to `to` for a given unit against
  // all terrain rules and other units. Returns {ok, reason, usedRoad}.
  validateMovePath: function (unitType, from, to, allUnits, selfId) {
    var typeDef = ACW.UNIT_TYPES[unitType];
    var samples = geom.sampleSegment(from, to, 24);

    if (!ACW.rules.isOnBoard(to)) {
      return { ok: false, reason: 'Destination is off the table.' };
    }

    var allOnRoad = true;
    for (var i = 0; i < samples.length; i++) {
      var pt = samples[i];

      if (ACW.rules.isInMarsh(pt)) {
        return { ok: false, reason: 'Marshland and lakes are impassable.' };
      }

      if (ACW.rules.isInRiverBand(pt) && !ACW.rules.isInAnyCrossing(pt)) {
        return { ok: false, reason: 'Rivers may only be crossed via a bridge or ford.' };
      }

      if (ACW.rules.isInWoods(pt) && !typeDef.canEnterWoodsOrTown) {
        return { ok: false, reason: typeDef.label + ' may not enter woods.' };
      }

      if (!ACW.rules.isOnRoad(pt)) allOnRoad = false;
    }

    // Town: only restricts *ending* the move inside it, not passing through.
    if (ACW.rules.isInTown(to) && !typeDef.canEnterWoodsOrTown) {
      return { ok: false, reason: typeDef.label + ' may not end its move in a town.' };
    }

    // A unit may not end its move within another unit's footprint (approximated
    // as a circle of radius = half its frontage); passing through the space a
    // unit currently occupies mid-move is fine as long as it isn't the endpoint.
    var movingRadius = typeDef.frontageIn / 2;
    for (var u = 0; u < allUnits.length; u++) {
      var other = allUnits[u];
      if (other.id === selfId || other.eliminated) continue;
      var otherDef = ACW.UNIT_TYPES[other.type];
      var minDist = movingRadius + otherDef.frontageIn / 2;
      if (geom.dist(to, { x: other.x, y: other.y }) < minDist) {
        return { ok: false, reason: 'Destination overlaps another unit — pick a different spot.' };
      }
    }

    var distance = geom.dist(from, to);
    var allowance = typeDef.move + (allOnRoad ? ACW.ROAD_BONUS : 0);
    if (distance > allowance + 0.01) {
      return { ok: false, reason: 'Move exceeds allowance (' + allowance + '").' };
    }

    return { ok: true, usedRoad: allOnRoad, distance: distance, allowance: allowance };
  },

  // Field of fire check: range + 45-degree frontal arc (360 if shooter is in a town).
  isValidTarget: function (shooter, target) {
    var typeDef = ACW.UNIT_TYPES[shooter.type];
    var d = geom.dist(shooter, target);
    if (d > typeDef.range + 0.01) {
      return { ok: false, reason: 'Target is out of range (' + typeDef.range + '").' };
    }
    var shooterInTown = ACW.rules.isInTown(shooter);
    if (!shooterInTown) {
      var bearing = geom.angleOf(shooter, target);
      var diff = geom.angleDiff(bearing, shooter.facing);
      if (diff > ACW.FIELD_OF_FIRE_HALF_ANGLE + 0.01) {
        return { ok: false, reason: 'Target is outside the 45° field of fire.' };
      }
    }
    return { ok: true };
  },

  // Rolls a d6 and applies the shooter's die modifier, floored at 0.
  rollShot: function (shooterType) {
    var typeDef = ACW.UNIT_TYPES[shooterType];
    var roll = 1 + Math.floor(Math.random() * 6);
    var hits = Math.max(0, roll + typeDef.dieMod);
    return { roll: roll, hits: hits };
  },

  // Cover halves hits, rounded in favour of the shooter (i.e. rounded up).
  applyCover: function (hits, targetInCover) {
    return targetInCover ? Math.ceil(hits / 2) : hits;
  }
};

window.ACW = ACW;
