/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';
'use strict';

// Compares bundles in Chromium, Firefox and WebKit, and prints Markdown.
// node run.js <directory with Playwright> <release bundle> <base bundle> <patch bundle>

const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const { APPS } = require('../render/replay-styles');

const [playwrightDir, release, base, patch] = process.argv.slice(2);
const playwright = createRequire(path.resolve(playwrightDir, 'index.js'))(
  'playwright',
);
const bundles = Object.fromEntries(
  Object.entries({ release, base, patch }).map(([name, file]) => [
    name,
    fs.readFileSync(file, 'utf8'),
  ]),
);
const versions = Object.keys(bundles);
const ROUNDS = 3;
const resolutions = ['application-order', 'property-specificity'];
const cases = [
  'single style',
  'merge 3 styles',
  'merge 3 styles, first use',
  'conditional styles',
  'dynamic styles',
  'dynamic styles, with :hover',
  'dynamic styles, with eight values',
];

const median = (list) =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

// Each measurement gets a new page, and the versions take turns
async function repeat(browser, ...args) {
  const samples = Object.fromEntries(versions.map((name) => [name, []]));
  for (let round = 0; round < ROUNDS; round++) {
    for (let i = 0; i < versions.length; i++) {
      const version = versions[(i + round) % versions.length];
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.addScriptTag({ content: bundles[version] });
      samples[version].push(
        await page.evaluate((params) => globalThis.measure(...params), args),
      );
      await context.close();
    }
  }
  return samples;
}

function row(name, samples, key, digits) {
  const times = versions.map((version) =>
    median(samples[version].map((sample) => sample[key])),
  );
  return `| ${[name, ...times.map((t) => t.toFixed(digits)), (times[1] / times[2]).toFixed(2)].join(' | ')} |`;
}

const table = (title, rows) =>
  [
    `| ${title} | 0.19.2 | Base | Patch | Base / Patch |`,
    '| :--- | ---: | ---: | ---: | ---: |',
    ...rows,
  ].join('\n');

async function main() {
  const different = [];
  const sections = [];
  for (const name of ['chromium', 'firefox', 'webkit']) {
    const browser = await playwright[name].launch();
    const calls = [];
    const first = [];
    const warm = [];
    for (const resolution of resolutions) {
      for (const item of cases) {
        const samples = await repeat(browser, resolution, 'case', item);
        calls.push(row(`${item}, ${resolution}`, samples, 'ns', 1));
      }
      for (const app of Object.keys(APPS)) {
        const label = `${app}, ${resolution}`;
        const samples = await repeat(browser, resolution, 'replay', app);
        first.push(row(`${label}, first pass`, samples, 'first', 1));
        warm.push(row(`${label}, later passes`, samples, 'warm', 1));
        if (samples.base[0].output !== samples.patch[0].output) {
          different.push(`${label} (${name})`);
        }
      }
    }
    sections.push(`#### ${name} ${browser.version()}

${table('Replay, ms', [...first, ...warm])}

${table('ns per call', calls)}`);
    await browser.close();
  }
  console.log(`The replay has the mix of \`stylex.props\` calls that was recorded in two apps, with made-up styles. ${
    different.length === 0
      ? 'Base and Patch give the same output in all of them.'
      : `**Base and Patch give different output in: ${different.join('; ')}.**`
  }

${sections.join('\n\n')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
