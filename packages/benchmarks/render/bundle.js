/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

// Bundles the cases with one version of StyleX.
// node bundle.js <output> <repo, for the tools> <plugin directory> <runtime directory>

const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const { replaySource } = require('./replay-styles');

const [output, repo, pluginDir, runtimeDir] = process.argv
  .slice(2)
  .map((arg) => path.resolve(arg));
const tools = createRequire(path.join(repo, 'packages/benchmarks/index.js'));
const esbuild = tools('esbuild');
const babel = tools('@babel/core');
const pluginModule = require(pluginDir);
const plugin = pluginModule.default || pluginModule;

const fixtures = path.join(__dirname, 'fixtures/css-in-js-bench');
const cases = fs
  .readdirSync(fixtures)
  .filter((name) => fs.existsSync(path.join(fixtures, name, 'index.tsx')));
const resolutions = ['application-order', 'property-specificity'];

const compile = (code, filename, options) =>
  babel.transformSync(code, {
    filename,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [
      [
        plugin,
        {
          dev: false,
          runtimeInjection: false,
          unstable_moduleResolution: { type: 'commonJS', rootDir: fixtures },
          ...options,
        },
      ],
    ],
  }).code;

const entry = [
  "export { renderToString } from 'react-dom/server';",
  "export { createElement, Fragment } from 'react';",
  "export { props } from '@stylexjs/stylex';",
  ...cases.map(
    (name, i) =>
      `import case${i} from ${JSON.stringify(path.join(fixtures, name, 'index.tsx'))};`,
  ),
  `export const cases = { ${cases.map((name, i) => `${JSON.stringify(name)}: case${i}`).join(', ')} };`,
  ...resolutions.map(
    (name, i) => `import { styles as replay${i} } from 'replay:${name}';`,
  ),
  `export const replay = { ${resolutions.map((name, i) => `'${name}': replay${i}`).join(', ')} };`,
].join('\n');

esbuild
  .build({
    stdin: { contents: entry, resolveDir: path.dirname(output), loader: 'js' },
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'stylex',
        setup(build) {
          build.onResolve({ filter: /^@stylexjs\/stylex$/ }, () => ({
            path: require.resolve(runtimeDir),
          }));
          build.onResolve({ filter: /^react(-dom)?(\/|$)/ }, (args) =>
            args.importer.includes('node_modules')
              ? undefined
              : { path: tools.resolve(args.path) },
          );
          build.onResolve({ filter: /^replay:/ }, (args) => ({
            path: args.path.slice('replay:'.length),
            namespace: 'replay',
          }));
          build.onLoad({ filter: /.*/, namespace: 'replay' }, (args) => ({
            contents: compile(
              replaySource(),
              path.join(fixtures, 'replay.js'),
              {
                styleResolution: args.path,
              },
            ),
            resolveDir: fixtures,
          }));
          build.onLoad({ filter: /css-in-js-bench.*\.tsx?$/ }, (args) => ({
            contents: compile(fs.readFileSync(args.path, 'utf8'), args.path),
            loader: 'tsx',
          }));
        },
      },
    ],
  })
  .catch(() => process.exit(1));
