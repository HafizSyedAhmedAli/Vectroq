# Shadow evaluation harness

Offline comparison of legacy Mode B room detection with the coordinate-canonicalized
shadow. Nothing here runs in the application.

```bash
pnpm --filter @vectroq/boq-engine eval:shadow   # writes eval/shadow/out/
pnpm --filter @vectroq/boq-engine test          # harness tests included
```

## Layout

- `inventory.json`: committed, synthetic fixtures only. Not real-world validation.
- `data/real/`: ignored by git. Put client drawings, annotations and
  `inventory.json` (same shape, `category: "real-architectural"`, repo-relative
  paths) here. Confirm you may use each drawing.
- `out/report.json`: deterministic, redacted results. `out/timings.json`: timings
  and heap (heap is null unless Node runs with `--expose-gc`; indicative only).
- `__tests__/`: the harness code, test and evaluation only.
  `shadow-import-boundary.test.ts` in cad-parser fails if production code imports
  anything from it, or uses a non-literal `import()` or `require()`.
- `__tests__/capture.test.support.ts`: the only harness file that requests the
  shadow input capture. `shadow-capture.test.ts` permits it by exact path.

## Privacy

`report.json` holds no room labels, annotation ids or reviewer names. Real
drawings appear as `real-001`, `real-002`, ... with no id, path or hash. It still
holds areas and counts, so check it before sharing. `EVAL_DETAILED=1` also writes
`out/report.detailed.local.json` with identifiers and labels. Keep that one local.
A run without the variable deletes it.

## Allowed files

| Category           | Drawings                                                                                | Annotations                  |
| ------------------ | --------------------------------------------------------------------------------------- | ---------------------------- |
| synthetic          | `packages/cad-parser/fixtures`, `apps/web/public/samples`, `eval/shadow/data/synthetic` | `eval/shadow/data/synthetic` |
| real-architectural | `eval/shadow/data/real`                                                                 | `eval/shadow/data/real`      |

Paths are repo-relative. Traversal, absolute paths and symlinks leaving these
directories are rejected. A bad drawing does not stop the others, but the run
fails at the end after writing the reports.

## Inventory entry

```json
{
  "id": "client-a-ground-floor",
  "path": "packages/boq-engine/eval/shadow/data/real/a.dxf",
  "category": "real-architectural",
  "confirmedUnit": "millimetre",
  "wallLinesRepresent": "centreline",
  "expectedRoomCount": null,
  "annotationPath": "packages/boq-engine/eval/shadow/data/real/a.truth.json",
  "knownLimitations": []
}
```

Set `expectedRoomCount` (`{ "value": 6, "source": "..." }`) only from a source that
is not a parser. `knownLimitations` is a note for whoever maintains the inventory; it
is not copied into reports. Entity count, mode, unit trust, eligibility, doors, windows, arcs,
labels, rotation and near-axis count are derived and appear under `facts`.

## Annotation format

Annotate from the drawing in a CAD viewer, **before** looking at any parser output.

```json
{
  "schemaVersion": 2,
  "fixtureId": "client-a-ground-floor",
  "dxfSha256": "<sha256sum of the DXF>",
  "independentOfParserOutput": true,
  "drawingUnit": "millimetre",
  "measurementConvention": "centreline",
  "reviewer": { "name": "...", "date": "2027-01-05" },
  "rooms": [
    {
      "id": "kitchen",
      "label": "Kitchen",
      "classification": "room",
      "roomType": "kitchen",
      "boundary": [
        { "x": 0, "y": 0 },
        { "x": 3000, "y": 0 },
        { "x": 3000, "y": 4000 },
        { "x": 0, "y": 4000 }
      ],
      "referenceAreaSqFt": 129.17,
      "confidence": "high",
      "notes": ""
    }
  ]
}
```

- `dxfSha256` is the hash of the file's bytes, so any encoding works.
- `drawingUnit` must be established independently (title block, a known
  dimension). If the parser uses another unit, the result is `NOT_COMPARABLE`.
- `boundary` is in drawing units, as drawn (not rotated), and rectilinear.
- `classification`: `room`, `courtyard`, `cavity`, `site_boundary` or `excluded`.
  Only `room` counts towards recall. Annotate genuine small rooms as `room`.
- `roomType` (rooms only): `bathroom`, `kitchen`, `bedroom`, `living_general` or
  `other_unknown`. The parser has `general` for the last three.
- `measurementConvention` (`centreline`, `inner-face`, `outer-face`) must equal the
  entry's `wallLinesRepresent`, otherwise the result is `NOT_COMPARABLE`.

## Reading results

`legacyVsShadow` and `boq` show difference, not accuracy. Only `groundTruth`
shows accuracy, and only `SCORED` counts. `MISSING`, `ANNOTATION_PATH_REJECTED`,
`ANNOTATION_FILE_MISSING`, `ANNOTATION_UNREADABLE`, `INVALID` and
`NOT_COMPARABLE` are not passes.

### Scoring

- Every detection is matched first, whatever its size. Each matches once.
- An unmatched detection is a false positive, slivers (under 1 sq ft) included.
- An unmatched detection is ignored only if exclusions cover over half of it and
  annotated rooms at most 10%. Other overlaps are kept and listed in
  `reviewNotes` for a reviewer.
- F1 is `2 * matched / (reference + detected)`.

| Reference rooms | Detections | Precision          | Recall             | F1                                          |
| --------------- | ---------- | ------------------ | ------------------ | ------------------------------------------- |
| some            | none       | undefined (`null`) | 0                  | 0                                           |
| none            | some       | 0                  | undefined (`null`) | 0                                           |
| none            | none       | undefined          | undefined          | undefined, counted in `f1UndefinedFixtures` |

- `areaError` covers matched rooms only; `notIncluded` says what it leaves out.
- `roomTypes` has a confusion matrix for matched rooms, with unmatched ones
  separate. `boqRoomTotals` splits the wet-area and bathroom-count differences
  by cause.

### Thresholds and tolerance

| Variable           | Default             |
| ------------------ | ------------------- |
| `EVAL_IOU`         | `0.8` (provisional) |
| `EVAL_IOU_SWEEP`   | `0.6,0.7,0.8,0.9`   |
| `EVAL_BOQ_ABS_TOL` | `0.000001`          |
| `EVAL_BOQ_REL_TOL` | `0.000000001`       |

Thresholds must be above 0.5 and at most 1. `sensitivity` scores each one.
The BOQ tolerance only removes floating-point noise. Small real differences, such
as from coordinate quantization, are still reported as changed.

BOQ costs use synthetic rates. Absolute and percentage cost differences both
depend on the rates chosen, so neither predicts a real estimate. `shadowPathShell`
checks that the shadow wrapper returned the same walls and openings as the
baseline parse.

## Limitations

- Canonical rooms are read through the engine's `compare` test hook in a second
  run, checked against the wrapper's room count and area.
- Alignment is not fully independent: on a rotated drawing, truth boundaries are
  turned by the parser's rotation estimate (`alignment.fullyIndependent: false`).
- Only rectilinear rooms can be annotated.
- `nearAxisSegments` is the legacy parser's count after rotation correction, so it
  can include walls that were straight as drawn.
- Mode A, untrusted units and junction snapping are not compared.
