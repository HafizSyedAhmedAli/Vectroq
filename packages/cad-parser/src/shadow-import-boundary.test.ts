// Stage 3c-2c S2b-1a hardening: the shadow evaluation modules must stay disconnected from
// production. This is a repository-wide boundary test, not a list of known files:
//
//   * every production source file under `packages/` and `apps/` is discovered by walking the
//     tree, so a file added tomorrow is covered without touching this test;
//   * imports are read from the TypeScript syntax tree (already a root devDependency, no new
//     dependency), so comments and plain strings that merely MENTION a module never count;
//   * relative specifiers are RESOLVED against the importing file's directory and compared with
//     the real module paths, instead of matching literal text.
//
// Detected forms: static imports (default, named, namespace, side-effect, `import type`),
// `export ... from` and `export * from` re-exports, `import x = require()`, `require()` and
// `require.resolve()`, dynamic `import()`, and type-level `import("...")`. A dynamic import()
// or require() whose specifier is NOT a literal is reported when its source text names a shadow
// module (it cannot be resolved, so it is judged by what it spells).
//
// Production vs test: a file is NOT production when its name has a `.test.` / `.spec.` marker, is
// a vitest setup/config file, a `test-utils`/`testutil` helper, or sits in a `__tests__`,
// `__mocks__`, `e2e` or `fixtures` directory. Build output and dependency folders are skipped.
// The two shadow modules themselves are exempt by exact path (they import each other).
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

const SHADOW_MODULES = [
  "room-grid-shadow",
  "room-comparison",
  "parse-dxf-shadow",
] as const;
type ShadowModule = (typeof SHADOW_MODULES)[number];

// S2b-1b-ii: the opt-in wrapper is the ONE production module allowed to import the shadow
// implementation. It is a protected module itself (nothing else may import it, and it is still
// scanned), and its permission is exact: this file, these two targets, nothing else.
const WRAPPER_MODULE = "parse-dxf-shadow" as const;
const WRAPPER_MAY_IMPORT: readonly ShadowModule[] = [
  "room-grid-shadow",
  "room-comparison",
];
// The shadow implementation modules are skipped by exact path (they import each other).
const IMPLEMENTATION_MODULES = ["room-grid-shadow", "room-comparison"] as const;

const SOURCE_EXT = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".turbo",
  ".git",
]);
const TEST_DIRS = new Set(["__tests__", "__mocks__", "e2e", "fixtures"]);
const TEST_FILE =
  /(?:\.(?:test|spec)\.[^./]+$)|(?:^vitest\.(?:setup|config)\.)|(?:[.-]test-?utils?\.[^./]+$)|(?:^test-?utils?\.[^./]+$)|(?:\.testutil\.[^./]+$)/i;

const stripExt = (p: string) => p.replace(/\.(?:[cm]?[jt]s|[jt]sx)$/, "");

type ImportKind =
  | "import"
  | "export-from"
  | "import-equals"
  | "require"
  | "dynamic-import"
  | "type-import"
  | "dynamic-non-literal";

interface FoundImport {
  /** The literal specifier, or the expression's source text for a non-literal one. */
  specifier: string;
  kind: ImportKind;
}
export interface Violation extends FoundImport {
  /** Path relative to the scanned root. */
  file: string;
  module: ShadowModule;
}
export interface ScanResult {
  scanned: string[];
  violations: Violation[];
}

