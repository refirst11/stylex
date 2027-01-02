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
const { APPS, call, createCalls } = require('./replay-styles');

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
      call(props, calls[i]);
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
    const { className = '', style = {} } = call(props, item);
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
