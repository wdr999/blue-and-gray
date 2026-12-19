// Small geometry helpers used by rules.js and ui.js.
var ACW = window.ACW || {};

ACW.geom = {
  dist: function (a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
  },

  // Ray-casting point-in-polygon test. polygon = [{x,y}, ...]
  pointInPolygon: function (pt, polygon) {
    var inside = false;
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      var xi = polygon[i].x, yi = polygon[i].y;
      var xj = polygon[j].x, yj = polygon[j].y;
      var intersect = ((yi > pt.y) !== (yj > pt.y)) &&
        (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  },

  pointInRect: function (pt, rect) {
    return pt.x >= rect.x0 && pt.x <= rect.x1 && pt.y >= rect.y0 && pt.y <= rect.y1;
  },

  // Sample N+1 evenly spaced points along a segment, inclusive of both ends.
  sampleSegment: function (a, b, steps) {
    var pts = [];
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return pts;
  },

  angleOf: function (from, to) {
    return Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
  },

  // Smallest absolute difference between two angles in degrees, 0-180.
  angleDiff: function (a1, a2) {
    var d = Math.abs(a1 - a2) % 360;
    return d > 180 ? 360 - d : d;
  },

  clamp: function (v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
};

window.ACW = ACW;