function scriptKind(file: string): ts.ScriptKind {
  if (/\.tsx$/.test(file)) return ts.ScriptKind.TSX;
  if (/\.jsx$/.test(file)) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** Every module specifier a source file refers to, from the syntax tree (never from raw text). */
export function importsOf(file: string, text: string): FoundImport[] {
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  );
  const out: FoundImport[] = [];
  const literal = (n: ts.Node | undefined): string | undefined =>
    n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
      ? n.text
      : undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const s = literal(node.moduleSpecifier);
      if (s !== undefined) out.push({ specifier: s, kind: "import" });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const s = literal(node.moduleSpecifier);
      if (s !== undefined) out.push({ specifier: s, kind: "export-from" });
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const s = literal(node.moduleReference.expression);
      if (s !== undefined) out.push({ specifier: s, kind: "import-equals" });
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isDynamic = callee.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire =
        (ts.isIdentifier(callee) && callee.text === "require") ||
        (ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === "require" &&
          callee.name.text === "resolve");
      if ((isDynamic || isRequire) && node.arguments.length > 0) {
        const arg = node.arguments[0];
        const s = literal(arg);
        if (s !== undefined)
          out.push({
            specifier: s,
            kind: isDynamic ? "dynamic-import" : "require",
          });
        else
          out.push({ specifier: arg.getText(sf), kind: "dynamic-non-literal" });
      }
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      const s = ts.isLiteralTypeNode(arg) ? literal(arg.literal) : undefined;
      if (s !== undefined) out.push({ specifier: s, kind: "type-import" });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/**
 * Which shadow module (if any) a specifier refers to. A relative specifier is resolved against
 * the importing file and must equal the real module path (so an unrelated `./room-comparison`
 * elsewhere is not a hit). A bare or aliased specifier cannot be resolved here, so it is judged
 * conservatively by its final path segment.
 */
export function shadowModuleOf(
  fromFile: string,
  imp: FoundImport,
  shadowSrcDir: string,
): ShadowModule | null {
  if (imp.kind === "dynamic-non-literal") {
    return SHADOW_MODULES.find((m) => imp.specifier.includes(m)) ?? null;
  }
  const spec = imp.specifier;
  if (
    spec.startsWith("./") ||
    spec.startsWith("../") ||
    spec === "." ||
    spec === ".."
  ) {
    const target = stripExt(resolve(dirname(fromFile), spec)).replace(
      /[\\/]index$/,
      "",
    );
    for (const m of SHADOW_MODULES)
      if (
        target === join(shadowSrcDir, m) ||
        target === join(shadowSrcDir, m, "index")
      )
        return m;
    return null;
  }
  const last = stripExt(spec.split(/[\\/]/).filter(Boolean).pop() ?? "");
  return SHADOW_MODULES.find((m) => m === last) ?? null;
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name) || TEST_DIRS.has(name)) continue;
      yield* walk(p);
    } else if (SOURCE_EXT.test(name) && !TEST_FILE.test(name)) {
      yield p;
    }
  }
}

/** Scans `<repoRoot>/packages` and `<repoRoot>/apps` for production imports of a shadow module. */
export function scanForShadowImports(
  repoRoot: string,
  shadowSrcDir: string,
): ScanResult {
  const own = new Set(
    IMPLEMENTATION_MODULES.map((m) => join(shadowSrcDir, `${m}.ts`)),
  );
  const wrapperFile = join(shadowSrcDir, `${WRAPPER_MODULE}.ts`);
  const scanned: string[] = [];
  const violations: Violation[] = [];
  for (const top of ["packages", "apps"]) {
    const dir = join(repoRoot, top);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      if (own.has(file)) continue;
      scanned.push(relative(repoRoot, file).split(sep).join("/"));
      for (const imp of importsOf(file, readFileSync(file, "utf8"))) {
        const module = shadowModuleOf(file, imp, shadowSrcDir);
        if (
          module &&
          file === wrapperFile &&
          WRAPPER_MAY_IMPORT.includes(module)
        )
          continue;
        if (module)
          violations.push({
            ...imp,
            file: relative(repoRoot, file).split(sep).join("/"),
            module,
          });
      }
    }
  }
  return { scanned, violations };
}

export const describeViolation = (v: Violation): string =>
  `${v.file}: ${v.kind} of "${v.specifier}" reaches ${v.module}`;

// ---------------------------------------------------------------------------------------------

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");

