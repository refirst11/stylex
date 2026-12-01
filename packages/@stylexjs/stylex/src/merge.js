/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 * @flow strict
 */

'use strict';

type StyleObject = { +[string]: mixed };
type InlineStyle = { [string]: string | number };
type MergeResult = [string, InlineStyle | null, string];
type Node = {
  map: WeakMap<StyleObject, Node> | void,
  result: MergeResult | void,
};

// Every property name gets a small integer id. A merge marks the ids it has
// seen with the current generation, so checking a key is one array read.
const ids: Map<string, number> = new Map();
const marks: Array<number> = [];
let generation = 0;

// Results of compiled-only calls, keyed by the path of style objects.
const roots: WeakMap<StyleObject, Node> = new WeakMap();
const root: Node = { map: roots, result: undefined };

// [id, className, id, className, ...] of big compiled styles that are read
// again on every call because an inline style follows them.
const shapes: WeakMap<
  StyleObject,
  Array<number | string | null>,
> = new WeakMap();

function walk(
  styles: $ReadOnlyArray<mixed>,
  parent: Node | void,
  create: boolean,
): Node | void {
  let node = parent;
  for (let i = 0; node !== undefined && i < styles.length; i++) {
    const style = styles[i];
    if (style) {
      if (Array.isArray(style)) {
        node = walk(style, node, create);
      } else {
        let map = node.map;
        // $FlowFixMe[incompatible-type] a truthy non-array style is an object
        let next = map && map.get(style);
        if (next === undefined && create) {
          if (map === undefined) {
            map = node.map = new WeakMap();
          }
          // $FlowFixMe[incompatible-type] only compiled-only calls create nodes
          map.set(style, (next = { map: undefined, result: undefined }));
        }
        node = next;
      }
    }
  }
  return node;
}

/**
 * Merges StyleX styles into [className, inlineStyle, debugString].
 * Later styles win, with the same output as styleq. Results of compiled
 * styles are cached by identity, so compiled style objects must never change.
 */
export function merge(styles: $ReadOnlyArray<mixed>): MergeResult {
  const found = walk(styles, root, false);
  return (found && found.result) || compute(styles, found);
}

function compute(
  styles: $ReadOnlyArray<mixed>,
  found: Node | void,
): MergeResult {
  generation++;
  let className = '';
  let inlineStyle: InlineStyle | null = null;
  let debugString = '';
  let compiledOnly = true;
  // $FlowFixMe[incompatible-type] other truthy values have no own keys
  const stack: Array<?StyleObject | $ReadOnlyArray<mixed>> = styles.slice();
  while (stack.length > 0) {
    const style = stack.pop();
    if (!style) {
      continue;
    }
    if (Array.isArray(style)) {
      for (let i = 0; i < style.length; i++) {
        // $FlowFixMe[incompatible-type] nested items are checked when popped
        stack.push(style[i]);
      }
      continue;
    }
    const css = style.$$css;
    const compiled = css != null;
    if (compiled && css !== true) {
      const debug = String(css);
      debugString = debugString ? debug + '; ' + debugString : debug;
    }
    let chunk = '';
    let subStyle: InlineStyle | null = null;
    const reread = compiled && !compiledOnly;
    let shape = reread ? shapes.get(style) : undefined;
    if (shape) {
      for (let i = 0; i < shape.length; i += 2) {
        // $FlowFixMe[incompatible-type] even entries are ids
        const id: number = shape[i];
        const value = shape[i + 1];
        if (marks[id] !== generation) {
          marks[id] = generation;
          if (typeof value === 'string') {
            chunk = chunk ? chunk + ' ' + value : value;
          }
        }
      }
    } else {
      if (reread) {
        shape = [];
      }
      for (const key in style) {
        const value = style[key];
        if (key === '$$css') {
        } else if (
          compiled
            ? typeof value === 'string' || value === null
            : value !== undefined
        ) {
          let id = ids.get(key);
          if (id === undefined) {
            ids.set(key, (id = ids.size));
            marks.push(0);
          }
          if (shape) {
            // $FlowFixMe[incompatible-type] only compiled styles record a shape
            shape.push(id, value);
          }
          if (marks[id] !== generation) {
            marks[id] = generation;
            if (typeof value === 'string' && compiled) {
              chunk = chunk ? chunk + ' ' + value : value;
            } else if (value != null) {
              if (subStyle === null) {
                const empty: InlineStyle = {};
                subStyle = empty;
              }
              // $FlowFixMe[incompatible-type] inline values are passed through as-is
              subStyle[key] = value;
            }
          }
        } else if (compiled) {
          console.error(
            `stylex: ${key} typeof ${String(value)} is not "string" or "null".`,
          );
        }
      }
      // Dynamic styles are new objects with few keys, so only big ones stay.
      if (shape && shape.length > 8) {
        shapes.set(style, shape);
      }
    }
    if (chunk) {
      className = className ? chunk + ' ' + className : chunk;
    }
    if (subStyle) {
      inlineStyle = inlineStyle ? { ...subStyle, ...inlineStyle } : subStyle;
    }
    compiledOnly = compiledOnly && compiled;
  }
  const result: MergeResult = [className, inlineStyle, debugString];
  if (compiledOnly) {
    // A first style seen once is only registered, so one-off calls stay cheap.
    // $FlowFixMe[incompatible-type] a compiled-only call starts with an object
    const first: ?StyleObject = styles[0];
    if (first && !roots.has(first)) {
      roots.set(first, { map: undefined, result: undefined });
    } else {
      const node = found || walk(styles, root, true);
      if (node) {
        node.result = result;
      }
    }
  }
  return result;
}
