import { $ } from "../ui/dom.js";
import { graphLayout } from "./diagram-layout.js";
import { nodeCard, edgeMarkup, emptyBoard } from "./diagram-view.js";

// Coordinates in storage are percentages of the original, unbounded 1080 × 700 surface.
let stretch = 1, compact = false, dense = false;
const stored = p => ({ x:p.x / 1080 * 100, y:p.y / (700 * stretch) * 100 });
const board = $("#character-board");
let world, positions, drag, pinch, frame, resizeFocus;
let zoom = 1, minZoom = .2, pan = {x:0,y:0};
const pointers = new Map();
const nodes = new Map();
const lines = new Map();
const incident = new Map();
let onMove;
let suppressClick = false;

function endpoints(center, control) {
  const dx = control.x - center.x, dy = control.y - center.y;
  const factor = Math.min(.85, (compact ? 124 : 92) / Math.abs(dx), (dense ? 70 : compact ? 118 : 66) / Math.abs(dy));
  return { x:center.x + dx * factor, y:center.y + dy * factor };
}

function draw(line) {
  const { edge, group, paired } = line;
  const a = positions[edge.from], b = positions[edge.to];
  const dx = b.x - a.x, dy = b.y - a.y;
  // Separate opposing arrows without changing any hand-drawn curves.
  const short = compact && Math.abs(dy)<80 && Math.abs(dx)<500;
  const bend = (paired ? (compact ? 134 : 77) : short ? (dense ? 70 : 126) : 19) / (Math.hypot(dx,dy) || 1);
  const control = line.preview || (edge.curve
    ? { x:edge.curve.x * 10.8, y:edge.curve.y * 7 * stretch }
    : { x:(a.x+b.x)/2 - dy*bend, y:(a.y+b.y)/2 + dx*bend });
  const from = endpoints(a,control), to = endpoints(b,control);
  const d = `M${from.x} ${from.y}Q${control.x} ${control.y} ${to.x} ${to.y}`;
  group.querySelectorAll("path").forEach(p => p.setAttribute("d",d));
  const label = group.querySelector("foreignObject");
  if (label) {
    const width = compact ? 238 : 162, height = compact ? 76 : 42;
    label.setAttribute("width",width);
    label.setAttribute("height",height);
    label.setAttribute("x",(from.x+2*control.x+to.x)/4 - width/2);
    label.setAttribute("y",(from.y+2*control.y+to.y)/4 - height/2);
  }
  Object.assign(line,{ from, to, control });
}

function transform() {
  if (!world) return;
  world.style.transform = `translate(${pan.x}px,${pan.y}px) scale(${zoom})`;
  $("#zoom-level").textContent = Math.max(1,Math.round(zoom*100)) + "%";
}

// On narrow screens use portrait space for the diagram, without saving a different layout.
function project(w,h) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const id of nodes.keys()) {
    const {x,y} = positions[id];
    left = Math.min(left,x);
    top = Math.min(top,y/stretch);
    right = Math.max(right,x);
    bottom = Math.max(bottom,y/stretch);
  }
  const portrait = w < 600 && right-left > 500 && h > w*.6;
  const low = portrait && h/w*(right-left+236) < 1.45*(bottom-top)+236;
  const gap = h/w*(right-left+236) - (low ? 140 : 236);
  const scale = portrait ? Math.max(1,Math.min(2.6,gap/Math.max(1,bottom-top))) : 1;
  if (compact === portrait && dense === low && Math.abs(scale-stretch)<.001) return;
  for (const [id,node] of nodes) {
    positions[id].y *= scale/stretch;
    node.style.top = positions[id].y+"px";
  }
  compact = portrait;
  dense = low;
  stretch = scale;
  world.classList.toggle("compact",compact);
  world.classList.toggle("dense",dense);
  const marker = world.querySelector("marker");
  marker.setAttribute("markerWidth",compact ? 23 : 10);
  marker.setAttribute("markerHeight",compact ? 23 : 10);
  lines.forEach(draw);
}