describe("S2b-1a shadow import boundary: the real repository", () => {
  const result = scanForShadowImports(repoRoot, here);

  it("no production file under packages/ or apps/ imports a shadow module", () => {
    expect(result.violations.map(describeViolation)).toEqual([]);
  });

  it("really scanned the production tree (the check is not vacuous)", () => {
    expect(result.scanned.length).toBeGreaterThan(50);
    expect(result.scanned).toContain("packages/cad-parser/src/parse-dxf.ts");
    expect(result.scanned).toContain("packages/cad-parser/src/line-plan.ts");
    expect(result.scanned.some((f) => f.startsWith("apps/web/src/"))).toBe(
      true,
    );
    expect(
      result.scanned.some((f) => f.startsWith("packages/boq-engine/")),
    ).toBe(true);
  });

  it("scans the wrapper (it is protected, not exempt) and finds it clean", () => {
    expect(result.scanned).toContain(
      "packages/cad-parser/src/parse-dxf-shadow.ts",
    );
  });

  it("the wrapper really imports the engine (the exemption is not vacuous) and index.ts does not export it", () => {
    const wrapper = readFileSync(join(here, "parse-dxf-shadow.ts"), "utf8");
    const mods = importsOf(join(here, "parse-dxf-shadow.ts"), wrapper)
      .map((i) => shadowModuleOf(join(here, "parse-dxf-shadow.ts"), i, here))
      .filter(Boolean);
    expect(mods).toContain("room-grid-shadow");
    const index = readFileSync(join(here, "index.ts"), "utf8");
    expect(index).not.toMatch(/shadow/);
  });

  it("excludes tests, test setup and the shadow implementation modules themselves", () => {
    expect(result.scanned.filter((f) => /\.(test|spec)\./.test(f))).toEqual([]);
    expect(result.scanned).not.toContain(
      "packages/cad-parser/src/room-grid-shadow.ts",
    );
    expect(result.scanned).not.toContain(
      "packages/cad-parser/src/room-comparison.ts",
    );
    expect(result.scanned).not.toContain(
      "packages/cad-parser/src/room-grid-shadow.test.ts",
    );
    expect(result.scanned).not.toContain(
      "packages/cad-parser/src/shadow-import-boundary.test.ts",
    );
    expect(
      result.scanned.filter((f) => /vitest\.(setup|config)/.test(f)),
    ).toEqual([]);
  });

  it("the shadow modules do exist where the guard expects them", () => {
    for (const m of SHADOW_MODULES)
      expect(existsSync(join(here, `${m}.ts`))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Proof that the guard works: isolated temporary projects, never a real production import.

const tmpRoots: string[] = [];
afterAll(() => {
  for (const r of tmpRoots) rmSync(r, { recursive: true, force: true });
});

/** Builds a throwaway repository: the two shadow modules plus the given files. */
function fixture(files: Record<string, string>): {
  root: string;
  shadowDir: string;
} {
  const root = mkdtempSync(join(tmpdir(), "shadow-boundary-"));
  tmpRoots.push(root);
  const shadowDir = join(root, "packages", "cad-parser", "src");
  const all: Record<string, string> = {
    "packages/cad-parser/src/room-grid-shadow.ts": `import { compareRooms } from "./room-comparison";\nexport const a = compareRooms;\n`,
    "packages/cad-parser/src/room-comparison.ts": `export const compareRooms = 1;\n`,
    ...files,
  };
  for (const [rel, body] of Object.entries(all)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
  }
  return { root, shadowDir };
}
const scan = (files: Record<string, string>) => {
  const f = fixture(files);
  return scanForShadowImports(f.root, f.shadowDir);
};
const A = "packages/cad-parser/src/prod.ts";

describe("S2b-1a shadow import boundary: the guard rejects what it must", () => {
  it("rejects a production file importing room-grid-shadow (every static form)", () => {
    const forms = [
      `import { runRoomGridShadow } from "./room-grid-shadow";`,
      `import runRoomGridShadow from "./room-grid-shadow";`,
      `import * as shadow from "./room-grid-shadow";`,
      `import "./room-grid-shadow";`,
      `import type { RoomGridShadowResult } from "./room-grid-shadow";`,
      `import {\n  runRoomGridShadow,\n  type RoomGridShadowResult,\n} from "./room-grid-shadow";`,
      `import { runRoomGridShadow } from "./room-grid-shadow.js";`,
      `import { runRoomGridShadow } from "./room-grid-shadow.ts";`,
      `import { runRoomGridShadow } from './room-grid-shadow';`,
    ];
    for (const src of forms) {
      const r = scan({ [A]: `${src}\nexport const x = 1;\n` });
      expect(r.violations.map(describeViolation), src).toEqual([
        `${A}: import of "${/["']([^"']+)["']/.exec(src.split("from").pop()!)![1]}" reaches room-grid-shadow`,
      ]);
    }
  });

  it("rejects a production file importing room-comparison", () => {
    for (const src of [
      `import { compareRooms } from "./room-comparison";`,
      `import type { RoomComparison } from "./room-comparison";`,
      `import * as c from "./room-comparison.js";`,
    ]) {
      const r = scan({ [A]: `${src}\n` });
      expect(r.violations).toHaveLength(1);
      expect(r.violations[0]).toMatchObject({
        file: A,
        module: "room-comparison",
      });
    }
  });

  it("rejects re-exports of either module", () => {
    for (const [src, module] of [
      [`export * from "./room-grid-shadow";`, "room-grid-shadow"],
      [
        `export { runRoomGridShadow } from "./room-grid-shadow";`,
        "room-grid-shadow",
      ],
      [`export * as shadow from "./room-grid-shadow";`, "room-grid-shadow"],
      [
        `export type { RoomComparison } from "./room-comparison";`,
        "room-comparison",
      ],
      [
        `export { compareRooms as c } from "./room-comparison.js";`,
        "room-comparison",
      ],
    ] as const) {
      const r = scan({ "packages/cad-parser/src/index.ts": `${src}\n` });
      expect(r.violations, src).toHaveLength(1);
      expect(r.violations[0]).toMatchObject({ kind: "export-from", module });
    }
  });

  it("rejects dynamic imports, require, import-equals and type-level imports", () => {
    const cases: [string, ImportKind, ShadowModule][] = [
      [
        `export const all = Promise.all([import("./room-grid-shadow")]);`,
        "dynamic-import",
        "room-grid-shadow",
      ],
      [
        `declare function lazy<T>(f: () => T): T;\nexport const L = lazy(() => import("./room-comparison"));`,
        "dynamic-import",
        "room-comparison",
      ],
      [
        `export const f = () => import("./room-grid-shadow");`,
        "dynamic-import",
        "room-grid-shadow",
      ],
      [
        `export async function f() { return (await import("./room-comparison")).compareRooms; }`,
        "dynamic-import",
        "room-comparison",
      ],
      [
        `export const f = () => import(\`./room-grid-shadow\`);`,
        "dynamic-import",
        "room-grid-shadow",
      ],
      [
        `const m = require("./room-comparison");\nexport default m;`,
        "require",
        "room-comparison",
      ],
      [
        `export const p = require.resolve("./room-grid-shadow");`,
        "require",
        "room-grid-shadow",
      ],
      [
        `import shadow = require("./room-grid-shadow");\nexport default shadow;`,
        "import-equals",
        "room-grid-shadow",
      ],
      [
        `export type T = import("./room-grid-shadow").RoomGridShadowResult;`,
        "type-import",
        "room-grid-shadow",
      ],
      [
        `export type T = typeof import("./room-comparison");`,
        "type-import",
        "room-comparison",
      ],
      [
        `const n = "room-grid-shadow";\nexport const f = () => import("./" + "room-grid-shadow");`,
        "dynamic-non-literal",
        "room-grid-shadow",
      ],
      [
        `export const f = (x: string) => import(\`./room-comparison\${x}\`);`,
        "dynamic-non-literal",
        "room-comparison",
      ],
    ];
    for (const [src, kind, module] of cases) {
      const r = scan({ [A]: `${src}\n` });
      expect(
        r.violations.map((v) => [v.kind, v.module]),
        src,
      ).toEqual([[kind, module]]);
    }
  });

  it("resolves relative paths from other directories (parent hops, other packages, index)", () => {
    const r = scan({
      "apps/web/src/deep/er/page.ts": `import { runRoomGridShadow } from "../../../../../packages/cad-parser/src/room-grid-shadow";`,
      "packages/other/src/x.ts": `export * from "../../cad-parser/src/room-comparison.js";`,
      "packages/cad-parser/src/sub/dir/y.ts": `import "../../room-grid-shadow";`,
    });
    expect(r.violations.map((v) => v.file).sort()).toEqual([
      "apps/web/src/deep/er/page.ts",
      "packages/cad-parser/src/sub/dir/y.ts",
      "packages/other/src/x.ts",
    ]);
  });

  it("rejects bare and aliased specifiers that name a shadow module", () => {
    const r = scan({
      "apps/web/src/a.ts": `import { runRoomGridShadow } from "@vectroq/cad-parser/src/room-grid-shadow";`,
      "apps/web/src/b.tsx": `import { compareRooms } from "@/lib/room-comparison";\nexport const B = () => null;`,
    });
    expect(r.violations.map((v) => [v.file, v.module])).toEqual([
      ["apps/web/src/a.ts", "room-grid-shadow"],
      ["apps/web/src/b.tsx", "room-comparison"],
    ]);
  });

  it("scans nested directories and brand-new packages with no list to maintain", () => {
    const r = scan({
      "packages/brand-new-pkg/src/a/b/c/d/e/deep.ts": `export * from "../../../../../../../cad-parser/src/room-grid-shadow";`,
      "apps/new-app/lib/more/x.mjs": `export * from "../../../../packages/cad-parser/src/room-comparison.js";`,
      "apps/web/src/components/ui/thing.tsx": `export const T = () => import("../../../../../packages/cad-parser/src/room-grid-shadow");`,
    });
    expect(r.violations.map((v) => v.file).sort()).toEqual([
      "apps/new-app/lib/more/x.mjs",
      "apps/web/src/components/ui/thing.tsx",
      "packages/brand-new-pkg/src/a/b/c/d/e/deep.ts",
    ]);
    expect(r.scanned).toContain("packages/brand-new-pkg/src/a/b/c/d/e/deep.ts");
  });

  it("the failure message names the offending file and module", () => {
    const r = scan({
      "apps/web/src/oops.ts": `import { compareRooms } from "../../../packages/cad-parser/src/room-comparison";`,
    });
    expect(r.violations.map(describeViolation)).toEqual([
      `apps/web/src/oops.ts: import of "../../../packages/cad-parser/src/room-comparison" reaches room-comparison`,
    ]);
  });
});

const W = "packages/cad-parser/src/parse-dxf-shadow.ts";

describe("S2b-1b-ii wrapper permission: exact and one-directional", () => {
  it("permits the wrapper to import the engine and comparison", () => {
    const r = scan({
      [W]: `import { a } from "./room-grid-shadow";\nimport { compareRooms } from "./room-comparison";\nexport const w = [a, compareRooms];`,
    });
    expect(r.scanned).toContain(W);
    expect(r.violations).toEqual([]);
  });

  it("permits the wrapper in every import form for the two permitted targets", () => {
    const r = scan({
      [W]: `import type { T } from "./room-grid-shadow";\nexport * from "./room-comparison";\nexport const l = () => import("./room-grid-shadow");`,
    });
    expect(r.violations).toEqual([]);
  });

  it("rejects any other production module importing the wrapper (every form)", () => {
    for (const src of [
      `import { parseDxfWithShadow } from "./parse-dxf-shadow";`,
      `import type { ShadowDiagnostic } from "./parse-dxf-shadow";`,
      `export * from "./parse-dxf-shadow";`,
      `export { parseDxfWithShadow } from "./parse-dxf-shadow";`,
      `export const f = () => import("./parse-dxf-shadow");`,
      `const m = require("./parse-dxf-shadow");\nexport default m;`,
      `export const p = require.resolve("./parse-dxf-shadow");`,
      `import w = require("./parse-dxf-shadow");\nexport default w;`,
    ]) {
      const r = scan({ [W]: `export const w = 1;`, [A]: src });
      expect(r.violations.map((v) => v.module)).toEqual(["parse-dxf-shadow"]);
    }
  });

  it("rejects index.ts re-exporting the wrapper", () => {
    const r = scan({
      [W]: `export const w = 1;`,
      "packages/cad-parser/src/index.ts": `export * from "./parse-dxf-shadow";`,
    });
    expect(r.violations).toHaveLength(1);
  });

  it("rejects another production module importing the engine, even beside the wrapper", () => {
    const r = scan({
      [W]: `import { a } from "./room-grid-shadow";\nexport const w = a;`,
      [A]: `import { a } from "./room-grid-shadow";\nexport const x = a;`,
      "packages/cad-parser/src/other.ts": `import { compareRooms } from "./room-comparison";\nexport const y = compareRooms;`,
    });
    expect(r.violations.map((v) => v.file).sort()).toEqual(
      [A, "packages/cad-parser/src/other.ts"].sort(),
    );
  });

  it("does not exempt a same-named file in another directory", () => {
    const r = scan({
      "apps/web/src/parse-dxf-shadow.ts": `import { a } from "../../../packages/cad-parser/src/room-grid-shadow";\nexport const w = a;`,
    });
    expect(r.violations.map((v) => v.file)).toEqual([
      "apps/web/src/parse-dxf-shadow.ts",
    ]);
  });

  it("rejects the wrapper importing itself or anything not on its list", () => {
    const r = scan({
      [W]: `import { w } from "./parse-dxf-shadow";\nexport const z = w;`,
    });
    expect(r.violations.map((v) => v.module)).toEqual(["parse-dxf-shadow"]);
  });
});

describe("S2b-1a shadow import boundary: the guard allows what it must", () => {
  it("allows the shadow modules' own tests, other tests, and test directories", () => {
    const r = scan({
      "packages/cad-parser/src/room-grid-shadow.test.ts": `import { runRoomGridShadow } from "./room-grid-shadow";`,
      "packages/cad-parser/src/room-comparison.test.ts": `import { compareRooms } from "./room-comparison";`,
      "packages/cad-parser/src/anything.spec.tsx": `import { compareRooms } from "./room-comparison";`,
      "apps/web/src/__tests__/t.ts": `import { compareRooms } from "../../../../packages/cad-parser/src/room-comparison";`,
      "apps/web/e2e/flow.ts": `import "../../../packages/cad-parser/src/room-grid-shadow";`,
      "packages/cad-parser/fixtures/f.ts": `import "../src/room-grid-shadow";`,
      "apps/web/vitest.setup.ts": `import "../../packages/cad-parser/src/room-grid-shadow";`,
      "apps/web/vitest.config.mts": `import "../../packages/cad-parser/src/room-comparison";`,
      "apps/web/src/test-utils.ts": `import "../../../packages/cad-parser/src/room-comparison";`,
    });
    expect(r.violations).toEqual([]);
    expect(
      r.scanned.filter((f) => /test|spec|e2e|fixtures|vitest/.test(f)),
    ).toEqual([]);
  });

  it("allows the two shadow modules to import each other", () => {
    const r = scan({});
    expect(r.violations).toEqual([]);
    expect(r.scanned).toEqual([]);
  });

  it("allows unrelated production imports, including look-alike names", () => {
    const r = scan({
      "packages/cad-parser/src/a.ts": `import { key } from "./room-grid";\nimport { roomsFromWallSegments } from "./line-plan";\nimport { planRoomTopology } from "./room-topology";\nexport const a = [key, roomsFromWallSegments, planRoomTopology];`,
      "packages/cad-parser/src/b.ts": `export * from "./room-topology";\nexport const lazy = () => import("./parse-dxf");\nconst fs = require("node:fs");\nexport default fs;`,
      // a DIFFERENT room-comparison, in another directory, imported relatively: not the shadow module
      "apps/web/src/room-comparison.ts": `export const unrelated = 1;`,
      "apps/web/src/uses.ts": `import { unrelated } from "./room-comparison";\nexport const u = unrelated;`,
      "apps/web/src/c.ts": `import { x } from "room-grid-shadow-ish";\nimport { y } from "./room-grid-shadows";\nexport const z = [x, y];`,
    });
    expect(r.violations.map(describeViolation)).toEqual([]);
    expect(r.scanned).toContain("apps/web/src/uses.ts");
  });

  it("ignores comments and plain strings that merely mention a shadow module", () => {
    const r = scan({
      [A]: [
        `// import { runRoomGridShadow } from "./room-grid-shadow";`,
        `/* export * from "./room-comparison"; */`,
        `/** see import("./room-grid-shadow") */`,
        `export const doc = 'import x from "./room-grid-shadow"';`,
        `export const tpl = \`require("./room-comparison")\`;`,
        `export const name = "room-grid-shadow";`,
      ].join("\n"),
    });
    expect(r.violations).toEqual([]);
  });

  it("does not look inside dependency or build directories", () => {
    const r = scan({
      "packages/cad-parser/node_modules/dep/index.ts": `import "../../src/room-grid-shadow";`,
      "packages/cad-parser/dist/room-grid-shadow.js": `export const a = 1;`,
      "packages/cad-parser/dist/consumer.js": `import "./room-grid-shadow.js";`,
      "apps/web/.next/server/x.js": `require("../../../packages/cad-parser/src/room-comparison");`,
    });
    expect(r.violations).toEqual([]);
    expect(r.scanned).toEqual([]);
  });

  it("a production JS file and a TSX file are scanned like TypeScript", () => {
    const r = scan({
      "apps/web/scripts/tool.mjs": `import "../../../packages/cad-parser/src/room-grid-shadow.js";`,
      "apps/web/src/page.tsx": `export default function P() { return <div/>; }\nimport "../../../packages/cad-parser/src/room-comparison";`,
    });
    expect(r.violations.map((v) => v.file).sort()).toEqual([
      "apps/web/scripts/tool.mjs",
      "apps/web/src/page.tsx",
    ]);
  });
});

describe("S2b-1a shadow import boundary: scanner internals", () => {
  it("importsOf reads syntax, not text", () => {
    expect(
      importsOf(
        "x.ts",
        `// import "a"\nimport b from "b";\nexport * from "c";\nconst d = import("d");`,
      ),
    ).toEqual([
      { specifier: "b", kind: "import" },
      { specifier: "c", kind: "export-from" },
      { specifier: "d", kind: "dynamic-import" },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// S2b-1b-iv: production code must not reach the offline evaluation harness
// (packages/boq-engine/eval) or any test-support module. Paths only: cad-parser gains no
// dependency on boq-engine.

/** Why a production import is forbidden, or null. */
function harnessReason(
  root: string,
  file: string,
  imp: FoundImport,
): string | null {
  // A computed specifier cannot be resolved, so it could spell anything.
  if (imp.kind === "dynamic-non-literal") return "non-literal import";
  const spec = imp.specifier;
  if (/^\.\.?(?:\/|$)/.test(spec)) {
    const target = relative(root, resolve(dirname(file), spec))
      .split(sep)
      .join("/");
    if (/^packages\/boq-engine\/eval(?:\/|$)/.test(target))
      return "evaluation harness";
  } else if (/(?:^|\/)(?:boq-engine\/eval|eval\/shadow)(?:\/|$)/.test(spec))
    return "evaluation harness";
  if (/(?:^|\/)__tests__(?:\/|$)|\.test\.[^/]*$/.test(spec))
    return "test module";
  return null;
}

function scanForHarnessImports(root: string): string[] {
  const out: string[] = [];
  for (const top of ["packages", "apps"]) {
    const dir = join(root, top);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const rel = relative(root, file).split(sep).join("/");
      // The harness may import itself.
      if (rel.startsWith("packages/boq-engine/eval/")) continue;
      for (const imp of importsOf(file, readFileSync(file, "utf8"))) {
        const why = harnessReason(root, file, imp);
        if (why) out.push(`${rel}: ${imp.kind} (${why})`);
      }
    }
  }
  return out.sort();
}

describe("S2b-1b-iv evaluation harness boundary", () => {
  const HELPER = "../eval/shadow/__tests__/capture.test.support"; // from boq-engine/src
  const PROD = "packages/boq-engine/src/prod.ts";

  it("holds in the real repository", () => {
    expect(scanForHarnessImports(repoRoot)).toEqual([]);
  });

  it.each([
    ["static", `import { captureForEvaluation } from "${HELPER}";`, "import"],
    ["side effect", `import "${HELPER}";`, "import"],
    ["import type", `import type { T } from "${HELPER}";`, "import"],
    ["re-export", `export * from "${HELPER}";`, "export-from"],
    ["named re-export", `export { a } from "${HELPER}";`, "export-from"],
    ["require", `const a = require("${HELPER}");`, "require"],
    ["require.resolve", `require.resolve("${HELPER}");`, "require"],
    ["import-equals", `import a = require("${HELPER}");`, "import-equals"],
    [
      "dynamic",
      `export const f = () => import("${HELPER}");`,
      "dynamic-import",
    ],
    [
      "type query",
      `export type T = typeof import("${HELPER}");`,
      "type-import",
    ],
    [
      "package path",
      `import a from "@vectroq/boq-engine/eval/shadow/__tests__/evaluate";`,
      "import",
    ],
  ])("rejects a %s import of the harness", (_name, source, kind) => {
    const { root } = fixture({ [PROD]: source });
    expect(scanForHarnessImports(root)).toEqual([
      `${PROD}: ${kind} (evaluation harness)`,
    ]);
  });

  it.each([
    [
      `export const f = () => import("../eval/" + "shadow/__tests__/evaluate");`,
    ],
    [`export const f = (p: string) => import(p);`],
    [`export const f = (p: string) => require(\`../eval/\${p}\`);`],
  ])("rejects the computed specifier in %s", (source) => {
    const { root } = fixture({ [PROD]: source });
    expect(scanForHarnessImports(root)).toEqual([
      `${PROD}: dynamic-non-literal (non-literal import)`,
    ]);
  });

  it("rejects apps and test-support modules too", () => {
    const { root } = fixture({
      "apps/web/src/a.ts": `import "../../../packages/boq-engine/eval/shadow/__tests__/dataset";`,
      "apps/web/src/b.ts": `import { x } from "./x.test.support";`,
    });
    expect(scanForHarnessImports(root)).toEqual([
      "apps/web/src/a.ts: import (evaluation harness)",
      "apps/web/src/b.ts: import (test module)",
    ]);
  });

  it("permits tests, the harness itself and ordinary imports", () => {
    const { root } = fixture({
      "packages/boq-engine/eval/shadow/__tests__/a.ts": `import "./capture.test.support";`,
      "packages/boq-engine/eval/tool.ts": `import "./shadow/__tests__/capture.test.support";`,
      "packages/boq-engine/src/a.test.ts": `import "${HELPER}";`,
      "packages/boq-engine/src/ok.ts": `import { a } from "./calculate-boq";\nexport const f = () => import("./material-quantities");`,
      "packages/cad-parser/src/uses-eval.ts": `import { x } from "./evaluate-shadow";`,
    });
    expect(scanForHarnessImports(root)).toEqual([]);
  });
});
