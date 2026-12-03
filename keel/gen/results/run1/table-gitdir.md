| session | cold tool-wait s | keel tool-wait s | test eq exact | test eq mod base-isolation | tc/lint eq | units rerun per apply |
|---|---|---|---|---|---|---|
| s0 | 119.7 | 439.2 | 0/4 | 4/4 | 8/8 | [8, 84] |
| s1 | 108.6 | 431.3 | 0/4 | 4/4 | 8/8 | [3, 84] |
| s2 | 110.6 | 606.5 | 0/4 | 4/4 | 8/8 | [84, 78] |
| s3 | 111.5 | 516.6 | 0/4 | 3/4 | 8/8 | [78, 2] |
| s4 | 101.4 | 602.3 | 0/4 | 3/4 | 8/8 | [74, 84] |
| s5 | 249.3 | 460.9 | 0/4 | 4/4 | 8/8 | [29, 79] |
| s6 | 252.5 | 606.0 | 0/4 | 4/4 | 8/8 | [84, 78] |
| s7 | 264.0 | 528.8 | 0/4 | 4/4 | 8/8 | [84, 3] |
| s8 | 169.5 | 687.3 | 0/4 | 2/4 | 8/8 | [84, 84] |
| s9 | 240.7 | 607.9 | 0/4 | 4/4 | 8/8 | [84, 84] |

| total (10 sessions) | baseline: 1 default sandbox/session, cold | keel: 1 large (8 vCPU), keeld unchanged |
|---|---|---|
| tool-wait sum s | 1728 | 5487 (0.31x) |
| tool-wait per session mean s | 172.8 | 548.7 |
| makespan s | 265 (sessions in parallel on own sandboxes: max session) | 687 (all sessions concurrent) |
| CPU-s | 2003 (tool rusage) | 4074 (whole machine /proc/stat, incl. strace+keeld) + 176 base build |
| $ | 0.01742 | 0.01375 + 0.00085 base build |
| test verdict identical | - | 0/40 exact, 36/40 after removing 15 base-isolation failures |
| typecheck+lint output identical | - | 80/80 |
| units rerun per mutant edit (of 84) | 84 (whole suite) | mean 63.6, min 2, max 84, list [2, 3, 3, 8, 29, 74, 78, 78, 78, 79, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84] |

per tool tool-wait s (cold | keel): test 1407 | 5121, typecheck 320 | 323, lint 1 | 44
base-isolation failures (pass in the full run, fail when the file runs alone): FAILED tests/test_config.py::test_config_model_defer_build[True], FAILED tests/test_plugins.py::test_all_handlers, FAILED tests/test_plugins.py::test_on_validate_json_on_error, FAILED tests/test_plugins.py::test_on_validate_json_on_success, FAILED tests/test_plugins.py::test_on_validate_python_on_error, FAILED tests/test_plugins.py::test_on_validate_python_on_success, FAILED tests/test_plugins.py::test_plugin_path_complex, FAILED tests/test_plugins.py::test_plugin_path_create_model, FAILED tests/test_plugins.py::test_plugin_path_dataclass, FAILED tests/test_plugins.py::test_plugin_path_type_adapter, FAILED tests/test_plugins.py::test_plugin_path_type_adapter_with_module, FAILED tests/test_plugins.py::test_plugin_path_type_adapter_without_name_in_globals, FAILED tests/test_plugins.py::test_plugin_path_validate_call, FAILED tests/test_plugins.py::test_stateful_plugin, FAILED tests/test_version.py::test_version_info