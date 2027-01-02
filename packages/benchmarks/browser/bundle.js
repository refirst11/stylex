/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';
'use strict';

// Bundles the browser cases with one version of StyleX.
// node bundle.js <output> <repo, for the tools> <plugin directory> <runtime directory>

const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const { replaySource } = require('../render/replay-styles');

const [output, repo, pluginDir, runtimeDir] = process.argv
  .slice(2)
  .map((arg) => path.resolve(arg));
const tools = createRequire(path.join(repo, 'packages/benchmarks/index.js'));
const babel = tools('@babel/core');
const pluginModule = require(pluginDir);
const plugin = pluginModule.default || pluginModule;

const fixture = path.join(__dirname, '../perf/fixtures/props-runtime.js');
const sources = { fixture: fs.readFileSync(fixture, 'utf8') };
sources.replay = replaySource();
const resolutions = ['application-order', 'property-specificity'];

const entry = `
const { run } = require(${JSON.stringify(path.join(__dirname, 'cases.js'))});
const data = { ${resolutions.map((name) => `'${name}': { fixture: require('fixture:${name}'), replay: require('replay:${name}').styles }`).join(', ')} };
globalThis.measure = (resolution, kind, name) => run(data[resolution], kind, name);
`;

tools('esbuild')
  .build({
    stdin: { contents: entry, resolveDir: path.dirname(output), loader: 'js' },
    outfile: output,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'stylex',
        setup(build) {
          build.onResolve({ filter: /^@stylexjs\/stylex$/ }, () => ({
            path: require.resolve(runtimeDir),
          }));
          build.onResolve({ filter: /^(fixture|replay):/ }, (args) => ({
            path: args.path,
            namespace: 'styles',
          }));
          build.onLoad({ filter: /.*/, namespace: 'styles' }, (args) => {
            const [kind, styleResolution] = args.path.split(':');
            const { code } = babel.transformSync(sources[kind], {
              filename: fixture,
              babelrc: false,
              configFile: false,
              plugins: [
                [
                  plugin,
                  {
                    dev: false,
                    runtimeInjection: false,
                    styleResolution,
                    unstable_moduleResolution: { type: 'haste' },
                  },
                ],
              ],
            });
            return { contents: code, resolveDir: __dirname };
          });
        },
      },
    ],
  })
  .catch(() => process.exit(1));
