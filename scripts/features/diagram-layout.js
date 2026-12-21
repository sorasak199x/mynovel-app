// Grid cells leave room for a 176 × 124 card and a relationship label.
const stepX = 330;
const stepY = 235;
const ring = [[1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1], [0, 0]];
const leaves = {
  4: [0, 3, 5],
  5: [1, 3, 5, 7],
  6: [0, 2, 3, 5, 6],
  7: [1, 2, 3, 5, 6, 7],
  8: [0, 1, 2, 3, 5, 6, 7],
  9: [0, 1, 2, 3, 4, 5, 6, 7],
};

function cluster(ids, links) {
  const count = ids.length;
  if (count >= 3 && count <= 9) {
    const hub = ids.reduce((a, b) => links.get(a).size >= links.get(b).size ? a : b);
    const slots = count === 3
      ? [[1, 0], [0, 1], [2, 1]]
      : [[1, 1], ...leaves[count].map(i => ring[i])];
    return { ids: [hub, ...ids.filter(id => id !== hub)], width: 3, height: count === 3 ? 2 : 3, slots };
  }
  // Reverse alternate rows so consecutive nodes stay close across row breaks.
  const width = Math.ceil(Math.sqrt(count));
  const slots = ids.map((_, i) => {
    const row = Math.floor(i / width);
    return [row % 2 ? width - 1 - i % width : i % width, row];
  });
  return { ids, width, height: Math.ceil(count / width), slots };
}

function clusters(people, edges) {
  const links = new Map(people.map(person => [person.id, new Set()]));
  for (const { from, to } of edges) {
    if (from === to || !links.has(from) || !links.has(to)) continue;
    links.get(from).add(to);
    links.get(to).add(from);
  }
  const groups = [];
  const visited = new Set();
  for (const id of links.keys()) {
    if (visited.has(id)) continue;
    const ids = [id];
    visited.add(id);
    for (let i = 0; i < ids.length; i++) {
      for (const other of links.get(ids[i])) {
        if (visited.has(other)) continue;
        visited.add(other);
        ids.push(other);
      }
    }
    groups.push(cluster(ids, links));
  }
  return groups.sort((a, b) => b.height - a.height || b.width - a.width);
}

export function graphLayout(people, map) {
  const result = Object.create(null);
  for (const { id } of people) {
    const saved = map.positions?.[id];
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
      result[id] = { x: (saved.x / 100) * 1080, y: (saved.y / 100) * 700 };
    }
  }
  if (Object.keys(result).length === people.length) return result;

  const groups = clusters(people, map.edges || []);
  const area = groups.reduce((sum, group) => sum + group.width * group.height, 0);
  const unit = groups[0].width;
  const columns = Math.ceil(Math.sqrt(area) / unit) * unit;
  const slots = [];
  let x = 0, y = 0, width = 0, height = 0;
  for (const group of groups) {
    if (x + group.width > columns) {
      x = 0;
      y = height;
    }
    group.ids.forEach((id, i) => {
      const [dx, dy] = group.slots[i];
      if (!result[id]) slots.push({ id, col: x + dx, row: y + dy });
    });
    x += group.width;
    width = Math.max(width, x);
    height = Math.max(height, y + group.height);
  }
  const left = 540 - (width - 1) * stepX / 2;
  const top = 350 - (height - 1) * stepY / 2;

  // A saved card can straddle four cells. Reserve those cells first and move
  // only auto-placed cards that conflict, leaving manual coordinates untouched.
  const occupied = new Set();
  for (const point of Object.values(result)) {
    const u = (point.x - left) / stepX, v = (point.y - top) / stepY;
    for (const col of [Math.floor(u), Math.ceil(u)]) {
      for (const row of [Math.floor(v), Math.ceil(v)]) {
        if (Math.abs(col - u) < 0.75 && Math.abs(row - v) < 0.75) occupied.add(`${col},${row}`);
      }
    }
  }
  function place(id, col, row) {
    const key = `${col},${row}`;
    if (occupied.has(key)) return false;
    occupied.add(key);
    result[id] = { x: left + col * stepX, y: top + row * stepY };
    return true;
  }
  const displaced = slots.filter(({ id, col, row }) => !place(id, col, row));
  let cursor = 0;
  for (const { id, col, row } of displaced) {
    if (ring.some(([x, y]) => place(id, col + x - 1, row + y - 1))) continue;
    while (!place(id, cursor % width, Math.floor(cursor / width))) cursor++;
    cursor++;
  }
  return result;
}
