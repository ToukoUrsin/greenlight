#!/bin/sh
# keel guest init: read-only root + tmpfs overlay (all writes of a clone land in guest RAM = counted pages), then the agent as PID 1.
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev 2>/dev/null
mount -t tmpfs -o size=90%,mode=755 tmpfs /keel/rw
mkdir -p /keel/rw/upper /keel/rw/work /keel/rw/root
if mount -t overlay overlay -o lowerdir=/,upperdir=/keel/rw/upper,workdir=/keel/rw/work /keel/rw/root; then
  cd /keel/rw/root
  mount --move /proc proc; mount --move /sys sys; mount --move /dev dev
  mount -t tmpfs -o mode=1777 tmpfs tmp; mount -t tmpfs tmpfs run
  mkdir -p dev/pts dev/shm; mount -t devpts devpts dev/pts 2>/dev/null; mount -t tmpfs -o mode=1777 tmpfs dev/shm
  echo 524288 > proc/sys/fs/inotify/max_user_watches 2>/dev/null
  echo keel > proc/sys/kernel/hostname
  export HOME=/root; [ -s keel/home ] && export HOME=$(cat keel/home)
  exec chroot . /keel/agent
fi
echo "keel-init: overlay mount failed, running on read-only root" > /dev/ttyS0
mount -t tmpfs tmpfs /tmp
exec /keel/agent
