export interface Viewer3dState {
  angleX: number;
  angleY: number;
  zoom: number;
}

type Point3 = { x: number; y: number; z: number };

export interface Model3d {
  /** `id` is the atom's id in the drawing or file, for picking. */
  atoms: Array<Point3 & { element: string; id: number | undefined; selected: boolean }>;
  /** Pairs of indices into `atoms`. */
  bonds: ReadonlyArray<readonly [number, number]>;
  bondSelected: (from: number | undefined, to: number | undefined) => boolean;
  /** Unit cell outline, if there is one. */
  edges: ReadonlyArray<readonly Point3[]>;
}

const SELECTION_COLOR = '#ffb020';

/** Draws balls and sticks seen from the angles in `view`; returns where each atom landed, back to front. */
export function drawStructure(
  ctx: CanvasRenderingContext2D,
  canvas: { width: number; height: number },
  model: Model3d,
  view: Viewer3dState,
  colors: { background: string; label: string; hint: string },
) {
  const width = canvas.width;
  const height = canvas.height;

  // Clear canvas
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);

  const { angleX, angleY, zoom } = view;
  const sinX = Math.sin(angleX);
  const cosX = Math.cos(angleX);
  const sinY = Math.sin(angleY);
  const cosY = Math.cos(angleY);
  const center = { x: width / 2, y: height / 2 };

  // Centre on the centroid and fit the model's bounding sphere into the
  // viewport. A fixed 60 px/Å scale around the coordinate origin pushed
  // anything larger than ~6 Å (e.g. cholesterol, ~17 Å long) off-canvas.
  const { atoms, bonds, edges } = model;
  const n = Math.max(1, atoms.length);
  const cx = atoms.reduce((sum, a) => sum + a.x, 0) / n;
  const cy = atoms.reduce((sum, a) => sum + a.y, 0) / n;
  const cz = atoms.reduce((sum, a) => sum + a.z, 0) / n;
  const extent = [...atoms, ...edges.flat()].reduce((max, a) => Math.max(max, Math.hypot(a.x - cx, a.y - cy, a.z - cz)), 0) + 1.0;
  const scale = zoom * (Math.min(width, height) * 0.48) / Math.max(extent, 1.5);

  // Project atoms to 2D
  interface Proj {
    id: number | undefined;
    selected: boolean;
    screen: { x: number; y: number };
    z: number;
    element: string;
    radius: number;
  }

  const projs: Proj[] = atoms.map((atom) => {
    const [x, y, z] = rotate(atom.x - cx, atom.y - cy, atom.z - cz, sinX, cosX, sinY, cosY);
    // Ball-and-stick: balls at ~25% of the van der Waals radius.
    const radius = vdwRadius(atom.element) * 0.25 * scale;
    return {
      id: atom.id,
      selected: atom.selected,
      screen: {
        x: center.x + x * scale,
        y: center.y - y * scale,
      },
      z,
      element: atom.element,
      radius: Math.max(2, Math.min(40, radius)),
    };
  });

  ctx.strokeStyle = colors.label;
  ctx.lineWidth = 1;
  for (const edge of edges) {
    ctx.beginPath();
    edge.forEach((point, end) => {
      const [x, y] = rotate(point.x - cx, point.y - cy, point.z - cz, sinX, cosX, sinY, cosY);
      if (end === 0) ctx.moveTo(center.x + x * scale, center.y - y * scale);
      else ctx.lineTo(center.x + x * scale, center.y - y * scale);
    });
    ctx.stroke();
  }

  ctx.lineWidth = Math.max(1.5, 0.12 * scale);
  ctx.lineCap = 'round';
  for (const [i, j] of bonds) {
    ctx.beginPath();
    ctx.moveTo(projs[i].screen.x, projs[i].screen.y);
    ctx.lineTo(projs[j].screen.x, projs[j].screen.y);
    const [a, b] = [projs[i].id, projs[j].id];
    const selected = model.bondSelected(a, b);
    ctx.strokeStyle = selected ? SELECTION_COLOR : '#999999';
    ctx.stroke();
  }

  // Sort by Z (back to front)
  projs.sort((a, b) => a.z - b.z);

  // Draw atoms
  for (const proj of projs) {
    const color = elementColor(proj.element, (proj.z / extent + 1.0) / 2.0);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.arc(proj.screen.x + 2, proj.screen.y + 2, proj.radius, 0, Math.PI * 2);
    ctx.fill();

    // Atom
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(proj.screen.x, proj.screen.y, proj.radius, 0, Math.PI * 2);
    ctx.fill();

    if (proj.selected) {
      ctx.strokeStyle = SELECTION_COLOR;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(proj.screen.x, proj.screen.y, proj.radius + 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Label
    if (proj.element !== 'C' && proj.element !== 'H' && proj.radius > 8) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(proj.radius * 0.7)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(proj.element, proj.screen.x, proj.screen.y);
    }
  }

  const drawn = projs.flatMap((proj) => proj.id === undefined ? [] : [{ id: proj.id, x: proj.screen.x, y: proj.screen.y, radius: proj.radius }]);

  // Instructions
  ctx.fillStyle = colors.label;
  ctx.font = '26px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(colors.hint, 16, 16);

  return drawn;
}

function rotate(x: number, y: number, z: number, sinX: number, cosX: number, sinY: number, cosY: number): [number, number, number] {
  const x1 = x * cosY + z * sinY;
  const z1 = -x * sinY + z * cosY;
  const y2 = y * cosX - z1 * sinX;
  const z2 = y * sinX + z1 * cosX;
  return [x1, y2, z2];
}

export function covalentRadius(elem: string): number {
  const radii: { [key: string]: number } = {
    H: 0.31, C: 0.76, N: 0.71, O: 0.66, F: 0.57, P: 1.07, S: 1.05,
    Cl: 1.02, Br: 1.2, I: 1.39, B: 0.84, Si: 1.11,
  };
  return radii[elem] || 1.2;
}

function vdwRadius(elem: string): number {
  const vdwRadii: { [key: string]: number } = {
    H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47, P: 1.8, S: 1.8,
    Cl: 1.75, Br: 1.85, I: 1.98, B: 1.92, Si: 2.1,
  };
  return vdwRadii[elem] || 1.5;
}

function elementColor(elem: string, depth: number): string {
  const brightnessFactor = Math.max(0.3, Math.min(1.0, depth * 0.6 + 0.4));
  const colors: { [key: string]: [number, number, number] } = {
    C: [128, 128, 128], N: [70, 130, 180], O: [255, 0, 0], F: [144, 224, 254],
    P: [255, 165, 0], S: [255, 200, 124], Cl: [144, 224, 80], Br: [165, 42, 42],
    I: [148, 0, 211], H: [240, 240, 240], B: [255, 200, 124],
  };
  const rgb = colors[elem] || [200, 200, 200];
  const adjusted = rgb.map((c) => Math.round(c * brightnessFactor)) as [number, number, number];
  return `rgb(${adjusted.join(',')})`;
}
