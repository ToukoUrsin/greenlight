#!/bin/bash
# total CPU seconds this machine has spent (user+nice+system+irq+softirq+steal), from /proc/stat. Difference of two calls = CPU-s used.
awk '/^cpu /{printf "%.2f\n", ($2+$3+$4+$7+$8+$9)/100}' /proc/stat
