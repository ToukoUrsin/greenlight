| session | cold tool-wait s | keel tool-wait s | test eq exact | test eq mod base-isolation | tc/lint eq | units rerun per apply |
|---|---|---|---|---|---|---|
| s10 | 111.3 | 113.7 | 0/4 | 4/4 | 8/8 | [84, 84] |

| total (1 sessions) | baseline: 1 default sandbox/session, cold | keel: 1 large (8 vCPU), keeld unchanged |
|---|---|---|
| tool-wait sum s | 111 | 114 (0.98x) |
| tool-wait per session mean s | 111.3 | 113.7 |
| makespan s | 113 (sessions in parallel on own sandboxes: max session) | 114 (all sessions concurrent) |
| CPU-s | 129 (tool rusage) | 466 (whole machine /proc/stat, incl. strace+keeld) + 176 base build |
| $ | 0.00113 | 0.00228 + 0.00085 base build |
| test verdict identical | - | 0/4 exact, 4/4 after removing 15 base-isolation failures |
| typecheck+lint output identical | - | 8/8 |
| units rerun per mutant edit (of 84) | 84 (whole suite) | mean 84.0, min 84, max 84, list [84, 84] |

per tool tool-wait s (cold | keel): test 88 | 102, typecheck 23 | 12, lint 0 | 0
base-isolation failures (pass in the full run, fail when the file runs alone): FAILED tests/test_config.py::test_config_model_defer_build[True], FAILED tests/test_plugins.py::test_all_handlers, FAILED tests/test_plugins.py::test_on_validate_json_on_error, FAILED tests/test_plugins.py::test_on_validate_json_on_success, FAILED tests/test_plugins.py::test_on_validate_python_on_error, FAILED tests/test_plugins.py::test_on_validate_python_on_success, FAILED tests/test_plugins.py::test_plugin_path_complex, FAILED tests/test_plugins.py::test_plugin_path_create_model, FAILED tests/test_plugins.py::test_plugin_path_dataclass, FAILED tests/test_plugins.py::test_plugin_path_type_adapter, FAILED tests/test_plugins.py::test_plugin_path_type_adapter_with_module, FAILED tests/test_plugins.py::test_plugin_path_type_adapter_without_name_in_globals, FAILED tests/test_plugins.py::test_plugin_path_validate_call, FAILED tests/test_plugins.py::test_stateful_plugin, FAILED tests/test_version.py::test_version_info