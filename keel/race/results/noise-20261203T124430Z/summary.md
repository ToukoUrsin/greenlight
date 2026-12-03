# noise floor and verdict check (20261203T121503Z vs noise-20261203T124430Z)

### A cold vs cold: 20261203T121503Z baseline vs idle baseline rerun: 500 calls

| class | calls | % | example |
|---|---|---|---|
| identical | 416 | 83.2% |  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 34 | 6.8% | s031#13  |
| fs-metadata | 32 | 6.4% | s003#1  |
| unexplained | 13 | 2.6% | s031#14 line 1: baseline `---` / keel `Error: Snapshot `history > singleplayer undo/redo > should n` |
| TEST VERDICT differs | 5 | 1.0% | s031#11 FAIL only on baseline -; only on keel ['packages/excalidraw/tests/history.test.tsx > history > singleplayer undo/redo >  |

### B keel vs cold, both idle, same time: 232 calls

| class | calls | % | example |
|---|---|---|---|
| identical | 175 | 75.4% |  |
| fs-metadata | 18 | 7.8% | s022#1  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 18 | 7.8% | s527#2  |
| TEST VERDICT differs | 17 | 7.3% | w019#2 FAIL only on baseline ['packages/excalidraw/tests/drawShape.test.tsx > autoshape styles panel & selection (preview path) |
| unexplained | 4 | 1.7% | s007#20 line 1: baseline ` <T> up  2:57,  1 user,  load average: 4.35, 2.78, 1.48` / keel ` <T> up  1:47,  1 user,  load average |

### C 20261203T121503Z verdict/unexplained calls rerun idle

| call | in 20261203T121503Z | how then | idle keel vs idle cold | cold N=100 vs cold idle | keel N=100 vs keel idle | how idle |
|---|---|---|---|---|---|---|
| s003-r1#3 | TEST VERDICT differs | warm-proc | identical | identical | TEST VERDICT differs | cold |
| s006-r1#3 | TEST VERDICT differs | warm-proc | same failing tests + summary; only which | identical | TEST VERDICT differs | cold |
| s007#20 | unexplained | cold | unexplained | unexplained | unexplained | cold |
| s007#21 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| s007#23 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| s007-r1#20 | unexplained | cold | unexplained | unexplained | unexplained | cold |
| s007-r1#21 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| s007-r1#23 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| s008-r1#3 | TEST VERDICT differs | warm-proc | TEST VERDICT differs | same failing tests + summary; only which | same failing tests + summary; only which | cold |
| s009#7 | TEST VERDICT differs | warm-proc | identical | identical | TEST VERDICT differs | cold |
| s012-r1#3 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | memo-state |
| s015-r1#2 | TEST VERDICT differs | cold | same failing tests + summary; only which | identical | TEST VERDICT differs | cold |
| s017#4 | TEST VERDICT differs | warm-proc | same failing tests + summary; only which | same failing tests + summary; only which | TEST VERDICT differs | cold |
| s017-r1#4 | TEST VERDICT differs | warm-proc | same failing tests + summary; only which | same failing tests + summary; only which | TEST VERDICT differs | cold |
| s018#28 | unexplained | cold | not rerun | unexplained | - | - |
| s018-r1#28 | unexplained | cold | not rerun | unexplained | - | - |
| s022#16 | unexplained | cold | not rerun | identical | - | - |
| s022-r1#16 | unexplained | cold | not rerun | identical | - | - |
| s023#4 | TEST VERDICT differs | cold | TEST VERDICT differs | same failing tests + summary; only which | identical | cold |
| s023#5 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| s024#5 | unexplained | cold | identical | unexplained | identical | cold |
| s026#3 | TEST VERDICT differs | warm-proc | TEST VERDICT differs | identical | identical | warm-proc |
| s027#18 | TEST VERDICT differs | warm-proc | identical | identical | TEST VERDICT differs | cold |
| s030#5 | TEST VERDICT differs | warm-proc | identical | identical | TEST VERDICT differs | cold |
| s030#7 | unexplained | cold | unexplained | identical | unexplained | cold |
| s031#11 | TEST VERDICT differs | warm-proc | not rerun | TEST VERDICT differs | - | - |
| s031#12 | TEST VERDICT differs | cold | not rerun | TEST VERDICT differs | - | - |
| s031#14 | unexplained | cold | not rerun | unexplained | - | - |
| s031#15 | unexplained | cold | not rerun | unexplained | - | - |
| s031#16 | TEST VERDICT differs | warm-proc | not rerun | TEST VERDICT differs | - | - |
| s031#18 | unexplained | cold | not rerun | identical | - | - |
| s031#20 | unexplained | cold | not rerun | unexplained | - | - |
| s031#21 | unexplained | cold | not rerun | unexplained | - | - |
| s039#3 | TEST VERDICT differs | warm-proc | not rerun | identical | - | - |
| s039#15 | TEST VERDICT differs | warm-proc | not rerun | identical | - | - |
| s039#20 | unexplained | cold | not rerun | unexplained | - | - |
| s039#42 | TEST VERDICT differs | cold | not rerun | identical | - | - |
| s059#3 | TEST VERDICT differs | warm-proc | same failing tests + summary; only which | identical | TEST VERDICT differs | warm-proc |
| s063#9 | TEST VERDICT differs | warm-proc | identical | identical | TEST VERDICT differs | cold |
| s063#11 | TEST VERDICT differs | warm-proc | TEST VERDICT differs | identical | TEST VERDICT differs | cold |
| s067#7 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| s067#8 | unexplained | cold | unexplained | identical | identical | cold |
| s075#2 | TEST VERDICT differs | cold | not rerun | - | identical | memo-state |
| s510#3 | TEST VERDICT differs | warm-proc | TEST VERDICT differs | same failing tests + summary; only which | same failing tests + summary; only which | warm-proc |
| s511#2 | TEST VERDICT differs | warm-proc | identical | same failing tests + summary; only which | TEST VERDICT differs | cold |
| s511#8 | TEST VERDICT differs | cold | identical | identical | TEST VERDICT differs | cold |
| s516#3 | TEST VERDICT differs | warm-proc | same failing tests + summary; only which | same failing tests + summary; only which | TEST VERDICT differs | warm-proc |
| s527#11 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| w003#2 | TEST VERDICT differs | warm-proc | TEST VERDICT differs | identical | identical | warm-proc |
| w010#2 | TEST VERDICT differs | warm-proc | identical | identical | TEST VERDICT differs | warm-proc |
| w015#3 | TEST VERDICT differs | warm-proc | TEST VERDICT differs | identical | identical | warm-proc |
| w019#8 | TEST VERDICT differs | cold | TEST VERDICT differs | identical | identical | cold |
| w064#3 | TEST VERDICT differs | warm-proc | same failing tests + summary; only which | same failing tests + summary; only which | TEST VERDICT differs | cold |
| w064#5 | unexplained | cold | identical | unexplained | identical | cold |
| w083#2 | TEST VERDICT differs | warm-proc | TEST VERDICT differs | identical | identical | warm-proc |

idle keel vs idle cold on those 55 calls: {'same failing tests + summary; only which': 7, 'TEST VERDICT differs': 17, 'identical': 10, 'not rerun': 17, 'unexplained': 4}
