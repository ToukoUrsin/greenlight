import subprocess, os, numpy as np, torch

class GLSaveMP4:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",), "path": ("STRING", {"default": "/workspace/out/x.mp4"}),
                "fps": ("FLOAT", {"default": 30.0}), "crf": ("INT", {"default": 17})}}
    RETURN_TYPES = ()
    FUNCTION = "save"
    OUTPUT_NODE = True
    CATEGORY = "greenlight"

    def save(self, images, path, fps, crf):
        n, h, w, c = images.shape
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".part.mp4"
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
               "-c:v", "libx264", "-preset", "fast", "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmp]
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        for i in range(0, n, 16):
            chunk = (images[i:i+16].clamp(0, 1) * 255).round().to(torch.uint8).cpu().numpy()
            p.stdin.write(chunk.tobytes())
        p.stdin.close()
        if p.wait() != 0:
            raise RuntimeError("ffmpeg failed")
        os.replace(tmp, path)
        # first/middle/last frames for review
        return {"ui": {"gl_mp4": [{"path": path, "frames": n, "w": w, "h": h, "fps": fps}]}}

NODE_CLASS_MAPPINGS = {"GLSaveMP4": GLSaveMP4}
