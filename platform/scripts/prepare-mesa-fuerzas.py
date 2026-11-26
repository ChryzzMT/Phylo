"""Prepare the force-table GLB for the statics laboratory.

The source file is a SketchUp export (THREE.GLTFExporter): 35 flat nodes named
``empty_N``, an off-center origin, and a disc about 3.9 units across. This
script:

* converts the baked node matrices into a Y-up frame;
* scales the protractor disc to a 0.45 m diameter (1 unit = 1 meter);
* seats the feet on y = 0 and centers the disc on the origin;
* turns the model 180° so the printed 0° mark lies on +X;
* splits pulleys, hangers, and cords into three dynamic nodes parked at
  angle 0 (the simulator rotates them), plus the static table and the
  center ring.

Textures and materials are copied through. Requires numpy.

    python3 scripts/prepare-mesa-fuerzas.py ruta/mesa-fuerzas.glb public/models/mesa-fuerzas.glb
"""

import argparse
import json
import struct
from pathlib import Path

import numpy as np

TARGET_DIAMETER = 0.45


def read_glb(path: Path) -> tuple[dict, bytes]:
    data = path.read_bytes()
    magic, version, length = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67 or version != 2:
        raise SystemExit(f"{path} is not a GLB 2.0 file")
    offset = 12
    chunks = []
    while offset + 8 <= len(data):
        chunk_length, chunk_type = struct.unpack_from("<II", data, offset)
        chunks.append((chunk_type, data[offset + 8 : offset + 8 + chunk_length]))
        offset += 8 + chunk_length
    if not chunks or chunks[0][0] != 0x4E4F534A:
        raise SystemExit("GLB is missing the JSON chunk")
    document = json.loads(chunks[0][1])
    binary = b""
    for chunk_type, chunk in chunks[1:]:
        if chunk_type == 0x004E4942:
            binary = chunk
    return document, binary


def accessor_array(document: dict, binary: bytes, index: int) -> np.ndarray:
    accessor = document["accessors"][index]
    view = document["bufferViews"][accessor["bufferView"]]
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    count = accessor["count"]
    components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[accessor["type"]]
    dtype = {
        5120: np.int8,
        5121: np.uint8,
        5122: np.int16,
        5123: np.uint16,
        5125: np.uint32,
        5126: np.float32,
    }[accessor["componentType"]]
    stride = view.get("byteStride", components * np.dtype(dtype).itemsize)
    if stride == components * np.dtype(dtype).itemsize:
        array = np.frombuffer(binary, dtype=dtype, count=count * components, offset=start)
        array = array.reshape(count, components).astype(np.float64, copy=True)
    else:
        array = np.empty((count, components), np.float64)
        for row in range(count):
            array[row] = np.frombuffer(
                binary, dtype=dtype, count=components, offset=start + row * stride
            )
    return array


