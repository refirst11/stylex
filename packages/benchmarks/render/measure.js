/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

// Measures one bundle in its own process.
// node --expose-gc measure.js <bundle> <warm|html>
// node --expose-gc measure.js <bundle> first <case>
// node --expose-gc measure.js <bundle> replay <app> <style resolution>

const path = require('path');
const { createHash } = require('crypto');
const {
  DYNAMIC_STYLES,
  STATIC_STYLES,
  createRandom,
  dynamicProperties,
  isColor,
  randomColor,
} = require('./replay-styles');

const [bundle, mode, name, resolution] = process.argv.slice(2);
const {
  Fragment,
  cases,
  createElement,
  props,
  renderToString,
  replay,
} = require(path.resolve(bundle));

// The number of instances that css-in-js-bench renders, 1,000 by default
const INSTANCES = {
  'multifile-composition': 150,
  'multifile-shop': 400,
  'product-grid': 400,
  tabs: 150,
};

// Calls recorded in two apps by henryqdineen:
// 1, 2 and 3+ compiled styles, no styles, a dynamic style last, a dynamic style
// with static ones after it
const APPS = {
  'app 1': [39849, 16856, 35222, 16113, 1554, 625],
  'app 2': [18473, 8329, 8162, 4043, 8499, 3594],
};

const now = () => Number(process.hrtime.bigint()) / 1e6;
const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
const normalize = (className) => className.trim().split(/\s+/).join(' ');

function page(name) {
  const children = [];
  for (let i = 0; i < (INSTANCES[name] || 1000); i++) {
    children.push(createElement(Fragment, { key: i }, cases[name](i)));
  }
  return createElement('div', null, children);
}

function time(fn) {
  const start = now();
  fn();
  return now() - start;
}

function warm(fn) {
  const warmUntil = now() + 150;
  while (now() < warmUntil) {
    fn();
  }
  const times = [];
  const until = now() + 300;
  while (now() < until || times.length < 15) {
    times.push(time(fn));
  }
  return median(times);
}

function createCalls(styles, mix) {
  const random = createRandom(3);
  const properties = dynamicProperties();
  const pick = () =>
    styles[`s${Math.min(random(STATIC_STYLES), random(STATIC_STYLES))}`];
  const falsy = [false, undefined, null];

  const createSite = (kind) => {
    const count = [1, 2, 3 + random(3), 0, 1 + random(3), 1 + random(2)][kind];
    const fixed = Array.from({ length: count }, pick);
    const holes = kind === 3 ? 1 + random(3) : random(3);
    const dynamic = random(DYNAMIC_STYLES);
    const after = kind === 5 ? Array.from({ length: 1 + random(2) }, pick) : [];
    const nested = random(8) === 0;
    return () => {
      let args = fixed.slice();
      for (let i = 0; i < holes; i++) {
        args.splice(random(args.length + 1), 0, falsy[random(3)]);
      }
      if (nested && args.length > 1) {
        args = [args[0], args.slice(1)];
      }
      if (kind < 4) {
        return { args };
      }
      const values = properties[dynamic].map((property) => {
        if (random(20) === 0) {
          return null;
        }
        return isColor(property) ? randomColor(random) : `${random(500)}px`;
      });
      return { args, after, values, dynamic: styles[`d${dynamic}`] };
    };
  };

  const calls = [];
  mix.forEach((count, kind) => {
    const sites = Array.from(
      { length: Math.max(8, Math.round(count / 240)) },
      () => Array.from({ length: 8 }, createSite(kind)),
    );
    for (let i = 0; i < count; i++) {
      const site = Math.min(random(sites.length), random(sites.length));
      calls.push(sites[site][random(8)]);
    }
  });
  for (let i = calls.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [calls[i], calls[j]] = [calls[j], calls[i]];
  }
  return calls;
}

function call({ args, after, values, dynamic }) {
  return dynamic == null
    ? props(...args)
    : props(...args, dynamic(values[0], values[1], values[2]), ...after);
}

const used = () => {
  global.gc();
  global.gc();
  return process.memoryUsage().heapUsed / 1024;
};

const results = {};
if (mode === 'replay') {
  const calls = createCalls(replay[resolution], APPS[name]);
  const pass = () => {
    for (let i = 0; i < calls.length; i++) {
      call(calls[i]);
    }
  };
  const before = used();
  results.first = time(pass);
  const after = used();
  for (let i = 0; i < 8; i++) {
    pass();
  }
  results.warm = median(Array.from({ length: 11 }, () => time(pass)));
  results.memory = after - before;
  results.growth = used() - after;
  const hash = createHash('sha1');
  for (const item of calls) {
    const { className = '', style = {} } = call(item);
    const entries = Object.entries(style).filter(([, v]) => v != null);
    hash.update(JSON.stringify([normalize(className), entries.sort()]));
  }
  results.output = hash.digest('hex');
} else if (mode === 'first') {
  results[name] = time(() => renderToString(page(name)));
} else {
  for (const key of Object.keys(cases)) {
    const render = () => renderToString(page(key));
    if (mode === 'html') {
      const html = render().replace(
        /class="([^"]*)"/g,
        (_, className) => `class="${normalize(className)}"`,
      );
      results[key] = createHash('sha1').update(html).digest('hex');
    } else {
      results[key] = warm(render);
    }
  }
}
console.log(JSON.stringify(results));
