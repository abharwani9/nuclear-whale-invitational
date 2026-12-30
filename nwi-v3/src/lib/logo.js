// src/lib/logo.js
// Every team logo shows at the same size, however much empty space the picture has around it.

// The picture to show: uploaded ones come back with their empty border cut off, and small enough to load fast.
export const logoSrc = (url) => (url || "").replace(/\/image\/upload\/(?=v\d+\/)/, "/image/upload/e_trim/c_limit,w_240,h_240/f_auto,q_auto/");

// The smallest box around everything you can see, from an image's pixels. Null if it is all empty.
export function inkBox({ data, width, height }) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 25) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Cuts the empty border off a new logo before it is saved. Anything it can't read is used as it is.
export async function trimLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight)), page = document.createElement("canvas"), g = page.getContext("2d", { willReadFrequently: true });
    page.width = Math.round(img.naturalWidth * k); page.height = Math.round(img.naturalHeight * k); g.drawImage(img, 0, 0, page.width, page.height);
    const b = inkBox(g.getImageData(0, 0, page.width, page.height)); if (!b) return file;
    const out = document.createElement("canvas"); out.width = b.w; out.height = b.h; out.getContext("2d").drawImage(page, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
    const blob = await new Promise(done => out.toBlob(done, "image/png"));
    return blob ? new File([blob], "logo.png", { type: "image/png" }) : file;
  } catch (e) { return file; } finally { URL.revokeObjectURL(url); }
}
