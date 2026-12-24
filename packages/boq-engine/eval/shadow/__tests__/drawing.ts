// Minimal ASCII DXF inventory reader (ENTITIES section only).
export function drawingPresence(text: string) {
  const lines = text.split(/\r?\n/);
  let inEntities = false;
  let type: string | null = null;
  let entityCount = 0;
  const found = { doors: false, windows: false, arcs: false, labels: false };
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    const value = lines[i + 1].trim();
    if (code === "2" && value === "ENTITIES") inEntities = true;
    else if (code === "0" && value === "ENDSEC") inEntities = false;
    else if (inEntities && code === "0") {
      type = value;
      if (value !== "VERTEX" && value !== "SEQEND") entityCount++;
      if (value === "ARC") found.arcs = true;
      if (value === "TEXT" || value === "MTEXT") found.labels = true;
    } else if (inEntities && code === "8" && type) {
      if (/^doors?$/i.test(value)) found.doors = true;
      if (/^windows?$/i.test(value)) found.windows = true;
    }
  }
  return { entityCount, ...found };
}
