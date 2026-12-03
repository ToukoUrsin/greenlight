"""gen/pytest_keel.py: the pytest side of the language plugin (load with -p pytest_keel, PYTHONPATH=gen/).
KEEL_COV=<file>: coverage.py with one dynamic context per test FILE, including its collection (module import, module-level models);
   anything outside a test file (startup, conftest, package collectors) runs in context '' = global.
KEEL_STATS=<file>: pytest's own terminal stats {category: [nodeid]} + exit status, i.e. exactly what the -q summary counts."""
import json, os, pytest
_cov = None
if os.environ.get('KEEL_COV'):     # start at import of this plugin (-p is imported before entry-point plugins and conftest)
    import coverage
    _cov = coverage.Coverage(data_file=os.environ['KEEL_COV'], source=[os.getcwd()], omit=['*/.venv/*'], config_file=False)
    _cov.start(); _cov.switch_context('')
def pytest_collectstart(collector):
    if _cov: _cov.switch_context(os.path.relpath(str(collector.path)) if type(collector).__name__ == 'Module' else '')
@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_protocol(item, nextitem):
    if _cov: _cov.switch_context(os.path.relpath(str(item.path)))
    yield
    if _cov: _cov.switch_context('')
@pytest.hookimpl(trylast=True)
def pytest_terminal_summary(terminalreporter, exitstatus, config):
    if os.environ.get('KEEL_STATS'):
        st = {k: [getattr(r, 'nodeid', '') for r in v] for k, v in terminalreporter.stats.items() if k and k != 'warnings'}
        with open(os.environ['KEEL_STATS'], 'w') as f: json.dump(dict(exit=int(exitstatus), stats=st), f)
def pytest_unconfigure(config):
    if _cov: _cov.stop(); _cov.save()
