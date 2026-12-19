// Autosave: keeps the game in progress in localStorage, so closing the app
// doesn't lose it.
var ACW = window.ACW || {};

(function () {
  // Named for this game: every app on the same github.io address shares storage.
  var KEY = 'blue-gray-save';
  var VERSION = 1; // bump if the shape of ACW.state changes incompatibly
  var discarded = false;

  ACW.save = {
    // screen is 'deployment' or 'battle'. A finished game is not kept.
    write: function (screen) {
      if (discarded) return;
      if (ACW.state.gameOver) { ACW.save.clear(); return; }
      try {
        localStorage.setItem(KEY, JSON.stringify({
          version: VERSION, screen: screen, state: ACW.state, terrain: ACW.TERRAIN
        }));
      } catch (err) {
        console.warn('Could not save the game:', err);
      }
    },

    // The saved game, or null if there is none that can be used.
    read: function () {
      try {
        var data = JSON.parse(localStorage.getItem(KEY));
        if (data && data.version === VERSION &&
            (data.screen === 'deployment' || data.screen === 'battle') &&
            data.state && Array.isArray(data.state.units) && data.terrain) {
          return data;
        }
      } catch (err) {
        console.warn('Could not read the saved game:', err);
      }
      return null;
    },

    clear: function () {
      try { localStorage.removeItem(KEY); } catch (err) { /* storage unavailable */ }
    },

    // For starting over: forget the game, and ignore any save still to come
    // from an AI step on a timer.
    discard: function () {
      discarded = true;
      ACW.save.clear();
    }
  };

  window.ACW = ACW;
})();