export function fit() {
  const w = board.clientWidth, h = board.clientHeight;
  if (!world || !w || !h || !nodes.size) return;
  project(w,h);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  function include(x,y,rx,ry) {
    left = Math.min(left,x-rx);
    right = Math.max(right,x+rx);
    top = Math.min(top,y-ry);
    bottom = Math.max(bottom,y+ry);
  }
  for (const id of nodes.keys()) {
    const p = positions[id];
    include(p.x,p.y,compact ? 124 : 92,dense ? 70 : compact ? 118 : 66);
  }
  for (const { from:a, to:b, control:c } of lines.values()) {
    include((a.x+2*c.x+b.x)/4,(a.y+2*c.y+b.y)/4,compact ? 119 : 81,compact ? 38 : 21);
    for (const key of ["x","y"]) {
      const t = (a[key]-c[key]) / (a[key]-2*c[key]+b[key]);
      if (t>0 && t<1) include((1-t)**2*a.x+2*t*(1-t)*c.x+t*t*b.x,(1-t)**2*a.y+2*t*(1-t)*c.y+t*t*b.y,2,2);
    }
  }
  const inset = w<580 ? 20 : 56;
  zoom = Math.min(1.2, Math.max(1,w-inset)/(right-left), Math.max(1,h-inset)/(bottom-top));
  minZoom = Math.min(.24,zoom);
  pan = { x:(w-(left+right)*zoom)/2, y:(h-(top+bottom)*zoom)/2 };
  transform();
}

function centerNode(id) {
  zoom = Math.max(compact ? .55 : .85,zoom);
  pan = { x:board.clientWidth/2 - positions[id].x*zoom, y:board.clientHeight/2 - positions[id].y*zoom };
  transform();
}

export function selectNode(id,center = false) {
  if (!world) return;
  const near = new Set([id]);
  for (const {edge, group} of lines.values()) {
    const linked = edge.from === id || edge.to === id;
    group.classList.toggle("linked",linked);
    if (linked) {
      near.add(edge.from);
      near.add(edge.to);
    }
  }
  world.classList.toggle("has-selection",nodes.has(id));
  for (const [key,node] of nodes) {
    node.classList.toggle("near",near.has(key));
    node.setAttribute("aria-pressed",String(key===id));
  }
  resizeFocus = center && nodes.has(id) ? id : null;
  if (resizeFocus) centerNode(id);
}

export function highlightGroup(ids) {
  for (const [id,node] of nodes) node.classList.toggle("outside-group",!ids.has(id));
  for (const {edge,group} of lines.values()) {
    group.classList.toggle("outside-group",!ids.has(edge.from) || !ids.has(edge.to));
  }
}

function repaint(action) {
  if (action.node) {
    const {x,y} = positions[action.id];
    action.node.style.left = x+"px";
    action.node.style.top = y+"px";
    incident.get(action.id).forEach(draw);
  } else if (action.line) draw(action.line);
  else transform();
}

function finish(commit) {
  if (!drag) return;
  const action = drag;
  drag = null;
  cancelAnimationFrame(frame);
  frame = 0;
  board.classList.remove("panning");
  if (!action.moved) return;
  suppressClick = true;
  if (action.node) {
    action.node.classList.remove("dragging");
    if (!commit) positions[action.id] = action.start;
    else onMove(action.id,stored(positions[action.id]));
  } else if (action.line) {
    if (commit) onMove(null,stored(action.line.preview),action.line.edge);
    action.line.preview = null;
  }
  repaint(action);
}

export function clearStage() {
  finish(false);
  pointers.clear();
  pinch = world = positions = onMove = resizeFocus = null;
  suppressClick = false;
  lines.clear();
  nodes.clear();
  incident.clear();
  board.replaceChildren();
}

