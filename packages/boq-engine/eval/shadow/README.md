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
- `out/report.json`: deterministic results. `out/timings.json`: timings and heap
  (heap is null unless Node runs with `--expose-gc`, and is only indicative).
- `__tests__/`: the harness code. The directory keeps it outside production: the
  existing shadow import boundary treats it as test code and is unchanged.
- `__tests__/capture.test.support.ts`: the only harness file that requests the
  shadow input capture. `shadow-capture.test.ts` allows that option only in files
  with `.test.` in the name.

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
is not a parser. Entity count, mode, unit trust, eligibility, doors, windows, arcs,
labels, rotation and near-axis count are derived and appear under `facts`.

## Annotation format

Annotate from the drawing in a CAD viewer, **before** looking at any parser output.

```json
{
  "schemaVersion": 1,
  "fixtureId": "client-a-ground-floor",
  "dxfSha256": "<sha256sum of the DXF>",
  "independentOfParserOutput": true,
  "measurementConvention": "centreline",
  "reviewer": { "name": "...", "date": "2027-01-05" },
  "rooms": [
    {
      "id": "kitchen",
      "label": "Kitchen",
      "classification": "room",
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

- `boundary` is in drawing units, as drawn, and must be rectilinear.
- `classification`: `room`, `courtyard`, `cavity`, `site_boundary` or `excluded`.
  Only `room` counts towards recall. Detections mostly inside `excluded` are ignored.
- `measurementConvention` (`centreline`, `inner-face`, `outer-face`) must equal the
  entry's `wallLinesRepresent`, otherwise the result is `NOT_COMPARABLE`.

## Reading results

- `legacyVsShadow` shows difference only. Agreement does not prove correctness.
- `groundTruth` shows accuracy. `MISSING`, `INVALID` and `NOT_COMPARABLE` are not passes.
- A detection matches a truth room at IoU >= 0.8 (a harness threshold, not a
  construction tolerance).
- BOQ totals use synthetic rates, so read them as relative differences only.

## Limitations

- Canonical rooms are read through the engine's `compare` test hook in a second
  run, checked against the wrapper's room count and area.
- Truth boundaries are rotated and scaled with the parser's unit and rotation.
- Only rectilinear rooms can be annotated.
- `nearAxisSegments` is the legacy parser's count after rotation correction, so it
  can include walls that were straight as drawn.
- Mode A, untrusted units and junction snapping are not compared.
