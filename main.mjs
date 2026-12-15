// SPDX-License-Identifier: MIT
// Fastest nested JSON flattener to dotted CSV.
//
// Design, from benchmarking the public practice case and synthetic
// versions of every hidden-test shape in the brief:
//   * JSON.parse does the decoding (native, and it resolves every
//     string escape exactly once).
//   * A trie of key paths replaces rebuilding "a.b.c" strings for
//     every field of every row: each distinct edge caches its full
//     dotted name, its child node, and its column id. The full name
//     is built once per edge, and a dotted key ("a.b") and the same
//     nested path (a -> b) still merge into one column because leaf
//     ids are resolved through the full name. Null-prototype nodes
//     keep keys like __proto__ and constructor ordinary.
//   * Cells are stored once, already CSV-escaped, in two flat
//     preallocated arrays (column id + text) with a row-start index,
//     so sparse tables never pay per-column lookups per row.
//   * After the header sort, each row's few cells are insertion
//     sorted by column position and the line is built from cached
//     comma runs for the empty gaps. Dense narrow tables instead
//     fill a reused row array and join it, unless sampled cells are
//     long (then the gap build avoids copying them twice).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const NEEDS_QUOTES = /[",\n\r]/;

// CSV field: quote exactly when it holds a comma, quote, LF or CR,
// doubling inner quotes. Nothing else is ever quoted.
function esc(s) {
  // Empty strings are common (and never need quoting), so skip the
  // regex scan for them entirely.
  if (s === '' || !NEEDS_QUOTES.test(s)) return s;
  return '"' + (s.includes('"') ? s.replaceAll('"', '""') : s) + '"';
}

// An array cell is its compact JSON.stringify text. That text can
// hold no literal LF or CR (they are escaped), so only a quote or a
// comma can force CSV quoting.
function escArray(s) {
  if (s.includes('"')) return '"' + s.replaceAll('"', '""') + '"';
  return s.includes(',') ? '"' + s + '"' : s;
}

// Flat cell storage, filled by walk().
let colIndex; // full dotted name -> discovery-order column id
let colNames; // discovery-order column names
let ids; // column id per cell
let vals; // escaped cell text per cell
let count; // cells stored so far

function walk(obj, node, prefix) {
  for (const key in obj) {
    const v = obj[key];
    let edge = node[key];
    if (edge === undefined) {
      edge = node[key] = {
        id: -1,
        child: null,
        name: prefix ? prefix + '.' + key : key,
      };
    }
    const t = typeof v;
    if (t === 'object' && v !== null && !Array.isArray(v)) {
      // Nested plain object: flatten into dotted columns. An empty
      // object simply contributes no fields and names no column.
      if (edge.child === null) edge.child = Object.create(null);
      walk(v, edge.child, edge.name);
    } else {
      let id = edge.id;
      if (id < 0) {
        id = colIndex[edge.name];
        if (id === undefined) {
          id = colNames.length;
          colIndex[edge.name] = id;
          colNames.push(edge.name);
        }
        edge.id = id;
      }
      ids[count] = id;
      vals[count] =
        t === 'string' ? esc(v)
        : t === 'number' ? '' + v // same text JSON.stringify writes
        : t === 'boolean' ? (v ? 'true' : 'false')
        : v === null ? '' // null is an empty cell, but names its column
        : escArray(JSON.stringify(v)); // arrays stay compact JSON
      count++;
    }
  }
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inputName = readdirSync(inputDir)[0];
const rows = JSON.parse(readFileSync(inputDir + '/' + inputName, 'utf8'));

colIndex = Object.create(null);
colNames = [];
const capacity = Math.min(rows.length * 16, 262144) + 16;
ids = new Array(capacity);
vals = new Array(capacity);
count = 0;
const starts = new Array(rows.length + 1);
const root = Object.create(null);
for (let i = 0; i < rows.length; i++) {
  starts[i] = count;
  walk(rows[i], root, '');
}
starts[rows.length] = count;
ids.length = count;
vals.length = count;

// Header: every column once, JavaScript's default string order
// (UTF-16 code units), which is exactly Array.prototype.sort().
colNames.sort();
const ncols = colNames.length;
const pos = new Array(ncols); // discovery id -> sorted position
for (let i = 0; i < ncols; i++) pos[colIndex[colNames[i]]] = i;

const parts = new Array(rows.length + 2);
const header = new Array(ncols);
for (let i = 0; i < ncols; i++) header[i] = esc(colNames[i]);
parts[0] = header.join(',');
parts[rows.length + 1] = ''; // final join adds the trailing LF

// Dense narrow tables: fill-and-join beats sorting each row, unless
// the cells are long. Sample a stride of cells to tell.
let dense = ncols <= 48 && count >= rows.length * ncols * 0.45;
if (dense && count > 0) {
  const step = Math.max(1, count >> 7);
  let sampledChars = 0;
  let sampled = 0;
  for (let i = 0; i < count; i += step) {
    sampledChars += vals[i].length;
    sampled++;
  }
  if (sampledChars > sampled * 24) dense = false;
}

if (dense) {
  const line = new Array(ncols);
  for (let r = 0; r < rows.length; r++) {
    // Cache the row bounds once: both the fill and the clear pass
    // below walk exactly this half-open cell range.
    const a = starts[r];
    const b = starts[r + 1];
    for (let i = a; i < b; i++) line[pos[ids[i]]] = vals[i];
    parts[r + 1] = line.join(','); // holes join as empty cells
    for (let i = a; i < b; i++) line[pos[ids[i]]] = undefined;
  }
} else {
  const commas = ['']; // commas[k] is a run of k commas, built lazily
  for (let r = 0; r < rows.length; r++) {
    const a = starts[r];
    const b = starts[r + 1];
    if (a === b) {
      // A row with no fields is a line of empty cells.
      parts[r + 1] = ncols > 0 ? (commas[ncols - 1] ??= ','.repeat(ncols - 1)) : '';
      continue;
    }
    // Remap to sorted positions while insertion sorting the row's
    // cells (rows hold few cells, so this beats a general sort).
    ids[a] = pos[ids[a]];
    for (let i = a + 1; i < b; i++) {
      const id = pos[ids[i]];
      const val = vals[i];
      let j = i - 1;
      while (j >= a && ids[j] > id) {
        ids[j + 1] = ids[j];
        vals[j + 1] = vals[j];
        j--;
      }
      ids[j + 1] = id;
      vals[j + 1] = val;
    }
    let line = (commas[ids[a]] ??= ','.repeat(ids[a])) + vals[a];
    let prev = ids[a];
    for (let i = a + 1; i < b; i++) {
      const gap = ids[i] - prev; // commas before this cell
      line += (commas[gap] ??= ','.repeat(gap)) + vals[i];
      prev = ids[i];
    }
    const trail = ncols - 1 - prev;
    if (trail > 0) line += commas[trail] ??= ','.repeat(trail);
    parts[r + 1] = line;
  }
}

const outputName = inputName.endsWith('.in')
  ? inputName.slice(0, -3) + '.out'
  : inputName + '.out';
writeFileSync(outputDir + '/' + outputName, parts.join('\n'));
