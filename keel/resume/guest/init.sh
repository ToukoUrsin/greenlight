#!/bin/sh
# Guest init (runs from the read-only extras drive at /keel). Root image is read-only and shared by every clone.
# All writes go to an overlay whose upper layer is tmpfs = guest RAM, so a memory checkpoint is a complete
# checkpoint of the machine: there is no disk state to copy or keep in sync.
mount -t tmpfs -o size=90% tmpfs /run
mkdir -p /run/up /run/work /run/root
mount -t overlay overlay -o lowerdir=/,upperdir=/run/up,workdir=/run/work /run/root || echo KEEL_OVERLAY_FAIL
R=/run/root
mount -t proc proc $R/proc
mount -t sysfs sys $R/sys
mount -t devtmpfs dev $R/dev
mkdir -p $R/dev/pts $R/dev/shm
mount -t devpts devpts $R/dev/pts
mount -t tmpfs tmpfs $R/dev/shm
mount -t tmpfs tmpfs $R/tmp
mount -t tmpfs tmpfs $R/run
mount -t cgroup2 none $R/sys/fs/cgroup
mkdir -p $R/keel $R/home/user/.cache/node
mount --bind /keel $R/keel
ln -sfn /keel/corepack $R/home/user/.cache/node/corepack
ip link set lo up 2>/dev/null
hostname keel
echo KEEL_INIT_DONE
exec chroot $R /usr/bin/python3 -u /keel/agent.py
