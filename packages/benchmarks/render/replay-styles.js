/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

// Made-up styles for replaying the mix of stylex.props calls in two apps.

const STATIC_STYLES = 500;
const DYNAMIC_STYLES = 160;

const LENGTHS =
  'width height minWidth maxWidth minHeight maxHeight top left right bottom fontSize lineHeight letterSpacing rowGap columnGap borderTopWidth borderBottomWidth borderLeftWidth borderRightWidth outlineWidth outlineOffset textIndent paddingTop paddingBottom marginTop marginBottom'.split(
    ' ',
  );
const COLORS =
  'color backgroundColor borderTopColor borderBottomColor borderLeftColor borderRightColor outlineColor fill stroke caretColor textDecorationColor accentColor'.split(
    ' ',
  );
const PROPERTIES = [...LENGTHS, ...COLORS];

function createRandom(seed) {
  let x = (seed * 2654435761 + 7) >>> 0;
  return (max) => {
    x = (x ^ (x << 13)) >>> 0;
    x = (x ^ (x >>> 17)) >>> 0;
    x = (x ^ (x << 5)) >>> 0;
    return x % max;
  };
}

const isColor = (property) => COLORS.includes(property);
const randomColor = (random) =>
  '#' + (random(0xffffff) + 0x1000000).toString(16).slice(1);
const pickProperties = (random, count) => [
  ...new Set(
    Array.from({ length: count }, () => PROPERTIES[random(PROPERTIES.length)]),
  ),
];

function dynamicProperties() {
  const random = createRandom(2);
  return Array.from({ length: DYNAMIC_STYLES }, () =>
    pickProperties(random, 1 + random(3)),
  );
}

function replaySource() {
  const random = createRandom(1);
  const styles = [];
  for (let i = 0; i < STATIC_STYLES; i++) {
    const count = random(10) < 6 ? 1 + random(5) : 5 + random(14);
    const body = pickProperties(random, count).map((property) => {
      const value = isColor(property)
        ? JSON.stringify(randomColor(random))
        : 1 + random(200);
      return `${property}: ${random(10) < 2 ? 'null' : value}`;
    });
    styles.push(`s${i}: { ${body.join(', ')} }`);
  }
  dynamicProperties().forEach((properties, i) => {
    const params = properties.map((_, j) => `a${j}`).join(', ');
    const body = properties.map((property, j) => `${property}: a${j}`);
    styles.push(`d${i}: (${params}) => ({ ${body.join(', ')} })`);
  });
  return `import * as stylex from '@stylexjs/stylex';
export const styles = stylex.create({
  ${styles.join(',\n  ')}
});`;
}

// Calls recorded in two apps by henryqdineen:
// 1, 2 and 3+ compiled styles, no styles, a dynamic style last, a dynamic style
// with static ones after it
const APPS = {
  'app 1': [39849, 16856, 35222, 16113, 1554, 625],
  'app 2': [18473, 8329, 8162, 4043, 8499, 3594],
};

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

function call(props, { args, after, values, dynamic }) {
  return dynamic == null
    ? props(...args)
    : props(...args, dynamic(values[0], values[1], values[2]), ...after);
}

module.exports = { APPS, call, createCalls, replaySource };
