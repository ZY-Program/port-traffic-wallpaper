from pathlib import Path
from PIL import Image
from math import ceil
import sys

root = Path(__file__).resolve().parents[1]
frames_dir = root / 'artifacts' / 'readme-wallpaper-raw'
output = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'docs' / 'PortTraffic.gif'
frame_paths = sorted(frames_dir.glob('*.png'))
assert len(frame_paths) == 265, f'expected 265 raw production frames, got {len(frame_paths)}'
frames = []
for path in frame_paths:
    with Image.open(path) as source:
        frame = source.convert('RGB')
    assert frame.size == (960, 592), f'{path.name}: unexpected size {frame.size}'
    frames.append(frame)

frame_stride = 2
encoded_frames = frames[::frame_stride]
fixed_hex = [
    '#020305', '#071014', '#030306', '#041015', '#0e1213', '#3a4448', '#bcc6c8',
    '#00cdff', '#0ceeff', '#7ae5ff', '#60d5ff', '#b83aff', '#e248ff', '#deb0ff',
    '#e3f8ff', '#a6c6d3', '#91adbf', '#bfe7f4', '#dff6ff', '#edf8ff', '#02101d',
    '#61536f', '#2e424b', '#f7fdff', '#2cd6a4', '#996ee2', '#ad3040', '#232d33',
    '#396277', '#d5edf6', '#91b8cb', '#86e4ff', '#dcbfff', '#c0dce8',
]
fixed = [tuple(int(value[index:index+2], 16) for index in (1, 3, 5)) for value in fixed_hex]
columns = 6
thumb_w = 160
thumb_h = 99
sample_indices = list(range(0, len(encoded_frames), 2))
rows = ceil(len(sample_indices) / columns)
sheet = Image.new('RGB', (columns * thumb_w, rows * thumb_h), '#020305')
for cell, index in enumerate(sample_indices):
    thumb = encoded_frames[index].resize((thumb_w, thumb_h), Image.Resampling.LANCZOS)
    sheet.paste(thumb, ((cell % columns) * thumb_w, (cell // columns) * thumb_h))
adaptive = sheet.quantize(colors=256-len(fixed), method=Image.Quantize.MEDIANCUT)
adaptive_palette = adaptive.getpalette()
palette_colors = list(fixed)
for index in range(256-len(fixed)):
    color = tuple(adaptive_palette[index*3:index*3+3])
    if color not in palette_colors:
        palette_colors.append(color)
    if len(palette_colors) == 256:
        break
while len(palette_colors) < 256:
    palette_colors.append(palette_colors[0])
palette_image = Image.new('P', (256, 1))
palette_image.putpalette([component for color in palette_colors for component in color])
gif_frames = [frame.quantize(palette=palette_image, dither=Image.Dither.NONE) for frame in encoded_frames]
output.parent.mkdir(parents=True, exist_ok=True)
gif_frames[0].save(output, save_all=True, append_images=gif_frames[1:], duration=100, loop=0, disposal=1, optimize=True)
with Image.open(output) as result:
    assert result.format == 'GIF'
    assert result.size == (960, 592)
    assert result.n_frames == len(encoded_frames), f'expected {len(encoded_frames)} GIF frames, got {result.n_frames}'
print(f'Wrote {output} ({output.stat().st_size} bytes, {result.n_frames} frames, {result.size[0]}x{result.size[1]}, 100ms/frame)')
print('RX/TX/HUD production colors are reserved in one shared palette; no UI overlay was drawn.')
