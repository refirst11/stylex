/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

// Compares bundles and prints Markdown.
// node run.js <release bundle> <base bundle> <patch bundle> <patch runtime with the release plugin>

const path = require('path');
const { execFileSync } = require('child_process');

const [release, base, patch, mixed] = process.argv.slice(2);
const bundles = { release, base, patch };

const median = (list) =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

const measure = (bundle, ...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ['--expose-gc', path.join(__dirname, 'measure.js'), bundle, ...args],
      { encoding: 'utf8' },
    ),
  );

// The versions take turns, so that a slow moment of the machine affects all of them
function repeat(versions, rounds, ...args) {
  const names = Object.keys(versions);
  const samples = Object.fromEntries(names.map((name) => [name, []]));
  for (let round = 0; round < rounds; round++) {
    for (const name of round % 2 ? [...names].reverse() : names) {
      samples[name].push(measure(versions[name], ...args));
    }
  }
  return samples;
}

function table(head, rows) {
  return [
    `| ${head.join(' | ')} |`,
    `| :--- |${' ---: |'.repeat(head.length - 1)}`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

const columns = ['0.19.2', 'Base', 'Patch'];

function renderTable(samplesOf) {
  return table(
    ['ms per page', ...columns, 'Base / Patch'],
    names.map((name) => {
      const samples = samplesOf(name);
      const times = Object.keys(bundles).map((version) =>
        median(samples[version].map((sample) => sample[name])),
      );
      return [
        name,
        ...times.map((t) => t.toFixed(3)),
        (times[1] / times[2]).toFixed(2),
      ];
    }),
  );
}

const html = { base: measure(base, 'html'), patch: measure(patch, 'html') };
const names = Object.keys(html.base);
const different = names.filter((name) => html.base[name] !== html.patch[name]);

const warm = repeat(bundles, 5, 'warm');
const replays = {};
for (const resolution of ['application-order', 'property-specificity']) {
  for (const app of ['app 1', 'app 2']) {
    replays[`${app}, ${resolution}`] = repeat(
      { ...bundles, mixed },
      5,
      'replay',
      app,
      resolution,
    );
  }
}
const replayNames = Object.keys(replays);
const replayTable = (title, key, unit) =>
  table(
    [title, ...columns, 'Patch, 0.19.2 plugin'],
    replayNames.map((name) => [
      name,
      ...Object.values(replays[name]).map(
        (samples) =>
          median(samples.map((sample) => sample[key])).toFixed(1) + unit,
      ),
    ]),
  );
const differentReplays = replayNames.filter(
  (name) => replays[name].base[0].output !== replays[name].patch[0].output,
);

const same = (list, all) =>
  list.length === 0
    ? `Base and Patch give the same output in all ${all.length}.`
    : `**Base and Patch give different output in: ${list.join('; ')}.**`;

console.log(`#### Server rendering

The StyleX cases of [css-in-js-bench](https://github.com/jantimon/css-in-js-bench), rendered with \`renderToString\`. ${same(different, names)}

**After warming up**

${renderTable(() => warm)}

**First render of each case in a new process**

${renderTable((name) => repeat(bundles, 11, 'first', name))}

#### Replay

The mix of \`stylex.props\` calls that was recorded in two apps, with made-up styles. ${same(differentReplays, replayNames)} The last column runs Patch with styles compiled by the 0.19.2 plugin, like a precompiled package.

${replayTable('First pass', 'first', ' ms')}

${replayTable('Later passes', 'warm', ' ms')}

${replayTable('Memory kept after the first pass', 'memory', ' KB')}

${replayTable('Memory added by 19 more passes', 'growth', ' KB')}`);
