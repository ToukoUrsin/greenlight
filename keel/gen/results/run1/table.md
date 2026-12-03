| session | cold tool-wait s | keel tool-wait s | test eq exact | test eq mod base-isolation | tc/lint eq | units rerun per apply |
|---|---|---|---|---|---|---|
| s0 | 119.7 | 834.2 | 0/4 | 4/4 | 8/8 | [84, 84] |
| s1 | 108.6 | 850.2 | 0/4 | 4/4 | 8/8 | [84, 84] |
| s2 | 110.6 | 852.3 | 0/4 | 4/4 | 8/8 | [84, 84] |
| s3 | 111.5 | 853.3 | 0/4 | 3/4 | 8/8 | [84, 84] |
| s4 | 101.4 | 826.7 | 0/4 | 3/4 | 8/8 | [84, 84] |
| s5 | 249.3 | 849.0 | 0/4 | 4/4 | 8/8 | [84, 84] |
| s6 | 252.5 | 855.5 | 0/4 | 4/4 | 8/8 | [84, 84] |
| s7 | 264.0 | 855.0 | 0/4 | 4/4 | 8/8 | [84, 84] |
| s8 | 169.5 | 1001.2 | 0/4 | 2/4 | 8/8 | [84, 84] |
| s9 | 240.7 | 853.9 | 0/4 | 4/4 | 8/8 | [84, 84] |

| total (10 sessions) | baseline: 1 default sandbox/session, cold | keel: 1 large (8 vCPU), keeld unchanged |
|---|---|---|
| tool-wait sum s | 1728 | 8631 (0.20x) |
| tool-wait per session mean s | 172.8 | 863.1 |
| makespan s | 265 (sessions in parallel on own sandboxes: max session) | 1001 (all sessions concurrent) |
| CPU-s | 2003 (tool rusage) | 6269 (whole machine /proc/stat, incl. strace+keeld) + 190 base build |
| $ | 0.01742 | 0.02002 + 0.00090 base build |
| test verdict identical | - | 0/40 exact, 36/40 after removing 14 base-isolation failures |
| typecheck+lint output identical | - | 80/80 |
| units rerun per mutant edit (of 84) | 84 (whole suite) | mean 84.0, min 84, max 84, list [84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84] |

per tool tool-wait s (cold | keel): test 1407 | 8322, typecheck 320 | 290, lint 1 | 20
base-isolation failures (pass in the full run, fail when the file runs alone): FAILED tests/test_config.py::test_config_model_defer_build[True], FAILED tests/test_plugins.py::test_all_handlers, FAILED tests/test_plugins.py::test_on_validate_json_on_error, FAILED tests/test_plugins.py::test_on_validate_json_on_success, FAILED tests/test_plugins.py::test_on_validate_python_on_error, FAILED tests/test_plugins.py::test_on_validate_python_on_success, FAILED tests/test_plugins.py::test_plugin_path_complex, FAILED tests/test_plugins.py::test_plugin_path_create_model, FAILED tests/test_plugins.py::test_plugin_path_dataclass, FAILED tests/test_plugins.py::test_plugin_path_type_adapter, FAILED tests/test_plugins.py::test_plugin_path_type_adapter_with_module, FAILED tests/test_plugins.py::test_plugin_path_type_adapter_without_name_in_globals, FAILED tests/test_plugins.py::test_plugin_path_validate_call, FAILED tests/test_plugins.py::test_stateful_plugin
