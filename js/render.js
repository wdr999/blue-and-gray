// SVG rendering: terrain (static per board) and units/overlays (redrawn on change).
var ACW = window.ACW || {};

(function () {
  var SVGNS = 'http://www.w3.org/2000/svg';
  var S = ACW.SCALE;

  function el(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function polyPoints(poly) {
    return poly.map(function (p) { return (p.x * S) + ',' + (p.y * S); }).join(' ');
  }

  var render = {

    // Draws static terrain plus empty layers for units/overlays. Call once
    // per <svg> element. Returns nothing; layers are stashed on the element.
    initBoard: function (svg, opts) {
      opts = opts || {};
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      svg.appendChild(el('rect', {
        x: 0, y: 0, width: ACW.BOARD.widthIn * S, height: ACW.BOARD.heightIn * S,
        fill: '#e9e1c8', stroke: '#3a3a2e', 'stroke-width': 2, class: 'terrain-base'
      }));

      // Roads
      ACW.TERRAIN.roads.forEach(function (poly) {
        svg.appendChild(el('polygon', { points: polyPoints(poly), fill: '#c9b78f', stroke: '#a8925f', 'stroke-width': 1 }));
      });

      // River
      ACW.TERRAIN.river.forEach(function (poly) {
        svg.appendChild(el('polygon', { points: polyPoints(poly), fill: '#6ea8c9', stroke: '#3f7a9e', 'stroke-width': 1 }));
      });

      // Crossings (bridge/ford)
      ACW.TERRAIN.crossings.forEach(function (c) {
        var r = c.rect;
        var fill = c.kind === 'bridge' ? '#8a5a34' : '#bcd6a8';
        svg.appendChild(el('rect', {
          x: r.x0 * S, y: r.y0 * S, width: (r.x1 - r.x0) * S, height: (r.y1 - r.y0) * S,
          fill: fill, stroke: '#3a3a2e', 'stroke-width': 1
        }));
        var label = el('text', {
          x: ((r.x0 + r.x1) / 2) * S, y: ((r.y0 + r.y1) / 2) * S + 4,
          'text-anchor': 'middle', 'font-size': 10, fill: '#222', class: 'terrain-label'
        });
        label.textContent = c.kind === 'bridge' ? 'Bridge' : 'Ford';
        svg.appendChild(label);
      });

      // Woods
      ACW.TERRAIN.woods.forEach(function (poly) {
        svg.appendChild(el('polygon', { points: polyPoints(poly), fill: '#7fa06b', stroke: '#4d6b3b', 'stroke-width': 1 }));
        var minX = Math.min.apply(null, poly.map(function (p) { return p.x; }));
        var maxX = Math.max.apply(null, poly.map(function (p) { return p.x; }));
        var minY = Math.min.apply(null, poly.map(function (p) { return p.y; }));
        var maxY = Math.max.apply(null, poly.map(function (p) { return p.y; }));
        for (var i = 0; i < 8; i++) {
          var tx = minX + Math.random() * (maxX - minX);
          var ty = minY + Math.random() * (maxY - minY);
          svg.appendChild(el('circle', { cx: tx * S, cy: ty * S, r: 5, fill: '#4d6b3b', opacity: 0.7 }));
        }
      });

      // Marsh
      ACW.TERRAIN.marsh.forEach(function (poly) {
        svg.appendChild(el('polygon', { points: polyPoints(poly), fill: '#7a8f6a', stroke: '#5a6b4a', 'stroke-width': 1, 'stroke-dasharray': '4,3' }));
      });

      // Town
      ACW.TERRAIN.town.forEach(function (poly) {
        svg.appendChild(el('polygon', { points: polyPoints(poly), fill: '#c9a877', stroke: '#8a6d46', 'stroke-width': 1 }));
        var minX = Math.min.apply(null, poly.map(function (p) { return p.x; }));
        var maxX = Math.max.apply(null, poly.map(function (p) { return p.x; }));
        var minY = Math.min.apply(null, poly.map(function (p) { return p.y; }));
        var maxY = Math.max.apply(null, poly.map(function (p) { return p.y; }));
        for (var gx = minX + 1; gx < maxX - 1; gx += 2.5) {
          for (var gy = minY + 1; gy < maxY - 1; gy += 2.5) {
            svg.appendChild(el('rect', { x: gx * S, y: gy * S, width: 12, height: 12, fill: '#8a6d46', opacity: 0.6 }));
          }
        }
        var lbl = el('text', { x: ((minX + maxX) / 2) * S, y: minY * S - 4, 'text-anchor': 'middle', 'font-size': 11, fill: '#5a4a2e' });
        lbl.textContent = 'Town';
        svg.appendChild(lbl);
      });

      if (opts.showDeploymentZones) {
        var z = ACW.DEPLOYMENT_ZONES;
        svg.appendChild(el('rect', {
          x: z.union.x0 * S, y: z.union.y0 * S, width: (z.union.x1 - z.union.x0) * S, height: (z.union.y1 - z.union.y0) * S,
          fill: '#2f6fa8', opacity: 0.15, stroke: '#2f6fa8', 'stroke-dasharray': '6,4', 'stroke-width': 2
        }));
        svg.appendChild(el('rect', {
          x: z.confederate.x0 * S, y: z.confederate.y0 * S, width: (z.confederate.x1 - z.confederate.x0) * S, height: (z.confederate.y1 - z.confederate.y0) * S,
          fill: '#8a6d46', opacity: 0.15, stroke: '#8a6d46', 'stroke-dasharray': '6,4', 'stroke-width': 2
        }));
      }

      var unitsLayer = el('g', { id: 'units-layer' });
      var overlayLayer = el('g', { id: 'overlay-layer', 'pointer-events': 'none' });
      svg.appendChild(unitsLayer);
      svg.appendChild(overlayLayer);
      svg._unitsLayer = unitsLayer;
      svg._overlayLayer = overlayLayer;
    },

    drawUnits: function (svg, opts) {
      opts = opts || {};
      var layer = svg._unitsLayer;
      while (layer.firstChild) layer.removeChild(layer.firstChild);

      ACW.state.units.forEach(function (u) {
        if (u.eliminated) return;
        var typeDef = ACW.UNIT_TYPES[u.type];
        var cx = u.x * S, cy = u.y * S;
        var depthPx = typeDef.depthIn * S;
        var frontagePx = typeDef.frontageIn * S;
        var g = el('g', {
          transform: 'rotate(' + u.facing + ',' + cx + ',' + cy + ')',
          'data-unit-id': u.id,
          class: 'unit-group'
        });

        var isUnion = u.side === 'union';
        var fill = isUnion ? '#2f6fa8' : '#8a6d46';
        var isSelected = opts.selectedId === u.id;
        var isDimmed = opts.dimmedIds && opts.dimmedIds.indexOf(u.id) !== -1;
        var isTargetable = opts.targetableIds && opts.targetableIds.indexOf(u.id) !== -1;

        var rect = el('rect', {
          x: cx - depthPx / 2, y: cy - frontagePx / 2, width: depthPx, height: frontagePx,
          fill: fill, opacity: isDimmed ? 0.4 : 0.9,
          stroke: isSelected ? '#ffd23f' : (isTargetable ? '#e63946' : '#1a1a1a'),
          'stroke-width': (isSelected || isTargetable) ? 3 : 1
        });
        g.appendChild(rect);

        // Invisible, wider tap target for fingers.
        g.appendChild(el('rect', {
          x: cx - 16, y: cy - frontagePx / 2, width: 32, height: frontagePx,
          fill: 'transparent'
        }));

        // Facing indicator (small triangle pointing further "front")
        var tipX = cx + depthPx / 2 + 8;
        var trianglePoints = tipX + ',' + cy + ' ' + (cx + depthPx / 2) + ',' + (cy - 5) + ' ' + (cx + depthPx / 2) + ',' + (cy + 5);
        var triangle = el('polygon', { points: trianglePoints, fill: '#1a1a1a' });
        g.appendChild(triangle);

        var label = el('text', {
          x: cx, y: cy + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 'bold',
          fill: '#fff', transform: 'rotate(' + (-u.facing) + ',' + cx + ',' + cy + ')'
        });
        label.textContent = typeDef.abbrev;
        g.appendChild(label);

        var hitLabel = el('text', {
          x: cx, y: cy + frontagePx / 2 + 12, 'text-anchor': 'middle', 'font-size': 9,
          fill: '#1a1a1a', transform: 'rotate(' + (-u.facing) + ',' + cx + ',' + cy + ')'
        });
        hitLabel.textContent = u.hits + '/' + ACW.ELIMINATION_HITS;
        g.appendChild(hitLabel);

        // Chance Card effects only matter for whichever side's turn it
        // currently is (that's when the flags are set/consulted), so only
        // badge units on the active side.
        if (u.side === ACW.state.activeSide) {
          var badges = [];
          if (u.confusedThisTurn) badges.push('🌀');
          if (u.noAmmoThisTurn) badges.push('🚫');
          if (ACW.hasInitiativeBonus && ACW.hasInitiativeBonus(u)) badges.push('★');
          if (badges.length) {
            var badgeLabel = el('text', {
              x: cx, y: cy - frontagePx / 2 - 8, 'text-anchor': 'middle', 'font-size': 13,
              transform: 'rotate(' + (-u.facing) + ',' + cx + ',' + cy + ')'
            });
            badgeLabel.textContent = badges.join(' ');
            g.appendChild(badgeLabel);
          }
        }

        layer.appendChild(g);
      });
    },

    clearOverlay: function (svg) {
      var layer = svg._overlayLayer;
      while (layer.firstChild) layer.removeChild(layer.firstChild);
    },

    // baseRadiusIn is the move allowance guaranteed regardless of path (what
    // any off-road destination is capped at); roadRadiusIn, if larger, is
    // only reachable when the whole move stays on a road band.
    drawRangeCircle: function (svg, unit, baseRadiusIn, roadRadiusIn) {
      var layer = svg._overlayLayer;
      if (roadRadiusIn && roadRadiusIn > baseRadiusIn) {
        layer.appendChild(el('circle', {
          cx: unit.x * S, cy: unit.y * S, r: roadRadiusIn * S,
          fill: 'none', stroke: '#c9b78f', 'stroke-width': 1.5, 'stroke-dasharray': '2,5'
        }));
      }
      layer.appendChild(el('circle', {
        cx: unit.x * S, cy: unit.y * S, r: baseRadiusIn * S,
        fill: 'none', stroke: '#ffd23f', 'stroke-width': 2, 'stroke-dasharray': '5,4'
      }));
    },

    drawFieldOfFire: function (svg, unit, rangeIn, halfAngleDeg, full360) {
      var layer = svg._overlayLayer;
      var cx = unit.x * S, cy = unit.y * S, r = rangeIn * S;
      if (full360) {
        layer.appendChild(el('circle', { cx: cx, cy: cy, r: r, fill: '#e63946', opacity: 0.12, stroke: '#e63946', 'stroke-width': 1 }));
        return;
      }
      var a0 = (unit.facing - halfAngleDeg) * Math.PI / 180;
      var a1 = (unit.facing + halfAngleDeg) * Math.PI / 180;
      var x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
      var x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      var d = 'M ' + cx + ' ' + cy + ' L ' + x0 + ' ' + y0 + ' A ' + r + ' ' + r + ' 0 0 1 ' + x1 + ' ' + y1 + ' Z';
      layer.appendChild(el('path', { d: d, fill: '#e63946', opacity: 0.15, stroke: '#e63946', 'stroke-width': 1 }));
    },

    drawMarker: function (svg, pt, colorHex) {
      var layer = svg._overlayLayer;
      layer.appendChild(el('circle', { cx: pt.x * S, cy: pt.y * S, r: 5, fill: colorHex || '#ffd23f', stroke: '#1a1a1a', 'stroke-width': 1 }));
    }
  };

  ACW.render = render;
  window.ACW = ACW;
})();
