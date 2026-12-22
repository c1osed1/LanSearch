/* MAIN world: readable light-gray gridlines & labels for Chart.js canvases in dark theme */
(function () {
  try {
    function isDark() {
      return document.documentElement.getAttribute('data-theme') === 'dark';
    }
    function applyToChart(inst, dark) {
      if (!inst || !inst.options) return;
      const textCol = dark ? '#d0d0d0' : '#666666';
      const gridCol = dark ? 'rgba(200, 200, 200, 0.18)' : 'rgba(0, 0, 0, 0.1)';
      const zeroCol = dark ? 'rgba(200, 200, 200, 0.38)' : 'rgba(0, 0, 0, 0.25)';
      const opts = inst.options;

      // Legend & title (v2 & v3/v4)
      if (opts.legend) {
        opts.legend.labels = opts.legend.labels || {};
        opts.legend.labels.fontColor = textCol;
      }
      if (opts.title) opts.title.fontColor = textCol;
      if (opts.plugins) {
        if (opts.plugins.legend && opts.plugins.legend.labels) opts.plugins.legend.labels.color = textCol;
        if (opts.plugins.title) opts.plugins.title.color = textCol;
      }

      // Scales v2 (xAxes / yAxes)
      if (opts.scales) {
        for (const axisKey of ['xAxes', 'yAxes']) {
          if (Array.isArray(opts.scales[axisKey])) {
            for (const ax of opts.scales[axisKey]) {
              ax.gridLines = ax.gridLines || {};
              ax.gridLines.color = gridCol;
              ax.gridLines.zeroLineColor = zeroCol;
              ax.ticks = ax.ticks || {};
              ax.ticks.fontColor = textCol;
              if (ax.scaleLabel) ax.scaleLabel.fontColor = textCol;
            }
          }
        }
        // Scales v3/v4
        for (const [k, ax] of Object.entries(opts.scales)) {
          if (k === 'xAxes' || k === 'yAxes' || !ax || typeof ax !== 'object') continue;
          ax.grid = ax.grid || {};
          ax.grid.color = gridCol;
          ax.ticks = ax.ticks || {};
          ax.ticks.color = textCol;
        }
      }
      try { inst.update(0); } catch (_) { try { inst.update(); } catch (_) {} }
    }

    function syncAll() {
      const C = window.Chart;
      if (!C) return;
      const dark = isDark();
      const textCol = dark ? '#d0d0d0' : '#666666';
      const gridCol = dark ? 'rgba(200, 200, 200, 0.18)' : 'rgba(0, 0, 0, 0.1)';
      const zeroCol = dark ? 'rgba(200, 200, 200, 0.38)' : 'rgba(0, 0, 0, 0.25)';

      if (C.defaults) {
        if (C.defaults.global) {
          C.defaults.global.defaultFontColor = textCol;
          if (C.defaults.global.legend && C.defaults.global.legend.labels) {
            C.defaults.global.legend.labels.fontColor = textCol;
          }
        }
        if (C.defaults.scale) {
          if (C.defaults.scale.gridLines) {
            C.defaults.scale.gridLines.color = gridCol;
            C.defaults.scale.gridLines.zeroLineColor = zeroCol;
          }
          if (C.defaults.scale.ticks) C.defaults.scale.ticks.fontColor = textCol;
        }
        if ('color' in C.defaults) C.defaults.color = textCol;
        if ('borderColor' in C.defaults) C.defaults.borderColor = gridCol;
      }

      if (C.instances) {
        const list = Array.isArray(C.instances) ? C.instances : Object.values(C.instances);
        for (const inst of list) applyToChart(inst, dark);
      }
    }

    syncAll();
    setTimeout(syncAll, 600);
    setTimeout(syncAll, 1800);

    let timer = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(syncAll, 250);
    };
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(schedule).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme']
      });
      if (document.body) {
        new MutationObserver((muts) => {
          for (const m of muts) {
            for (const n of m.addedNodes) {
              if (n.nodeType === 1 && (n.tagName === 'CANVAS' || (n.querySelector && n.querySelector('canvas')))) {
                schedule();
                return;
              }
            }
          }
        }).observe(document.body, { childList: true, subtree: true });
      }
    }
  } catch (_) {}
})();
