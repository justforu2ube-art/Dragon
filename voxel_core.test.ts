import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Pure voxel engine kernel mirrored directly inside /index.html.
 * Verifies face winding, outward normals, 4-level AO, diagonal flipping,
 * and cross-chunk indexing invariants.
 */

const CHUNK_SIZE = 16;

const FACES: Array<{
  dir: [number, number, number];
  corners: Array<[number, number, number]>;
  aoOffsets: Array<[[number, number, number], [number, number, number], [number, number, number]]>;
}> = [
  // +X
  {
    dir: [1, 0, 0],
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    aoOffsets: [
      [[1, -1, 0], [1, 0, 1], [1, -1, 1]],
      [[1, -1, 0], [1, 0, -1], [1, -1, -1]],
      [[1, 1, 0], [1, 0, -1], [1, 1, -1]],
      [[1, 1, 0], [1, 0, 1], [1, 1, 1]],
    ],
  },
  // -X
  {
    dir: [-1, 0, 0],
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    aoOffsets: [
      [[-1, -1, 0], [-1, 0, -1], [-1, -1, -1]],
      [[-1, -1, 0], [-1, 0, 1], [-1, -1, 1]],
      [[-1, 1, 0], [-1, 0, 1], [-1, 1, 1]],
      [[-1, 1, 0], [-1, 0, -1], [-1, 1, -1]],
    ],
  },
  // +Y
  {
    dir: [0, 1, 0],
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    aoOffsets: [
      [[-1, 1, 0], [0, 1, 1], [-1, 1, 1]],
      [[1, 1, 0], [0, 1, 1], [1, 1, 1]],
      [[1, 1, 0], [0, 1, -1], [1, 1, -1]],
      [[-1, 1, 0], [0, 1, -1], [-1, 1, -1]],
    ],
  },
  // -Y
  {
    dir: [0, -1, 0],
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    aoOffsets: [
      [[-1, -1, 0], [0, -1, -1], [-1, -1, -1]],
      [[1, -1, 0], [0, -1, -1], [1, -1, -1]],
      [[1, -1, 0], [0, -1, 1], [1, -1, 1]],
      [[-1, -1, 0], [0, -1, 1], [-1, -1, 1]],
    ],
  },
  // +Z
  {
    dir: [0, 0, 1],
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    aoOffsets: [
      [[-1, 0, 1], [0, -1, 1], [-1, -1, 1]],
      [[1, 0, 1], [0, -1, 1], [1, -1, 1]],
      [[1, 0, 1], [0, 1, 1], [1, 1, 1]],
      [[-1, 0, 1], [0, 1, 1], [-1, 1, 1]],
    ],
  },
  // -Z
  {
    dir: [0, 0, -1],
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    aoOffsets: [
      [[1, 0, -1], [0, -1, -1], [1, -1, -1]],
      [[-1, 0, -1], [0, -1, -1], [-1, -1, -1]],
      [[-1, 0, -1], [0, 1, -1], [-1, 1, -1]],
      [[1, 0, -1], [0, 1, -1], [1, 1, -1]],
    ],
  },
];

function computeAO(s1: number, s2: number, c: number): number {
  if (s1 && s2) return 0;
  return 3 - (s1 + s2 + c);
}

function shouldFlipQuad(ao0: number, ao1: number, ao2: number, ao3: number): boolean {
  return ao0 + ao2 > ao1 + ao3;
}

function worldToChunkCoord(v: number): [number, number] {
  const c = Math.floor(v / CHUNK_SIZE);
  const local = v - c * CHUNK_SIZE;
  return [c, local];
}

function cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [
    (a[1] * b[2] - a[2] * b[1]) || 0,
    (a[2] * b[0] - a[0] * b[2]) || 0,
    (a[0] * b[1] - a[1] * b[0]) || 0,
  ];
}

function sub(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

test('all 6 voxel face definitions have counter-clockwise outward normals', () => {
  for (const face of FACES) {
    const [c0, c1, c2, c3] = face.corners;
    const n1 = cross(sub(c1, c0), sub(c2, c0));
    const n2 = cross(sub(c2, c0), sub(c3, c0));
    assert.deepEqual(n1, face.dir, `tri1 normal mismatch for dir ${face.dir}`);
    assert.deepEqual(n2, face.dir, `tri2 normal mismatch for dir ${face.dir}`);
  }
});

test('all AO corner offsets lie in the face neighbor plane and adjacent to their corner', () => {
  for (const face of FACES) {
    const [nx, ny, nz] = face.dir;
    for (let i = 0; i < 4; i++) {
      const [cx, cy, cz] = face.corners[i];
      const [s1, s2, c] = face.aoOffsets[i];
      // Each offset must match the face normal axis
      for (const o of [s1, s2, c]) {
        if (nx !== 0) assert.equal(o[0], nx);
        if (ny !== 0) assert.equal(o[1], ny);
        if (nz !== 0) assert.equal(o[2], nz);
      }
      // Side offsets must have Manhattan length 2 (1 normal + 1 tangent), corner offset length 3
      const l1 = Math.abs(s1[0]) + Math.abs(s1[1]) + Math.abs(s1[2]);
      const l2 = Math.abs(s2[0]) + Math.abs(s2[1]) + Math.abs(s2[2]);
      const lc = Math.abs(c[0]) + Math.abs(c[1]) + Math.abs(c[2]);
      assert.equal(l1, 2);
      assert.equal(l2, 2);
      assert.equal(lc, 3);
      // Side offset tangent direction must point outward from face center toward vertex corner
      const tx = s1[0] + s2[0] - 2 * nx;
      const ty = s1[1] + s2[1] - 2 * ny;
      const tz = s1[2] + s2[2] - 2 * nz;
      const expectedTx = nx !== 0 ? 0 : (cx === 0 ? -1 : 1);
      const expectedTy = ny !== 0 ? 0 : (cy === 0 ? -1 : 1);
      const expectedTz = nz !== 0 ? 0 : (cz === 0 ? -1 : 1);
      assert.deepEqual([tx, ty, tz], [expectedTx, expectedTy, expectedTz]);
    }
  }
});

test('4-level AO occlusion levels and diagonal flip match specification', () => {
  assert.equal(computeAO(0, 0, 0), 3); // fully open
  assert.equal(computeAO(1, 0, 0), 2);
  assert.equal(computeAO(0, 0, 1), 2);
  assert.equal(computeAO(1, 0, 1), 1);
  assert.equal(computeAO(1, 1, 0), 0); // pinched crevice always darkest
  assert.equal(computeAO(1, 1, 1), 0);

  // Diagonal flips when (ao0+ao2) > (ao1+ao3) to preserve smooth corner gradients
  assert.equal(shouldFlipQuad(3, 0, 3, 2), true);
  assert.equal(shouldFlipQuad(1, 3, 1, 3), false);
});

test('negative world coordinates map cleanly into spatial chunks', () => {
  assert.deepEqual(worldToChunkCoord(-1), [-1, 15]);
  assert.deepEqual(worldToChunkCoord(-16), [-1, 0]);
  assert.deepEqual(worldToChunkCoord(-17), [-2, 15]);
  assert.deepEqual(worldToChunkCoord(0), [0, 0]);
  assert.deepEqual(worldToChunkCoord(15), [0, 15]);
  assert.deepEqual(worldToChunkCoord(16), [1, 0]);
});
