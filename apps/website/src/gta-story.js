// Render only the published aggregates. No dashboard screenshot or upload is needed.
const ink = "#130d2b";
const white = "#fff7ed";
const pink = "#ff78ac";
const cyan = "#58f3f3";
const gold = "#ffdf8d";
const heavy = '900 1px "Arial Black", system-ui, sans-serif';
const mono = '700 1px "Menlo", Consolas, monospace';

function gradient(ctx, top, bottom, ...colors) {
  const paint = ctx.createLinearGradient(0, top, 0, bottom);
  colors.forEach((color, i) => paint.addColorStop(i / (colors.length - 1), color));
  return paint;
}

function scenery(ctx, sunset) {
  ctx.fillStyle = gradient(ctx, 0, 412, "#150e37", "#281555", "#3b1e6a");
  ctx.fillRect(0, 0, 1080, 1920);
  // Center the sun in the wide Worklog header illustration.
  ctx.drawImage(sunset, 540 - 445 * 2.65, 412, 740 * 2.65, 180 * 2.65);
  ctx.fillStyle = gradient(ctx, 412, 480, "#3b1e6a", "#3b1e6a00");
  ctx.fillRect(0, 412, 1080, 108);
  ctx.fillStyle = gradient(ctx, 745, 886, "#130d2b00", ink);
  ctx.fillRect(0, 745, 1080, 142);
  ctx.fillStyle = gradient(ctx, 886, 1920, ink, "#1d1038", "#481952");
  ctx.fillRect(0, 886, 1080, 1034);

  ctx.fillStyle = "#ffdbef";
  for (let i = 1; i <= 95; i++) {
    const x = (i * 347) % 1080;
    const y = (i * i * 117) % 490;
    if (y > 400 && x > 110 && x < 970) continue;
    const size = 1 + (i % 4);
    ctx.fillRect(x, y, size, size);
  }
  ctx.strokeStyle = "#e758bc66";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = -12; i <= 12; i++) {
    ctx.moveTo(540 + i * 48, 1680);
    ctx.lineTo(540 + i * 155, 1920);
  }
  for (const y of [1680, 1695, 1717, 1749, 1795, 1862]) {
    ctx.moveTo(0, y);
    ctx.lineTo(1080, y);
  }
  ctx.stroke();
}

function dailyChart(ctx, counts, split, text) {
  const peak = Math.max(1, ...counts.filter(count => count != null));
  const step = 924 / counts.length;
  const launchX = 78 + split * step;
  ctx.fillStyle = "#79648b";
  ctx.fillRect(78, 1290, 924, 2);
  counts.forEach((count, i) => {
    if (count == null) {
      ctx.fillStyle = "#79648b";
      for (let y = 1110; y < 1290; y += 14) ctx.fillRect(78 + i * step, y, step * .78, 4);
      return;
    }
    const height = count / peak * 180;
    ctx.fillStyle = i < split ? cyan : pink;
    ctx.fillRect(78 + i * step, 1290 - height, step * .78, height);
  });
  ctx.save();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(launchX, 1100);
  ctx.lineTo(launchX, 1298);
  ctx.stroke();
  ctx.restore();
  text("NOV 19, 2026  /  GTA VI", Math.max(274, Math.min(806, launchX)), 1084, 28, gold, 392, mono);
}

export async function downloadStory({ latest, periods, label, change, averages, split, counts, others }) {
  const sunset = new Image();
  sunset.src = new URL("./sunset.svg?v=1", import.meta.url).href;
  await sunset.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  ctx.textAlign = "center";
  function text(value, x, y, size, color, maxWidth, font = heavy) {
    ctx.font = font.replace("1px", size + "px");
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, maxWidth);
  }
  function display(value, y, size, fill, width) {
    ctx.save();
    ctx.translate(520, y);
    ctx.transform(1, -.045, -.17, 1, 0, 0);
    ctx.letterSpacing = "-" + size * .03 + "px";
    for (const [depth, color] of [[22, "#240f45"], [13, "#961c64"], [7, "#ff498b"], [0, fill]]) {
      text(value, 0, depth, size, color, width);
    }
    ctx.restore();
  }
  scenery(ctx, sunset);
  text("★  ★  ★  ★  ★", 540, 205, 42, gold, 650);
  display("GTA REPORT", 359, 154, white, 936);
  text("Vibe Coding Since GTA Released", 540, 455, 43, white, 930);
  display(change, 925, 302, gradient(ctx, -230, 0, "#fff5c5", "#ffce9b", "#ff91ae"), 920);
  text(label.toUpperCase() + " PER DAY", 540, 1012, 58, white, 910);

  dailyChart(ctx, counts, split, text);
  for (const [index, x] of [290, 790].entries()) {
    const color = index ? pink : cyan;
    text(averages[index], x, 1383, 82, color, 420);
    text(periods[index].toUpperCase(), x, 1430, 32, color, 455, mono);
  }
  text("→", 540, 1375, 68, white, 100);
  ctx.fillStyle = "#8b6288";
  ctx.fillRect(78, 1476, 924, 2);
  others.forEach((other, i) => {
    const x = 218 + 322 * i;
    text(other.change, x, 1573, 72, white, 295);
    text(other.label.toUpperCase(), x, 1621, 32, pink, 295, mono);
  });
  text("jimmyweber.com/worklog", 540, 1763, 34, white, 920, mono);

  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "gta-report-" + label.toLowerCase() + "-" + latest + ".png";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
