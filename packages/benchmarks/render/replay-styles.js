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

module.exports = {
  STATIC_STYLES,
  DYNAMIC_STYLES,
  createRandom,
  dynamicProperties,
  isColor,
  randomColor,
  replaySource,
};
