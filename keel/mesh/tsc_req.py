#!/usr/bin/env python3
"""files for the warm-typecheck request: the pinned repo's packages/math/src/point.ts with one injected type error.
default = body-only edit (a non-exported statement: the module's exported shape is unchanged, tsc rechecks one file);
"api" = an exported declaration is added (every dependent file is rechecked: the worst case, close to a full typecheck)."""
import json, os, sys
p = os.path.expanduser("~/excalidraw/packages/math/src/point.ts")
add = "\nexport const __keel_mesh: number = 'not a number';\n" if sys.argv[1:] == ["api"] else "\nconst __keel_mesh: number = 'not a number';\nvoid __keel_mesh;\n"
print(json.dumps({"/home/user/excalidraw/packages/math/src/point.ts": open(p).read() + add}))
