"""gen/pyselect.py: the Python side of the language plugin: which coverage lines an edit touches.
touched(old, new) -> (lines, why): base line numbers of the statements an edit changes (the line coverage.py records for them), or
why != None when the edit is structural (module/class scope, def header/decorator/signature, unparsable) -> caller falls back."""
import ast, difflib
def touched(old, new):
    a, b = old.split('\n'), new.split('\n')
    try: tree = ast.parse(old); ast.parse(new)
    except SyntaxError: return None, 'syntax error'
    lines = set()
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == 'equal': continue
        lines |= set(range(i1 + 1, i2 + 1)) if i2 > i1 else {i1, i1 + 1}       # insertion: both neighbours
    out = set()
    for ln in lines:
        stmt, func = None, None
        def walk(n, f):
            nonlocal stmt, func
            for c in ast.iter_child_nodes(n):
                if isinstance(c, ast.stmt) and c.lineno <= ln <= c.end_lineno:
                    stmt, func = c, f
                    walk(c, c if isinstance(c, (ast.FunctionDef, ast.AsyncFunctionDef)) else f)
                elif not isinstance(c, ast.stmt): walk(c, f)
        walk(tree, None)
        if stmt is None:
            if a[ln - 1].strip() == '' or a[ln - 1].strip().startswith('#') if ln - 1 < len(a) else True: continue
            return None, 'line %d outside any statement' % ln
        if func is None or stmt is func: return None, 'structural edit at line %d (module/class scope or def header)' % ln
        if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)): return None, 'nested def/class at line %d' % ln
        out.add(stmt.lineno)
    return sorted(out), None