export function renderStage(people, map, visible, edges, onCommit, refit) {
  clearStage();
  if (!visible.length) {
    board.innerHTML = emptyBoard();
    return;
  }
  positions = graphLayout([...people.values()],map);
  // Keep the rest of the visible layout stable after the first manual edit.
  // Hidden groups and existing coordinates retain their original stored values.
  const unset = visible.filter(p => !Number.isFinite(map.positions[p.id]?.x) || !Number.isFinite(map.positions[p.id]?.y));
  onMove = (id, point, edge) => {
    if (unset.length) {
      const placed = Object.fromEntries(unset.map(p => [p.id,stored(positions[p.id])]));
      map.positions = {...map.positions,...placed};
      unset.length = 0;
    }
    if (edge) edge.curve = point;
    else map.positions = {...map.positions,[id]:point};
    onCommit();
  };
  stretch = 1;
  compact = false;
  dense = false;
  board.innerHTML = `<div id="graph-world">
    <svg id="graph-lines" width="1080" height="700" viewBox="0 0 1080 700" aria-label="เส้นความสัมพันธ์">
      <defs><marker id="edge-arrow" viewBox="0 0 10 10" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0 10 5 0 10 2 5Z" fill="var(--wire)"/>
      </marker></defs>
      ${edges.map(edge => edgeMarkup(edge,people)).join("")}
    </svg>
    ${visible.map(person => nodeCard(person,positions[person.id])).join("")}
  </div>`;
  world = $("#graph-world");
  const targets = new Map();
  for (const node of world.querySelectorAll("[data-character]")) {
    const id = node.dataset.character;
    nodes.set(id,node);
    incident.set(id,[]);
    targets.set(id,new Set());
  }
  for (const edge of edges) targets.get(edge.from).add(edge.to);
  const groups = world.querySelectorAll("[data-edge-group]");
  edges.forEach((edge,i) => {
    const line = {edge,group:groups[i],paired:targets.get(edge.to).has(edge.from)};
    lines.set(edge.id,line);
    incident.get(edge.from).push(line);
    incident.get(edge.to).push(line);
    draw(line);
  });
  if (refit) fit();
  else {
    if (board.clientWidth) project(board.clientWidth,board.clientHeight);
    transform();
  }
}

const bounded = z => Math.max(minZoom,Math.min(2.6,z));
function scale(factor,x = board.clientWidth/2,y = board.clientHeight/2) {
  if (!world || drag || pinch) return;
  resizeFocus = null;
  const next = bounded(zoom * factor);
  pan = { x:x-(x-pan.x)*next/zoom, y:y-(y-pan.y)*next/zoom };
  zoom = next;
  transform();
}

$("#zoom-in").addEventListener("click",() => scale(1.2));
$("#zoom-out").addEventListener("click",() => scale(1/1.2));
$("#zoom-reset").addEventListener("click",() => {
  resizeFocus = null;
  fit();
});
board.addEventListener("wheel", event => {
  if (!world || !event.deltaY) return;
  event.preventDefault();
  const rect = board.getBoundingClientRect();
  scale(event.deltaY<0 ? 1.12 : 1/1.12,event.clientX-rect.left,event.clientY-rect.top);
},{passive:false});
new ResizeObserver(() => {
  if (!world || drag || pinch || !board.clientWidth) return;
  fit();
  if (resizeFocus) centerNode(resizeFocus);
}).observe(board);

function pinchPoints() {
  const [a,b] = pointers.values();
  const rect = board.getBoundingClientRect();
  return { x:(a.x+b.x)/2 - rect.left, y:(a.y+b.y)/2 - rect.top, size:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)) };
}

