"""R4: native Liblouis probe; це НЕ сертифікація математичного Braille-вводу."""
import json
import os
import louis
from pathlib import Path

assert louis.version() == "3.29.0", "Для повторення потрібен system python3-louis/liblouis 3.29.0"
results = []
for source in ["x+1=2", "1/2", "x²+√x"]:
    braille = louis.translateString(["en-ueb-g1.ctb"], source)
    back = louis.backTranslateString(["en-ueb-g1.ctb"], braille)
    assert back == source, f"Text round-trip mismatch: {source!r} -> {back!r}"
    results.append({"source": source, "brailleASCII": braille, "back": back})
report = {"version": louis.version(), "tables": ["en-ueb-g1.ctb", "en-ueb-math.ctb", "nemethdefs.cti"],
          "results": results, "limitation": "Лінійний текстовий round-trip не дає AST дробів/коренів/індексів. Повний UEB/Nemeth math input не доведено."}
directory = Path(os.environ["E0_ARTIFACTS"]) if "E0_ARTIFACTS" in os.environ else Path(__file__).parent / "artifacts"
directory.mkdir(parents=True, exist_ok=True)
(directory / "braille-input.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
print(json.dumps(report, ensure_ascii=False, indent=2))
