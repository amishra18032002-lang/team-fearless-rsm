// Rooms on the floorplan (Locations page) and in filters.
// "id" must match LOCATION_ID in the sketch (LOC-01 is your first node).
// The plan is a 12-column grid: x = starting column (1-12), w = columns wide, y = starting row, h = rows tall.
// Rename the rooms and move them to match your real layout. Add more as you add sensors.
export const rooms = [
  { id: "LOC-01", name: "Classroom 1", x: 1, y: 1, w: 4, h: 2 },
  { id: "LOC-02", name: "Classroom 2", x: 5, y: 1, w: 4, h: 2 },
  { id: "LOC-03", name: "Staffroom",   x: 9, y: 1, w: 4, h: 2 },
  { id: "LOC-04", name: "Corridor",    x: 1, y: 3, w: 12, h: 1 }
];