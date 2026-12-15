# Fastest Nested JSON Flattener to Dotted CSV

[![make.fun bounty](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/janiyabautista613/nested-json-flattener-dec15/rank.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/janiyabautista613/nested-json-flattener-dec15/reward.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

Entry for the [make.fun bounty](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce):
flatten a JSON array of objects into a CSV table whose columns are the
dotted paths of every leaf field, sorted in JavaScript's default string
order. Arrays stay compact JSON, null and missing fields are empty
cells, empty objects name no column, and fields are quoted exactly
when they hold a comma, a double quote, a line feed or a carriage
return. Least CPU time wins.

## How it is fast

- `JSON.parse` decodes the input natively, resolving every escape.
- A trie of key paths caches each dotted column name once, instead of
  rebuilding `a.b.c` strings for every field of every row. A dotted
  key and the same nested path still merge into one column, and
  null-prototype nodes keep `__proto__` / `constructor` keys ordinary.
- Cells are escaped once and stored in two flat preallocated arrays
  (column id + text) with a row-start index, so sparse wide tables
  never pay a lookup per column per row.
- Each row's few cells are insertion sorted by sorted-column
  position and the line is built from cached comma runs for the
  empty gaps; dense narrow tables with short cells instead fill a
  reused row array and join it.
- One read, one parse, one joined write. Node.js standard library
  only, no dependencies.

## Run

The grader runs `node main.ts` (Node.js 22), which imports
`main.mjs`. Each run reads the single `<id>.in` file from
`MAKEFUN_INPUT_DIR` (default `/input`) and writes `<id>.out` to
`MAKEFUN_OUTPUT_DIR` (default `/output`).

## License

MIT — see [LICENSE](LICENSE).
