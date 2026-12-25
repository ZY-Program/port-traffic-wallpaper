from pathlib import Path
from PIL import Image
import sys

root = Path(__file__).resolve().parents[1]
frames_dir = root / 'artifacts' / 'readme-wallpaper-raw'
output = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'docs' / 'PortTraffic.gif'
frame_paths = sorted(frames_dir.glob('*.png'))
assert len(frame_paths) == 265, f'expected 265 raw production frames, got {len(frame_paths)}'
frames = []
for index, path in enumerate(frame_paths):
    with Image.open(path) as source:
        frame = source.convert('RGB')
    assert frame.size == (960, 592), f'{path.name}: unexpected size {frame.size}'
    frames.append(frame)

# Shared palette from evenly spaced raw captures. No dither avoids frame-to-frame noise.
frame_stride = 2
encoded_frames = frames[::frame_stride]
sample_indices = list(range(0, len(encoded_frames), 8))
sheet = Image.new('RGB', (960, 592), '#020305')
for cell, index in enumerate(sample_indices):
    thumb = encoded_frames[index].resize((120, 74), Image.Resampling.LANCZOS)
    sheet.paste(thumb, ((cell % 8) * 120, (cell // 8) * 74))
palette = sheet.quantize(colors=160, method=Image.Quantize.MEDIANCUT).convert('RGB').quantize(colors=160, method=Image.Quantize.MEDIANCUT)
gif_frames = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in encoded_frames]
output.parent.mkdir(parents=True, exist_ok=True)
gif_frames[0].save(output, save_all=True, append_images=gif_frames[1:], duration=100, loop=0, disposal=1, optimize=True)
with Image.open(output) as result:
    assert result.format == 'GIF'
    assert result.size == (960, 592)
    assert result.n_frames == len(encoded_frames), f'expected {len(encoded_frames)} GIF frames, got {result.n_frames}'
print(f'Wrote {output} ({output.stat().st_size} bytes, {result.n_frames} frames, {result.size[0]}x{result.size[1]}, 100ms/frame)')
print('Every GIF frame is a direct production-page screenshot; no overlays were drawn.')