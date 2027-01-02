/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';
'use strict';

// Runs in the page. 'run' measures one case, so that cases don't affect each other.

const stylex = require('@stylexjs/stylex');
const { APPS, call, createCalls } = require('../render/replay-styles');

// 'performance.now' only has a resolution of 1 ms in some browsers
const SAMPLE_MS = 40;

const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];

const CASES = {
  'single style': ({ styles }) => stylex.props(styles.root),
  'merge 3 styles': ({ styles }) =>
    stylex.props(styles.root, styles.primary, styles.large),
  'merge 3 styles, first use': ({ styles }) =>
    stylex.props(
      { ...styles.root },
      { ...styles.primary },
      { ...styles.large },
    ),
  'conditional styles': ({ styles }, i) =>
    stylex.props(
      styles.root,
      i & 1 && styles.primary,
      i & 2 && styles.large,
      i & 4 && styles.disabled,
      [styles.text, i & 8 && styles.compact, i & 16 && styles.responsive],
    ),
  'dynamic styles': ({ styles, dynamic }, i) =>
    stylex.props(
      styles.root,
      dynamic.size(i & 255, 20),
      dynamic.spacing(i & 15),
    ),
  'dynamic styles, with :hover': ({ styles, dynamic }, i) =>
    stylex.props(styles.root, dynamic.hover(i & 1 ? 'red' : 'green')),
  'dynamic styles, with eight values': ({ styles, dynamic }, i) =>
    stylex.props(
      styles.root,
      dynamic.eightStates(
        'red',
        i % 10 === 0 ? null : 'green',
        'blue',
        'black',
        'gray',
        'pink',
        'gold',
        'navy',
      ),
    ),
};

function measureCase(fixture, name) {
  const fn = CASES[name];
  let i = 0;
  let used = 0;
  const time = (count) => {
    const start = performance.now();
    for (let n = 0; n < count; n++) {
      used += fn(fixture, i++).className.length;
    }
    return performance.now() - start;
  };
  let count = 200;
  while (time(count) < SAMPLE_MS) {
    count *= 2;
  }
  time(count);
  const samples = Array.from({ length: 5 }, () => time(count) / count);
  return { ns: median(samples) * 1e6, used };
}

function measureReplay(styles, app) {
  const calls = createCalls(styles, APPS[app]);
  const time = (passes) => {
    const start = performance.now();
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < calls.length; i++) {
        call(stylex.props, calls[i]);
      }
    }
    return (performance.now() - start) / passes;
  };
  const first = time(1);
  time(8);
  const warm = median(Array.from({ length: 9 }, () => time(4)));
  const output = calls.map((item) => {
    const { className = '', style = {} } = call(stylex.props, item);
    const entries = Object.entries(style).filter(([, v]) => v != null);
    return [className.trim().split(/\s+/).join(' '), entries.sort()];
  });
  return { first, warm, output: JSON.stringify(output) };
}

module.exports = {
  apps: Object.keys(APPS),
  cases: Object.keys(CASES),
  run: (data, kind, name) =>
    kind === 'replay'
      ? measureReplay(data.replay, name)
      : measureCase(data.fixture, name),
};
