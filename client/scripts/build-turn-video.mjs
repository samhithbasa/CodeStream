// Cuts the filmed chair turn out of its green background and packs it for ui/Seated.jsx.
// Usage: node scripts/build-turn-video.mjs <the green-screen clip> (needs ffmpeg)
// Every picture has the colours on the left and its transparency on the right, which plays in all
// browsers. In time: the turn to the visitor, sitting there and back again, the turn away.
import { spawnSync } from "node:child_process";

const input = process.argv[2];
const out = "src/assets/turn";
const run = (args) => {
  const { status } = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" });
  if (status) process.exit(status);
};
// The turn is frames 24-108 of the clip (his legs are missing before that), then he sits until 190
const cut = "crop=930:1080:330:0,chromakey=0x05AC3E:0.13:0.06,despill=green,scale=800:-2,format=yuva444p";
const graph = `[0:v]${cut},split=4[a][b][c][d];
[a]trim=start_frame=24:end_frame=109,setpts=N/24/TB[in];
[b]trim=start_frame=109:end_frame=191,setpts=N/24/TB[sit];
[c]trim=start_frame=108:end_frame=190,reverse,setpts=N/24/TB[back];
[d]trim=start_frame=24:end_frame=109,reverse,setpts=N/24/TB[away];
[in][sit][back][away]concat=n=4,split[v][m];
[m]alphaextract,format=yuv444p[mask];
[v]format=gbrap,premultiply=inplace=1,format=yuv444p[colour];
[colour][mask]hstack,fps=24,format=yuv420p[v2]`.replace(/\n/g, "");
run(["-i", input, "-filter_complex", graph, "-map", "[v2]", "-an", "-c:v", "libx264", "-preset", "veryslow", "-crf", "29", "-g", "24", "-profile:v", "high", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", `${out}.mp4`]);
run(["-i", input, "-vf", `select=eq(n\\,108),${cut}`, "-frames:v", "1", "-c:v", "libwebp", "-quality", "82", "-pix_fmt", "yuva420p", `${out}.webp`]);
