#!/bin/bash
# build mesh on a Boat sandbox (needs libfuse3-dev for the lazy disk): bash build.sh
cd "$(dirname "$0")"
dpkg -s libfuse3-dev libzstd-dev >/dev/null 2>&1 || sudo apt-get install -y -qq libfuse3-dev libzstd-dev pkg-config >/dev/null 2>&1
gcc -O2 -Wall -Wno-unused-result -Wno-misleading-indentation -DHAVE_FUSE $(pkg-config --cflags fuse3) -o mesh mesh.c $(pkg-config --libs fuse3) -lzstd -lpthread && echo built
