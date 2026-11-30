import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvasTexture } from "@/app/character/character3D.js";
import { clubIdentityNow } from "@/app/clubIdentity.js";
import { courtColors } from "@/app/courtColors.js";
import { clubColor, freeZoneTexture, parquetTextures, sandTexture, seeded } from "@/app/components/board/courtTextures.js";

// Pabellón de verdad: pista, suelo deportivo hasta las vallas, gradas en los cuatro lados pegadas a las vallas
// (sin huecos), público, paredes con pancartas del club y techo con focos.
// Lo que se repite (asientos, público, focos) va en piezas instanciadas: cientos de copias en un solo dibujo.

// Medidas (metros). La pista mide 9 x 18; las cámaras de serie están en x = 15 (lateral) y z = ±15,5 (detrás).
const FLOOR_X = 8.6; // suelo deportivo hasta aquí (a los lados)
const FLOOR_Z = 13; // y hasta aquí (detrás de los fondos)
const BOARD_H = 0.9; // vallas de publicidad
const ROW_DEPTH = 0.8;
const ROW_RISE = 0.42;
const FIRST_STEP = 0.45;
const SIDE_ROWS = 5; // con más, la cámara lateral (x = 15) quedaba dentro del público
const END_ROWS = 3; // igual con la cámara de detrás (z = 15,5)
const SIDE_START = FLOOR_X + 0.2; // la grada empieza justo detrás de la valla
const END_START = FLOOR_Z + 0.2;
const SIDE_WALL = 16.6; // pasillo arriba de la grada y pared (la cámara lateral queda dentro)
const END_WALL = 19.6;
const WALL_H = 11;
const ROOF_Y = 12.5;
const SEAT_GAP = 0.52;

const stepTop = (row) => FIRST_STEP + row * ROW_RISE;

