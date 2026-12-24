// src/golf3d/courses.js
// Every course you can play. Pars, lengths and handicap ratings come from published scorecards.
// The ground itself (greens, bunkers, water, woods, hills) is the real one, from the files in maps/.
// Map shapes are © OpenStreetMap contributors (openstreetmap.org/copyright, ODbL). Heights are from the public Terrain Tiles set (USGS and others).
//
// Each hole: [par, yards, handicap rating, name]. stray is how wooded the land is where the map shows no trees.
export const COURSES = {
  owls: {
    name: "Owl's Nest", trees: 1, stray: 0.55, pines: 0.6, ridges: true, holes: [
      [4, 385, 13], [4, 392, 7], [4, 436, 1], [5, 512, 3], [3, 180, 17], [4, 321, 11, "Bullfrog"], [3, 198, 9], [4, 353, 15], [5, 505, 5],
      [3, 144, 18], [4, 337, 12], [4, 405, 4], [5, 493, 2], [3, 208, 16], [4, 267, 10], [4, 447, 6], [5, 504, 8], [4, 360, 14]],
  },
  lochmere: {
    name: "Lochmere", trees: 1.1, stray: 0.75, pines: 0.45, ridges: true, holes: [
      [4, 335, 9], [4, 350, 11], [3, 142, 17], [4, 347, 3], [4, 398, 13], [4, 371, 1], [5, 496, 7], [3, 196, 15], [4, 408, 5],
      [4, 401, 2], [5, 481, 10], [4, 280, 16], [3, 172, 14], [4, 446, 8], [4, 388, 6], [4, 413, 4], [4, 318, 12], [5, 486, 18]],
  },
  wintonbury: {
    name: "Wintonbury Hills", trees: 1, stray: 0.3, pines: 0.2, ridges: true, holes: [
      [4, 367, 13], [4, 365, 7], [3, 139, 17], [5, 512, 1], [4, 327, 9], [4, 400, 3], [3, 200, 11], [5, 543, 5], [3, 170, 15],
      [4, 402, 12], [4, 400, 4], [3, 162, 18], [5, 521, 6], [4, 415, 2], [4, 397, 8], [4, 368, 10], [3, 190, 14], [4, 405, 16]],
  },
  geneva: {
    name: "Grand Geneva", trees: 1, stray: 0.3, pines: 0.3, holes: [
      [4, 395, 7], [5, 505, 3], [4, 345, 9], [3, 185, 15], [4, 380, 11], [5, 490, 1], [4, 380, 13], [3, 160, 17], [4, 400, 5],
      [4, 410, 8], [5, 500, 4], [4, 345, 12], [3, 145, 18], [4, 368, 14], [5, 560, 2], [3, 176, 16], [4, 390, 10], [4, 430, 6]],
  },
  pebble: {
    name: "Pebble Beach", trees: 1, stray: 0.14, pines: 0.95, sea: true, holes: [
      [4, 377, 8], [5, 511, 10], [4, 390, 12], [4, 326, 16], [3, 192, 14], [5, 506, 2], [3, 106, 18], [4, 427, 6], [4, 481, 4],
      [4, 446, 7], [4, 373, 5], [3, 201, 17], [4, 403, 9], [5, 572, 1], [4, 396, 13], [4, 401, 11], [3, 177, 15], [5, 543, 3]],
  },
  augusta: {
    name: "Augusta National", trees: 1.1, stray: 0.1, pines: 0.9, flowers: true, holes: [
      [4, 365, 9, "Tea Olive"], [5, 515, 1, "Pink Dogwood"], [4, 340, 13, "Flowering Peach"], [3, 170, 15, "Flowering Crab Apple"], [4, 400, 5, "Magnolia"], [3, 165, 17, "Juniper"], [4, 330, 11, "Pampas"], [5, 480, 3, "Yellow Jasmine"], [4, 395, 7, "Carolina Cherry"],
      [4, 450, 6, "Camellia"], [4, 400, 8, "White Dogwood"], [3, 145, 16, "Golden Bell"], [5, 455, 4, "Azalea"], [4, 380, 12, "Chinese Fir"], [5, 475, 2, "Firethorn"], [3, 145, 18, "Red Bud"], [4, 370, 14, "Nandina"], [4, 385, 10, "Holly"]],
  },
  standrews: {
    name: "St Andrews", trees: 1, stray: 0.03, pines: 0, sea: true, links: true, holes: [
      [4, 334, 10, "Burn"], [4, 359, 6, "Dyke"], [4, 312, 16, "Cartgate (Out)"], [4, 381, 8, "Ginger Beer"], [5, 517, 2, "Hole O'Cross (Out)"], [4, 371, 12, "Heathery (Out)"], [4, 334, 4, "High (Out)"], [3, 174, 14, "Short"], [4, 316, 18, "End"],
      [4, 348, 15, "Bobby Jones"], [3, 160, 7, "High (In)"], [4, 325, 3, "Heathery (In)"], [4, 402, 11, "Hole O'Cross (In)"], [5, 474, 1, "Long"], [4, 404, 9, "Cartgate (In)"], [4, 377, 13, "Corner of the Dyke"], [4, 447, 5, "Road"], [4, 341, 17, "Tom Morris"]],
  },
};
export const holesFor = (length) => Array.from({ length: length === "all" ? 18 : 9 }, (_, i) => i + (length === "back" ? 10 : 1));
export const cardOf = (id, holes) => holes.map(n => { const [par, yards, index] = COURSES[id].holes[n - 1]; return { n, par, yards, index }; });
