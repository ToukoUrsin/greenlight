cd ~/res; V="python3 src/verify.py"; X=/home/user/excalidraw/packages
$V vtfull-p --par 2 --rule vitest-env-unordered --min-fraction 0.2 --tag=-fallbacks --files $X/excalidraw/components/TTDDialog/utils/mermaidAutoFix.test.ts,$X/excalidraw/mermaid.test.ts > w/ver-vtfull-p-unordered.txt 2> w/ver-vtfull-p-unordered.err
echo "UN-full $(date -u +%T)" >> w/rec-done