function boardTexture(club, name, length) {
  const texture = canvasTexture(2048, 96, (context, width, height) => {
    context.fillStyle = "#0d0f14";
    context.fillRect(0, 0, width, height);
    const blocks = 4;
    const size = width / blocks;
    for (let index = 0; index < blocks; index += 1) {
      const x = index * size;
      const own = index % 2 === 0;
      context.fillStyle = own ? club : "#f4f4f5";
      context.fillRect(x + 6, 10, size - 12, height - 20);
      context.fillStyle = own ? (new THREE.Color(club).getHSL({}).l > 0.6 ? "#111" : "#fff") : "#111";
      context.font = "800 52px 'Bricolage Grotesque', Arial, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText((own ? name : "ROTTA").toUpperCase(), x + size / 2, height / 2 + 2, size - 40);
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(Math.max(1, Math.round(length / 9)), 1);
  return texture;
}

function bannerTexture(club, name) {
  return canvasTexture(1024, 192, (context, width, height) => {
    context.fillStyle = club;
    context.fillRect(0, 0, width, height);
    context.fillStyle = "rgba(0,0,0,0.18)";
    context.fillRect(0, height - 26, width, 26);
    context.fillStyle = new THREE.Color(club).getHSL({}).l > 0.6 ? "#111" : "#fff";
    context.font = "800 104px 'Bricolage Grotesque', Arial, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(name.toUpperCase(), width / 2, height / 2 - 8, width - 80);
  });
}

// Una grada: escalones (en una sola pieza), asientos y público. `place(row, along)` da el centro de cada asiento
// y `facing` hacia dónde mira la grada (ángulo).
function standGeometry(rows, length, start, axis, sign, wall) {
  const pieces = [];
  for (let row = 0; row < rows; row += 1) {
    const height = stepTop(row);
    const box = new THREE.BoxGeometry(axis === "x" ? ROW_DEPTH : length, height, axis === "x" ? length : ROW_DEPTH);
    const middle = start + row * ROW_DEPTH + ROW_DEPTH / 2;
    box.translate(axis === "x" ? sign * middle : 0, height / 2, axis === "x" ? 0 : sign * middle);
    pieces.push(box);
  }
  // Pasillo de arriba, hasta la pared.
  const top = stepTop(rows - 1);
  const from = start + rows * ROW_DEPTH;
  const depth = wall - from;
  const walk = new THREE.BoxGeometry(axis === "x" ? depth : length, top, axis === "x" ? length : depth);
  walk.translate(axis === "x" ? sign * (from + depth / 2) : 0, top / 2, axis === "x" ? 0 : sign * (from + depth / 2));
  pieces.push(walk);
  return pieces;
}

export function buildArena(scene, beach) {
  const group = new THREE.Group();
  scene.add(group);
  const club = `#${clubColor().getHexString()}`;
  const name = clubIdentityNow()?.name || "Rotta";
  const random = seeded(11);

  // Suelo del pabellón (hormigón) por debajo de todo.
  const concrete = new THREE.Mesh(new THREE.PlaneGeometry(2 * SIDE_WALL, 2 * END_WALL), new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.95 }));
  concrete.rotation.x = -Math.PI / 2;
  concrete.receiveShadow = true;
  group.add(concrete);

  // Suelo deportivo (zona libre) hasta las vallas: sin franja oscura entre la pista y la grada.
  const freeMap = freeZoneTexture(beach);
  freeMap.repeat.set(10, 14);
  const free = new THREE.Mesh(new THREE.PlaneGeometry(2 * FLOOR_X + 0.3, 2 * FLOOR_Z + 0.3), new THREE.MeshStandardMaterial({ map: freeMap, roughness: beach ? 1 : 0.62 }));
  free.rotation.x = -Math.PI / 2;
  free.position.y = 0.002;
  free.receiveShadow = true;
  group.add(free);

  // Pista: parqué con vetas y barniz (o arena en la playa).
  const parquet = beach ? null : parquetTextures();
  const courtMaterial = beach
    ? new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 1 })
    : new THREE.MeshStandardMaterial({ map: parquet.map, roughnessMap: parquet.roughnessMap, roughness: 1, envMapIntensity: 1.6 });
  const court = new THREE.Mesh(new THREE.PlaneGeometry(9, 18), courtMaterial);
  court.rotation.x = -Math.PI / 2;
  court.position.y = 0.004;
  court.receiveShadow = true;
  group.add(court);

  const lineMaterial = new THREE.MeshStandardMaterial({ color: courtColors(beach).line, roughness: 0.5 });
  const line = (width, depth, x, z) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), lineMaterial);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.007, z);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  line(0.05, 18.05, -4.5, 0);
  line(0.05, 18.05, 4.5, 0);
  line(9.05, 0.05, 0, -9);
  line(9.05, 0.05, 0, 9);
  line(9, 0.05, 0, 0);
  if (!beach) {
    line(9, 0.05, 0, -3);
    line(9, 0.05, 0, 3);
  }

  // Vallas de publicidad alrededor, con el nombre del club.
  const boardMaterial = (length) => new THREE.MeshStandardMaterial({ map: boardTexture(club, name, length), roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.08 });
  const board = (length, x, z, turn) => {
    const material = boardMaterial(length);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, BOARD_H, 0.12), [null, null, null, null, material, material].map((m) => m ?? new THREE.MeshStandardMaterial({ color: 0x0d0f14, roughness: 0.6 })));
    mesh.position.set(x, BOARD_H / 2, z);
    mesh.rotation.y = turn;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  board(2 * FLOOR_Z + 0.3, FLOOR_X + 0.1, 0, -Math.PI / 2);
  board(2 * FLOOR_Z + 0.3, -FLOOR_X - 0.1, 0, Math.PI / 2);
  board(2 * FLOOR_X + 0.3, 0, FLOOR_Z + 0.1, Math.PI);
  board(2 * FLOOR_X + 0.3, 0, -FLOOR_Z - 0.1, 0);

  // Gradas: a los lados ocupan todo el largo (también las esquinas); en los fondos, entre las de los lados.
  const steps = [
    ...standGeometry(SIDE_ROWS, 2 * END_WALL, SIDE_START, "x", 1, SIDE_WALL),
    ...standGeometry(SIDE_ROWS, 2 * END_WALL, SIDE_START, "x", -1, SIDE_WALL),
    ...standGeometry(END_ROWS, 2 * SIDE_START, END_START, "z", 1, END_WALL),
    ...standGeometry(END_ROWS, 2 * SIDE_START, END_START, "z", -1, END_WALL),
  ];
  const stands = new THREE.Mesh(mergeGeometries(steps), new THREE.MeshStandardMaterial({ color: 0x3a3d45, roughness: 0.9 }));
  stands.receiveShadow = true;
  group.add(stands);

  // Asientos y público, instanciados.
  const seats = [];
  const addRow = (rows, length, start, axis, sign) => {
    for (let row = 0; row < rows; row += 1) {
      const depth = start + row * ROW_DEPTH + 0.3;
      const count = Math.floor(length / SEAT_GAP);
      for (let index = 0; index < count; index += 1) {
        const along = -length / 2 + SEAT_GAP / 2 + index * SEAT_GAP;
        const position = axis === "x" ? new THREE.Vector3(sign * depth, stepTop(row), along) : new THREE.Vector3(along, stepTop(row), sign * depth);
        // Mira hacia la pista.
        const yaw = axis === "x" ? (sign > 0 ? Math.PI / 2 : -Math.PI / 2) : sign > 0 ? 0 : Math.PI;
        seats.push({ position, yaw });
      }
    }
  };
  addRow(SIDE_ROWS, 2 * END_WALL - 0.6, SIDE_START, "x", 1);
  addRow(SIDE_ROWS, 2 * END_WALL - 0.6, SIDE_START, "x", -1);
  addRow(END_ROWS, 2 * SIDE_START - 0.6, END_START, "z", 1);
  addRow(END_ROWS, 2 * SIDE_START - 0.6, END_START, "z", -1);

  // Asiento: base y respaldo (mira hacia -z antes de girarlo).
  const seatGeometry = mergeGeometries([
    new THREE.BoxGeometry(0.44, 0.07, 0.38).translate(0, 0.4, 0),
    new THREE.BoxGeometry(0.44, 0.36, 0.06).translate(0, 0.6, 0.18),
  ]);
  const seatMesh = new THREE.InstancedMesh(seatGeometry, new THREE.MeshLambertMaterial(), seats.length);
  const seatColor = new THREE.Color(club);
  const seatDark = seatColor.clone().multiplyScalar(0.55);
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  seats.forEach((seat, index) => {
    turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, seat.yaw);
    matrix.compose(seat.position, turn, one);
    seatMesh.setMatrixAt(index, matrix);
    seatMesh.setColorAt(index, random() < 0.12 ? seatDark : seatColor);
  });
  seatMesh.instanceMatrix.needsUpdate = true;
  group.add(seatMesh);

  // Público: más gente cerca de la pista y en los laterales, como en un partido de verdad.
  const people = seats.filter((seat) => {
    const near = Math.min(Math.abs(seat.position.x) - SIDE_START, Math.abs(seat.position.z) - END_START);
    return random() < 0.62 - Math.max(0, near) * 0.05;
  });
  const bodyMesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.34, 2, 7), new THREE.MeshLambertMaterial(), people.length);
  const headMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshLambertMaterial(), people.length);
  const shirts = [club, club, club, "#f4f4f5", "#1f2937", "#334155", "#0f766e", "#b91c1c", "#1d4ed8", "#a16207", "#6b7280"].map((hex) => new THREE.Color(hex));
  const skins = ["#f1c7a5", "#e0ac84", "#c68a5d", "#8d5a3b", "#f6d5bd"].map((hex) => new THREE.Color(hex));
  const offset = new THREE.Vector3();
  people.forEach((seat, index) => {
    turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, seat.yaw + (random() - 0.5) * 0.5);
    const scale = 0.9 + random() * 0.2;
    offset.set((random() - 0.5) * 0.06, 0.72, 0.06).applyQuaternion(turn);
    matrix.compose(seat.position.clone().add(offset), turn, new THREE.Vector3(scale, scale, scale));
    bodyMesh.setMatrixAt(index, matrix);
    bodyMesh.setColorAt(index, shirts[Math.floor(random() * shirts.length)]);
    offset.set(0, 1.13 * scale, 0.04).applyQuaternion(turn);
    matrix.compose(seat.position.clone().add(offset), turn, new THREE.Vector3(scale, scale, scale));
    headMesh.setMatrixAt(index, matrix);
    headMesh.setColorAt(index, skins[Math.floor(random() * skins.length)]);
  });
  group.add(bodyMesh, headMesh);

  // Paredes (solo se ven desde dentro) con una franja del club y pancartas con su nombre.
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x2c303a, roughness: 0.92 });
  const stripeMaterial = new THREE.MeshStandardMaterial({ color: club, roughness: 0.7 });
  const walls = [];
  const stripes = [];
  const wall = (length, x, z, yaw) => {
    const plane = new THREE.PlaneGeometry(length, WALL_H).translate(0, WALL_H / 2, 0).rotateY(yaw).translate(x, 0, z);
    walls.push(plane);
    const stripe = new THREE.PlaneGeometry(length, 0.35).translate(0, 4.6, 0.02).rotateY(yaw).translate(x, 0, z);
    stripes.push(stripe);
  };
  wall(2 * END_WALL, SIDE_WALL, 0, -Math.PI / 2);
  wall(2 * END_WALL, -SIDE_WALL, 0, Math.PI / 2);
  wall(2 * SIDE_WALL, 0, END_WALL, Math.PI);
  wall(2 * SIDE_WALL, 0, -END_WALL, 0);
  group.add(new THREE.Mesh(mergeGeometries(walls), wallMaterial), new THREE.Mesh(mergeGeometries(stripes), stripeMaterial));
  const bannerMaterial = new THREE.MeshStandardMaterial({ map: bannerTexture(club, name), roughness: 0.8 });
  const banners = [
    new THREE.PlaneGeometry(9, 1.7).rotateY(-Math.PI / 2).translate(SIDE_WALL - 0.05, 6.4, 0),
    new THREE.PlaneGeometry(9, 1.7).rotateY(Math.PI / 2).translate(-SIDE_WALL + 0.05, 6.4, 0),
    new THREE.PlaneGeometry(9, 1.7).rotateY(Math.PI).translate(0, 6.4, END_WALL - 0.05),
    new THREE.PlaneGeometry(9, 1.7).translate(0, 6.4, -END_WALL + 0.05),
  ];
  group.add(new THREE.Mesh(mergeGeometries(banners), bannerMaterial));

  // Techo: placa oscura, cerchas y filas de focos. Se esconde con la cámara por encima (vista Arriba).
  const roof = new THREE.Group();
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(2 * SIDE_WALL, 2 * END_WALL).rotateX(Math.PI / 2).translate(0, ROOF_Y + 0.6, 0), new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 1 }));
  const trusses = [];
  for (let z = -END_WALL + 2.5; z < END_WALL; z += 4.5) trusses.push(new THREE.BoxGeometry(2 * SIDE_WALL, 0.35, 0.25).translate(0, ROOF_Y, z));
  [-5.5, 0, 5.5].forEach((x) => trusses.push(new THREE.BoxGeometry(0.2, 0.2, 2 * END_WALL).translate(x, ROOF_Y + 0.25, 0)));
  const trussMesh = new THREE.Mesh(mergeGeometries(trusses), new THREE.MeshStandardMaterial({ color: 0x3f434d, roughness: 0.6, metalness: 0.4 }));
  const lamps = [];
  for (let z = -END_WALL + 2.5; z < END_WALL; z += 4.5) [-9, -3.2, 3.2, 9].forEach((x) => lamps.push(new THREE.Vector3(x, ROOF_Y - 0.25, z)));
  const lampMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.12, 0.55), new THREE.MeshBasicMaterial({ color: 0xfff8e7 }), lamps.length);
  lamps.forEach((point, index) => {
    matrix.makeTranslation(point.x, point.y, point.z);
    lampMesh.setMatrixAt(index, matrix);
  });
  roof.add(ceiling, trussMesh, lampMesh);
  group.add(roof);

  return {
    // Con la cámara por encima del techo (vista Arriba), el techo no se pinta.
    update(camera) {
      roof.visible = camera.position.y < ROOF_Y - 0.5;
    },
  };
}