// A drag near either end of a quadratic curve needs more control-point movement.
function influence({from,control,to},point) {
  let best = Infinity, weight = .5;
  for (let i=1; i<50; i++) {
    const t = i/50, u = 1-t;
    const x = u*u*from.x+2*u*t*control.x+t*t*to.x;
    const y = u*u*from.y+2*u*t*control.y+t*t*to.y;
    const distance = (x-point.x)**2 + (y-point.y)**2;
    if (distance < best) {
      best = distance;
      weight = Math.max(.18,2*u*t);
    }
  }
  return weight;
}

board.addEventListener("pointerdown",event => {
  const middle = event.button === 1;
  if (!world || (!middle && event.button !== 0) || pointers.size >= 2) return;
  if (middle) event.preventDefault();
  resizeFocus = null;
  suppressClick = false;
  pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if (middle) {
    board.setPointerCapture(event.pointerId);
    drag = {pointer:event.pointerId,start:pan,x:event.clientX,y:event.clientY,factor:1};
    return;
  }
  if (pointers.size === 2) {
    finish(false);
    suppressClick = true;
    const {x,y,size} = pinchPoints();
    pinch = { zoom,size,x:(x-pan.x)/zoom,y:(y-pan.y)/zoom };
    return;
  }
  const node = event.target.closest("[data-character]");
  const line = lines.get(event.target.closest("[data-edge-group]")?.dataset.edgeGroup);
  if ((node || line) && $("#connect-characters").getAttribute("aria-pressed")==="true") return;
  const id = node?.dataset.character;
  const rect = board.getBoundingClientRect();
  const point = { x:(event.clientX-rect.left-pan.x)/zoom, y:(event.clientY-rect.top-pan.y)/zoom };
  drag = { pointer:event.pointerId, start:node ? positions[id] : line ? line.control : pan,
    x:event.clientX, y:event.clientY, node, id, line, factor:line ? influence(line,point) : 1 };
});

board.addEventListener("auxclick",event => {
  if (event.button === 1) event.preventDefault();
});

window.addEventListener("pointermove",event => {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if (pinch) {
    const {x,y,size} = pinchPoints();
    zoom = bounded(pinch.zoom*size/pinch.size);
    pan = { x:x-pinch.x*zoom, y:y-pinch.y*zoom };
    transform();
    return;
  }
  if (!drag || event.pointerId!==drag.pointer) return;
  const dx = event.clientX-drag.x, dy = event.clientY-drag.y;
  if (!drag.moved && Math.hypot(dx,dy)<5) return;
  if (!drag.moved) {
    drag.moved = true;
    board.setPointerCapture(event.pointerId);
    drag.node?.classList.add("dragging");
    if (!drag.node && !drag.line) board.classList.add("panning");
  }
  const divisor = drag.node || drag.line ? zoom*drag.factor : 1;
  const p = { x:drag.start.x+dx/divisor, y:drag.start.y+dy/divisor };
  if (drag.node) positions[drag.id] = p;
  else if (drag.line) drag.line.preview = p;
  else pan = p;
  if (!frame) frame = requestAnimationFrame(() => {
    frame = 0;
    if (drag) repaint(drag);
  });
});

function stopPointer(event) {
  if (!pointers.delete(event.pointerId)) return;
  if (pinch) {
    pinch = null;
    suppressClick = true;
    const [remaining] = pointers;
    if (remaining) drag = { ...remaining[1], pointer:remaining[0], start:pan };
  } else if (drag?.pointer===event.pointerId) finish(event.type==="pointerup");
}
window.addEventListener("pointerup",stopPointer);
window.addEventListener("pointercancel",stopPointer);
window.addEventListener("blur",() => {
  pointers.clear();
  pinch = null;
  finish(false);
});
board.addEventListener("click",event => {
  if (suppressClick && event.detail) event.stopImmediatePropagation();
},true);
board.addEventListener("keydown",event => {
  const link = event.target.closest("[data-edge-group]");
  if (link && ["Enter"," "].includes(event.key)) {
    event.preventDefault();
    link.dispatchEvent(new MouseEvent("click",{bubbles:true}));
  }
});