def node_matrix(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    matrix = np.eye(4)
    if "translation" in node:
        matrix[:3, 3] = node["translation"]
    return matrix


def heading(x: float, z: float) -> float:
    """Angle on the protractor: 0 at +X, counterclockwise seen from above."""
    return float(np.arctan2(-z, x))


def rotate_y(points: np.ndarray, angle: float) -> np.ndarray:
    rotated = np.array(points, dtype=np.float64, copy=True)
    cosine = np.cos(angle)
    sine = np.sin(angle)
    x = points[:, 0]
    z = points[:, 2]
    rotated[:, 0] = cosine * x + sine * z
    rotated[:, 2] = -sine * x + cosine * z
    return rotated


def angular_distance(a: float, b: float) -> float:
    return abs((a - b + np.pi) % (2 * np.pi) - np.pi)


class Bucket:
    def __init__(self) -> None:
        self.positions: list[np.ndarray] = []
        self.normals: list[np.ndarray] = []
        self.uvs: list[np.ndarray] = []
        self.indices: list[np.ndarray] = []
        self.count = 0
        self.has_uv = False

    def add(
        self,
        positions: np.ndarray,
        normals: np.ndarray,
        uvs: np.ndarray | None,
        indices: np.ndarray,
    ) -> None:
        self.positions.append(positions.astype(np.float32))
        self.normals.append(normals.astype(np.float32))
        if uvs is not None:
            self.has_uv = True
            self.uvs.append(uvs.astype(np.float32))
        elif self.has_uv:
            self.uvs.append(np.zeros((len(positions), 2), np.float32))
        flat = indices.reshape(-1).astype(np.uint32) + np.uint32(self.count)
        self.indices.append(flat)
        self.count += len(positions)

    def pack(self) -> tuple[np.ndarray, np.ndarray, np.ndarray | None, np.ndarray]:
        positions = np.concatenate(self.positions)
        normals = np.concatenate(self.normals)
        indices = np.concatenate(self.indices)
        uvs = np.concatenate(self.uvs) if self.has_uv else None
        return positions, normals, uvs, indices


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Original mesa-fuerzas.glb")
    parser.add_argument("output", type=Path, help="Prepared GLB written in meters")
    args = parser.parse_args()

    document, binary = read_glb(args.source)
    nodes = document["nodes"]

    def primitive(node_index: int) -> dict:
        node = nodes[node_index]
        mesh = document["meshes"][node["mesh"]]
        prim = mesh["primitives"][0]
        positions = accessor_array(document, binary, prim["attributes"]["POSITION"])
        normals = accessor_array(document, binary, prim["attributes"]["NORMAL"])
        uvs = None
        if "TEXCOORD_0" in prim["attributes"]:
            uvs = accessor_array(document, binary, prim["attributes"]["TEXCOORD_0"])
        if "indices" in prim:
            indices = accessor_array(document, binary, prim["indices"]).astype(np.uint32).reshape(-1)
        else:
            indices = np.arange(len(positions), dtype=np.uint32)
        return {
            "positions": positions,
            "normals": normals,
            "uvs": uvs,
            "indices": indices,
            "material": prim.get("material", 0),
        }

    # The graduated disc is node 25. Its center and diameter set the scale.
    disc = primitive(25)
    matrix = node_matrix(nodes[25])
    disc_world = disc["positions"] @ matrix[:3, :3].T + matrix[:3, 3]
    disc_min = disc_world.min(axis=0)
    disc_max = disc_world.max(axis=0)
    center_x = float((disc_min[0] + disc_max[0]) / 2)
    center_z = float((disc_min[2] + disc_max[2]) / 2)
    diameter = float(max(disc_max[0] - disc_min[0], disc_max[2] - disc_min[2]))
    scale = TARGET_DIAMETER / diameter

    # Feet are the lowest vertices of the leg assembly (node 19).
    legs = primitive(19)
    leg_matrix = node_matrix(nodes[19])
    leg_world = legs["positions"] @ leg_matrix[:3, :3].T + leg_matrix[:3, 3]
    feet_y = float(leg_world[:, 1].min())
    print(
        f"disc diameter {diameter:.4f} -> {TARGET_DIAMETER} m, scale {scale:.6f}, "
        f"center ({center_x:.4f}, {center_z:.4f}), feet y {feet_y:.4f}"
    )

    def common_points(node_index: int, local: np.ndarray) -> np.ndarray:
        transform = node_matrix(nodes[node_index])
        world = local @ transform[:3, :3].T + transform[:3, 3]
        world = np.array(world, copy=True)
        world[:, 0] -= center_x
        world[:, 1] -= feet_y
        world[:, 2] -= center_z
        world *= scale
        # 180° yaw: the printed 0° mark (originally on -X) lands on +X.
        world[:, 0] *= -1
        world[:, 2] *= -1
        return world

    def common_normals(node_index: int, local: np.ndarray) -> np.ndarray:
        transform = node_matrix(nodes[node_index])
        normals = local @ transform[:3, :3].T
        normals = np.array(normals, copy=True)
        normals[:, 0] *= -1
        normals[:, 2] *= -1
        length = np.linalg.norm(normals, axis=1, keepdims=True)
        length[length < 1e-8] = 1.0
        return normals / length

    # Mesh 1 is the pulley wheel. One instance sits on each cord.
    wheel_nodes = [index for index, node in enumerate(nodes) if node.get("mesh") == 1]
    if len(wheel_nodes) != 3:
        raise SystemExit(f"expected 3 pulley wheels, found {len(wheel_nodes)}")
    pulley_angles = []
    for index in wheel_nodes:
        prim = primitive(index)
        placed = common_points(index, prim["positions"])
        centroid = placed.mean(axis=0)
        pulley_angles.append(heading(float(centroid[0]), float(centroid[2])))
        print(
            f"  wheel node {index} centroid {centroid.round(4).tolist()} "
            f"angle {np.degrees(pulley_angles[-1]):.2f}°"
        )

    def nearest_pulley(x: float, z: float) -> int:
        angle = heading(x, z)
        return int(np.argmin([angular_distance(angle, item) for item in pulley_angles]))

    # node index -> 'mesa' | 'anillo' | pulley index
    static_nodes = {19, 20, 21, 25, 26}
    ring_nodes = {22, 23, 24}
    cord_nodes = {10, 12}
    knot_node = 11

    buckets: dict[tuple[str, int, bool], Bucket] = {}

    def bucket_for(name: str, material: int, has_uv: bool) -> Bucket:
        key = (name, material, has_uv)
        if key not in buckets:
            buckets[key] = Bucket()
        return buckets[key]

    def park(name: str, positions: np.ndarray, normals: np.ndarray):
        if not name.startswith("polea-"):
            return positions, normals
        pulley_index = int(name.split("-")[1]) - 1
        positions = rotate_y(positions, -pulley_angles[pulley_index])
        normals = rotate_y(normals, -pulley_angles[pulley_index])
        return positions, normals

    def add_whole(node_index: int, name: str) -> None:
        prim = primitive(node_index)
        positions = common_points(node_index, prim["positions"])
        normals = common_normals(node_index, prim["normals"])
        positions, normals = park(name, positions, normals)
        bucket_for(name, prim["material"], prim["uvs"] is not None).add(
            positions, normals, prim["uvs"], prim["indices"]
        )

    def add_split(node_index: int, choose) -> None:
        prim = primitive(node_index)
        positions = common_points(node_index, prim["positions"])
        normals = common_normals(node_index, prim["normals"])
        indices = prim["indices"].reshape(-1, 3)
        grouped: dict[str, list[int]] = {}
        for triangle, face in enumerate(indices):
            centroid = positions[face].mean(axis=0)
            name = choose(centroid)
            grouped.setdefault(name, []).append(triangle)
        for name, faces in grouped.items():
            face_index = indices[np.array(faces, dtype=np.int64)].reshape(-1)
            unique, compact = np.unique(face_index, return_inverse=True)
            part_pos, part_nrm = park(name, positions[unique], normals[unique])
            part_uv = prim["uvs"][unique] if prim["uvs"] is not None else None
            bucket_for(name, prim["material"], part_uv is not None).add(
                part_pos, part_nrm, part_uv, compact.astype(np.uint32)
            )

    for index in sorted(static_nodes):
        add_whole(index, "mesa")
    for index in sorted(ring_nodes):
        add_whole(index, "anillo")

    pulley_node_names = {}
    for index, node in enumerate(nodes):
        if node.get("mesh") not in {0, 1, 2, 3, 4, 8, 9, 10}:
            continue
        prim = primitive(index)
        placed = common_points(index, prim["positions"])
        centroid = placed.mean(axis=0)
        pulley_index = nearest_pulley(float(centroid[0]), float(centroid[2]))
        pulley_node_names[index] = f"polea-{pulley_index + 1}"
        add_whole(index, pulley_node_names[index])

    def choose_cord(centroid: np.ndarray) -> str:
        # A cord is a rigid radius from the disc center, so rotating it with
        # its pulley keeps both ends: the outer end under the wheel and the
        # inner end on the ring. The ring itself is only nodes 22–24.
        pulley_index = nearest_pulley(float(centroid[0]), float(centroid[2]))
        return f"polea-{pulley_index + 1}"

    for index in sorted(cord_nodes):
        add_split(index, choose_cord)
    add_split(knot_node, choose_cord)

    order = ["mesa", "anillo", "polea-1", "polea-2", "polea-3"]
    for name in order:
        parts = [key for key in buckets if key[0] == name]
        triangles = 0
        for key in parts:
            packed = buckets[key].pack()
            triangles += len(packed[3]) // 3
        print(f"{name}: primitives {len(parts)}, triangles {triangles}")
        if triangles == 0:
            raise SystemExit(f"{name} received no geometry")

    # Confirm each pulley was parked on +X (heading ~ 0) and the disc is 0.45 m.
    for name in ("polea-1", "polea-2", "polea-3"):
        positions = []
        for key, bucket in buckets.items():
            if key[0] == name:
                positions.append(bucket.pack()[0])
        stacked = np.concatenate(positions)
        high = stacked[stacked[:, 1] > 0.22]
        centroid = high.mean(axis=0)
        print(
            f"  {name} upper centroid {centroid.round(4).tolist()} "
            f"heading {np.degrees(heading(float(centroid[0]), float(centroid[2]))):.2f}°"
        )

    blob = bytearray()
    buffer_views = []
    accessors = []

    def align(pad: int = 0) -> None:
        while len(blob) % 4:
            blob.append(pad)

    def push_array(array: np.ndarray, target: int, component_type: int, type_name: str) -> int:
        align()
        payload = np.ascontiguousarray(array).tobytes()
        view_index = len(buffer_views)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": len(blob),
                "byteLength": len(payload),
                "target": target,
            }
        )
        blob.extend(payload)
        accessor = {
            "bufferView": view_index,
            "componentType": component_type,
            "count": int(array.shape[0]),
            "type": type_name,
        }
        if type_name == "VEC3":
            accessor["min"] = [float(value) for value in array.min(axis=0)]
            accessor["max"] = [float(value) for value in array.max(axis=0)]
        accessors.append(accessor)
        return len(accessors) - 1

    meshes = []
    out_nodes = []
    for name in order:
        primitives = []
        keys = sorted((key for key in buckets if key[0] == name), key=lambda item: item[1])
        for _name, material, _has_uv in keys:
            positions, normals, uvs, indices = buckets[(name, material, _has_uv)].pack()
            attributes = {
                "POSITION": push_array(positions, 34962, 5126, "VEC3"),
                "NORMAL": push_array(normals, 34962, 5126, "VEC3"),
            }
            if uvs is not None:
                attributes["TEXCOORD_0"] = push_array(uvs, 34962, 5126, "VEC2")
            primitives.append(
                {
                    "attributes": attributes,
                    "indices": push_array(indices, 34963, 5125, "SCALAR"),
                    "material": int(material),
                }
            )
        meshes.append({"name": name, "primitives": primitives})
        out_nodes.append({"name": name, "mesh": len(meshes) - 1})

    # Copy images after the geometry, 4-byte aligned, without a buffer target.
    images = []
    for image in document.get("images", []):
        view = document["bufferViews"][image["bufferView"]]
        start = view.get("byteOffset", 0)
        payload = binary[start : start + view["byteLength"]]
        align()
        buffer_views.append(
            {"buffer": 0, "byteOffset": len(blob), "byteLength": len(payload)}
        )
        blob.extend(payload)
        copied = {"bufferView": len(buffer_views) - 1, "mimeType": image.get("mimeType", "image/jpeg")}
        if "name" in image:
            copied["name"] = image["name"]
        images.append(copied)

    align()
    output_document = {
        "asset": {
            "version": "2.0",
            "generator": "PHYLO prepare-mesa-fuerzas.py",
        },
        "scene": 0,
        "scenes": [{"name": "mesa-fuerzas", "nodes": list(range(len(out_nodes)))}],
        "nodes": out_nodes,
        "meshes": meshes,
        "materials": document.get("materials", []),
        "textures": document.get("textures", []),
        "images": images,
        "samplers": document.get("samplers", []),
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(blob)}],
        "extras": {
            "phylo": {
                "units": "meters",
                "discDiameter": TARGET_DIAMETER,
                "angleZero": "+X, counterclockwise from above",
                "nodes": order,
            }
        },
    }

    json_chunk = json.dumps(output_document, separators=(",", ":")).encode("utf-8")
    while len(json_chunk) % 4:
        json_chunk += b" "
    while len(blob) % 4:
        blob.append(0)
    output_document["buffers"][0]["byteLength"] = len(blob)
    # Re-encode after the padded byteLength is final. Padding may change the
    # JSON size, so pad again and keep the buffer length equal to the chunk.
    json_chunk = json.dumps(output_document, separators=(",", ":")).encode("utf-8")
    while len(json_chunk) % 4:
        json_chunk += b" "

    total = 12 + 8 + len(json_chunk) + 8 + len(blob)
    header = struct.pack("<III", 0x46546C67, 2, total)
    json_header = struct.pack("<II", len(json_chunk), 0x4E4F534A)
    bin_header = struct.pack("<II", len(blob), 0x004E4942)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(header + json_header + json_chunk + bin_header + bytes(blob))
    print("wrote", args.output, "bytes", args.output.stat().st_size)


if __name__ == "__main__":
    main()
