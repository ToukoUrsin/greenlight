cd ~/res; V="python3 src/verify.py"; X=/home/user/excalidraw/packages
$V vt3p --par 2 --rule vitest-env-unordered --min-fraction 0.2 --tag=-fallbacks --files $X/common/tests/keys.test.ts,$X/element/tests/renderEnvironmentCaches.test.ts > w/ver-vt3p-unordered.txt 2> w/ver-vt3p-unordered.err
$V vt2p --par 3 --rule vitest-env-unordered --min-fraction 0.2 --tag=-fallbacks --files $X/excalidraw/components/FontPicker/FontPicker.test.tsx,$X/excalidraw/components/TTDDialog/utils/mermaidValidation.test.ts,$X/excalidraw/components/Popover.test.tsx > w/ver-vt2p-unordered.txt 2> w/ver-vt2p-unordered.err
echo "UN-small $(date -u +%T)" >> w/rec-done
