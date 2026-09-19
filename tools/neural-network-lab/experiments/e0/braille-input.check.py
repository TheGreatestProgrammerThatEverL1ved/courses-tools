"""R4: native Liblouis probe; це НЕ сертифікація математичного Braille-вводу."""
import json
import louis
from pathlib import Path

assert louis.version() == "3.29.0", "Для повторення потрібен system python3-louis/liblouis 3.29.0"
results = []
for source in ["x+1=2", "1/2", "x²+√x"]:
    braille = louis.translateString(["en-ueb-g1.ctb"], source)
    back = louis.backTranslateString(["en-ueb-g1.ctb"], braille)
    results.append({"source": source, "brailleASCII": braille, "back": back})
assert results[0]["back"] == "x+1=2"
report = {"version": louis.version(), "tables": ["en-ueb-g1.ctb", "en-ueb-math.ctb", "nemethdefs.cti"],
          "results": results, "limitation": "Лінійний текстовий round-trip не дає AST дробів/коренів/індексів. Повний UEB/Nemeth math input не доведено."}
directory = Path(__file__).parent / "artifacts"
directory.mkdir(exist_ok=True)
(directory / "braille-input.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
print(json.dumps(report, ensure_ascii=False, indent=2))
