#!/usr/bin/env python3
"""
Minimal Mapbox Vector Tile (MVT 2.1) encoder for test fixtures.

Encodes points and lines with string, integer, double and boolean properties.

Reference: https://github.com/mapbox/vector-tile-spec/tree/master/2.1
"""

import struct


def varint(v):
    out = bytearray()
    while v >= 0x80:
        out.append((v & 0x7F) | 0x80)
        v >>= 7
    out.append(v)
    return bytes(out)


def zigzag(v):
    return (v << 1) ^ (v >> 31)


def field(number, wiretype, payload):
    key = varint((number << 3) | wiretype)
    if wiretype == 0:
        return key + varint(payload)
    if wiretype == 1:
        return key + payload
    return key + varint(len(payload)) + payload  # wiretype 2


def packed(number, values):
    return field(number, 2, b"".join(varint(v) for v in values))


def encode_value(v):
    if isinstance(v, bool):
        return field(7, 0, int(v))
    if isinstance(v, int):
        return field(6, 0, (v << 1) ^ (v >> 63)) if v < 0 else field(5, 0, v)
    if isinstance(v, float):
        return field(3, 1, struct.pack("<d", v))
    return field(1, 2, str(v).encode())


def geometry(kind, points):
    """points: [(x, y), ...] in tile units; kind 1 = point, 2 = line"""
    cmds = []
    cx = cy = 0

    def delta(x, y):
        nonlocal cx, cy
        dx, dy = x - cx, y - cy
        cx, cy = x, y
        return [zigzag(dx), zigzag(dy)]

    cmds.append((1 & 7) | (1 << 3))  # MoveTo, one point
    cmds += delta(*points[0])
    if kind == 2:
        cmds.append((2 & 7) | ((len(points) - 1) << 3))  # LineTo
        for p in points[1:]:
            cmds += delta(*p)
    return cmds


def encode_layer(name, features, extent=4096):
    """features: [(kind, [(x, y), ...], {property: value})]"""
    keys, values = [], []
    key_index, value_index = {}, {}
    out = field(15, 0, 2) + field(1, 2, name.encode())
    for kind, points, props in features:
        tags = []
        for k, v in props.items():
            if k not in key_index:
                key_index[k] = len(keys)
                keys.append(k)
            vk = (type(v).__name__, v)
            if vk not in value_index:
                value_index[vk] = len(values)
                values.append(v)
            tags += [key_index[k], value_index[vk]]
        feature = packed(2, tags) + field(3, 0, kind) + packed(4, geometry(kind, points))
        out += field(2, 2, feature)
    for k in keys:
        out += field(3, 2, k.encode())
    for v in values:
        out += field(4, 2, encode_value(v))
    out += field(5, 0, extent)
    return out


def encode(layers):
    """layers: {name: [(kind, [(x, y), ...], {property: value})]}"""
    return b"".join(field(3, 2, encode_layer(name, feats)) for name, feats in layers.items())
