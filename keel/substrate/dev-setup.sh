set -x
sudo chmod 666 /dev/kvm
mkdir -p ~/fc && cd ~/fc
V=v1.18.0
if [ ! -x fc ]; then
  curl -fsSL -o fc.tgz https://github.com/firecracker-microvm/firecracker/releases/download/$V/firecracker-$V-x86_64.tgz || { V=$(curl -fsSL https://api.github.com/repos/firecracker-microvm/firecracker/releases | grep -o '"tag_name": "v1.18[^"]*"' | head -1 | cut -d'"' -f4); curl -fsSL -o fc.tgz https://github.com/firecracker-microvm/firecracker/releases/download/$V/firecracker-$V-x86_64.tgz; }
  tar xzf fc.tgz && cp release-*/firecracker-*-x86_64 fc && chmod +x fc
fi
./fc --version
B=http://spec.ccfc.min.s3.amazonaws.com/firecracker-ci/v1.15/x86_64
[ -f vmlinux ] || curl -fsS -o vmlinux $B/vmlinux-6.1.155
[ -f root.sqfs ] || curl -fsS -o root.sqfs $B/ubuntu-24.04.squashfs
if [ ! -f root.ext4 ]; then sudo apt-get install -y -qq squashfs-tools >/dev/null 2>&1; sudo rm -rf sq; sudo unsquashfs -q -d sq root.sqfs; truncate -s 1G root.ext4; sudo mkfs.ext4 -q -d sq -F root.ext4; fi
ls -la ~/fc
echo FCDONE
cd ~
if [ ! -d excalidraw/node_modules ]; then
  git clone -q https://github.com/excalidraw/excalidraw.git && cd excalidraw && git checkout -q 548eff0c3dedbee7a1839f66940098e65d9446a2 && pnpm install --frozen-lockfile 2>&1 | tail -5
fi
echo ALLDONE
