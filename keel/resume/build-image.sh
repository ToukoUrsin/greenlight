#!/bin/bash
# Builds the guest image for resumable tools. Run on a Boat sandbox made from keel-base.
#   ~/res/root.ext4  read-only guest root: Ubuntu 24.04 + strace/python3 (from FC CI rootfs) + gcc/make
#                    + node (same path as on the sandbox) + /home/user/excalidraw + /home/user/lua (C project)
# The guest never writes to this image: init mounts an overlay with a tmpfs upper over /, so every write a tool
# makes lives in guest RAM and is therefore part of each memory checkpoint. One image is shared by all clones.
set -e
mkdir -p ~/res && cd ~/res
if [ ! -d sq ]; then sudo unsquashfs -q -d sq ~/fc/root.sqfs; fi
# gcc + make: the FC CI rootfs has no gpgv, so apt cannot verify packages inside it. The sandbox is the same
# distro (Ubuntu 24.04), so copy the files of the already-verified packages that the guest lacks.
have=$(sudo chroot sq dpkg-query -W -f '${Package}\n' | sort -u)
want=$(apt-cache depends --recurse --no-recommends --no-suggests --no-conflicts --no-breaks --no-replaces --no-enhances make gcc libc6-dev | grep '^[a-z]' | sort -u)
pk=$(comm -23 <(echo "$want") <(echo "$have") | while read p; do dpkg-query -W -f '${Package}\n' "$p" 2>/dev/null; done | sort -u)
echo "copying packages: $pk" | tr '\n' ' '; echo
dpkg -L $pk | sort -u | while read f; do if [ -f "$f" ] || [ -L "$f" ]; then echo "$f"; fi; done > pkgfiles.txt
sudo tar cf - -T pkgfiles.txt 2>/dev/null | sudo tar xf - -C sq
sudo chroot sq gcc --version | head -1 || echo "GCC FAILED"
sudo mkdir -p sq/keel sq/home/user/.nvm/versions/node
sudo rm -rf sq/home/user/excalidraw sq/home/user/lua
sudo cp -a ~/.nvm/versions/node/v24.22.1 sq/home/user/.nvm/versions/node/
sudo cp -a ~/excalidraw sq/home/user/excalidraw
if [ ! -d lua-5.4.7 ]; then curl -fsSL https://www.lua.org/ftp/lua-5.4.7.tar.gz | tar xz; fi
sudo cp -a lua-5.4.7 sq/home/user/lua
sudo tee sq/keel-init >/dev/null <<'EOF'
#!/bin/sh
mount -t proc proc /proc
mount -t sysfs sys /sys
mount -o ro /dev/vdb /keel
exec /bin/sh /keel/init.sh
EOF
sudo chmod +x sq/keel-init
rm -f root.new.ext4; truncate -s 4G root.new.ext4
sudo mkfs.ext4 -q -F -d sq root.new.ext4
sudo chown user:user root.new.ext4
mv root.new.ext4 root.ext4   # running VMs keep the old inode; re-run "keelres.py boot" after this
ls -la root.ext4; sudo du -sh sq | cut -f1
echo IMAGE_DONE
