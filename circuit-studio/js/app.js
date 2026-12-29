'use strict';
(function (CS) {
  // 示範也是獨立專案，只能由使用者主動載入。
  CS.demoProject = () => ({
    seq: 100,
    comps: [
      { id: 'u1', type: 'uno', x: 60, y: 120, rot: 0, props: {} },
      { id: 'bb1', type: 'breadboard', x: 60, y: 400, rot: 0, props: { railSplit: false } },
      { id: 'led1', type: 'led', x: 170, y: 500, rot: 0, props: { color: 'red' } },
      { id: 'r1', type: 'resistor', x: 180, y: 540, rot: 0, props: { value: 220, span: 6, showLabel: true } }
    ],
    wires: [
      { id: 'w1', a: { c: 'u1', p: 'D13' }, b: { c: 'bb1', p: 'h10' }, color: '#f2b13c', bend: 0 },
      { id: 'w2', a: { c: 'u1', p: 'GND1' }, b: { c: 'bb1', p: 'h17' }, color: '#1d1f24', bend: 0 }
    ],
    code: CS.sim.EXAMPLES.blink
  });

  window.addEventListener('DOMContentLoaded', () => {
    CS.editor.init();
    CS.ui.init();
    CS.project.init();
    CS.exchange.init();
    CS.pcb.init();
  });
})(window.CS);
