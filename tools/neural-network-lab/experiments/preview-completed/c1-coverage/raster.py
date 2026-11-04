"""Independent pixel audit of the finite C1 replay (requires Pillow)."""
import json
from pathlib import Path
from PIL import Image

root = Path.home() / '.local/state/courses-tools-c1-coverage'
result = json.loads((root / 'result.json').read_text())
for arm in result['arms']:
    for frame in arm['frames']:
        image = Image.open(root / f"{arm['name']}-{frame['index']}.png").convert('RGB')
        red_columns = set()
        for y in range(image.height):
            for x in range(image.width):
                r, g, b = image.getpixel((x, y))
                if r > 200 and g < 70 and b < 70:
                    red_columns.add(x)
        frame['redColumns'] = len(red_columns)
        frame['rasterCoverage'] = len(red_columns) / 800
        assert abs(frame['coverage'] - frame['rasterCoverage']) <= .005, (arm['name'], frame)
(root / 'result.json').write_text(json.dumps(result, indent=2))
print('12 replay PNGs: independent red-column coverage matches numeric union')
