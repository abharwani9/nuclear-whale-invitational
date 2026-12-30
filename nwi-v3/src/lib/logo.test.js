import { inkBox, logoSrc } from "./logo";
test("uploaded logos are shown without their empty border, others as they are", () => {
  expect(logoSrc("https://res.cloudinary.com/x/image/upload/v17/nwi/photos/a.png")).toBe("https://res.cloudinary.com/x/image/upload/e_trim/c_limit,w_240,h_240/f_auto,q_auto/v17/nwi/photos/a.png");
  ["/teams/invitationals.png", "blob:http://localhost/1", ""].forEach(u => expect(logoSrc(u)).toBe(u));
  expect(logoSrc(logoSrc("https://res.cloudinary.com/x/image/upload/v17/a.png")).match(/e_trim/g)).toHaveLength(1);
});
test("finds the art inside the empty space", () => {
  const data = new Uint8ClampedArray(10 * 8 * 4); [[3, 2], [6, 5]].forEach(([x, y]) => { data[(y * 10 + x) * 4 + 3] = 255; });
  expect(inkBox({ data, width: 10, height: 8 })).toEqual({ x: 3, y: 2, w: 4, h: 4 });
  expect(inkBox({ data: new Uint8ClampedArray(16), width: 2, height: 2 })).toBe(null);
});
