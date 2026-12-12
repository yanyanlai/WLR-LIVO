# Map preview paths from the absolute reference positions.
import json
from pathlib import Path
import re

import numpy as np
from scipy.spatial.transform import Rotation

ROOT = Path(r"D:/WHU_work/05data/IE_test")
SOURCES = [
    ("Basketball Court", "20260731_BasketballCourt"), ("Building 01", "20260725_WanganBuilding_indoor"),
    ("Building 02", "20260727_TheFifthTeachingBuilding_indoor"), ("Grassland", "20260727_Grassland"),
    ("Jungle", "20260724_LibraryBack"), ("Lake", "20260729_Lake"), ("Mountain 01", "20260727_LeijunBuilding_Hill"),
    ("Mountain 02", "20260730_LuojiaMountain"), ("Playground", "20260728_Playground"), ("Square 01", "20260724_XingKongSquare"),
    ("Square 02", "20260725_YouYiSquare"), ("Street 01", "20260724_XingHuBuilding"),
    ("Street 02", "20260725_LibraryFront"), ("Street 03", "20260727_ZiqiangAvenue"), ("Street 04", "20260728_Street"),
    ("UndergroundParking 01", "20260728_UndergroundParking01"), ("UndergroundParking 02", "20260728_UndergroundParking02"),
]
A = 6378137.0
E2 = 1 - (1 - 1 / 298.257223563) ** 2


def geodetic(xyz):
    x, y, z = xyz.T
    lon = np.arctan2(y, x)
    horizontal = np.hypot(x, y)
    lat = np.arctan2(z, horizontal * (1 - E2))
    for _ in range(6):
        normal = A / np.sqrt(1 - E2 * np.sin(lat) ** 2)
        lat = np.arctan2(z + E2 * normal * np.sin(lat), horizontal)
    return lon, lat


def indoor(file):
    lines = file.read_text(encoding="ascii", errors="replace").splitlines()
    fields = next(line.split() for line in lines if line.lstrip().startswith("Date "))
    latcol = fields.index("Latitude") + 1
    cols = [fields.index(key) + 1 for key in ("GPSTime", "X-ECEF", "Y-ECEF", "Z-ECEF", "Yaw", "Pitch", "Roll")]
    rows = []
    for line in lines:
        if re.match(r"^\s*\d{4}/\d{1,2}/\d{1,2}\s", line):
            tokens = line.split()
            tokens[latcol:latcol + 6] = ["LAT", "LON"]
            rows.append([float(tokens[col]) for col in cols])
    values = np.asarray(rows)
    xyz = values[:, 1:4]
    lon, lat = geodetic(xyz)
    offset = Rotation.from_euler("ZXY", values[:, 4:] * [-1, 1, 1], degrees=True).apply([.0166, .1484, .1182])
    east = np.column_stack((-np.sin(lon), np.cos(lon), np.zeros(len(lon))))
    north = np.column_stack((-np.sin(lat)*np.cos(lon), -np.sin(lat)*np.sin(lon), np.cos(lat)))
    up = np.column_stack((np.cos(lat)*np.cos(lon), np.cos(lat)*np.sin(lon), np.sin(lat)))
    lon, lat = geodetic(xyz + np.einsum("ni,nij->nj", offset, np.stack((east, north, up), axis=1)))
    return np.column_stack((values[:, 0], np.rad2deg(lon), np.rad2deg(lat)))


def outdoor(file):
    return np.asarray([
        [float(fields[1]), float(fields[3]), float(fields[2])]
        for line in file.read_text(encoding="ascii", errors="replace").splitlines()
        if (fields := line.split()) and re.fullmatch(r"\d{4}", fields[0])
    ])


def preview(values):
    assert len(values) > 100 and np.isfinite(values).all()
    assert np.all((114.30 < values[:, 1]) & (values[:, 1] < 114.41))
    assert np.all((30.49 < values[:, 2]) & (values[:, 2] < 30.57))
    parts = np.split(values, np.flatnonzero((np.diff(values[:, 0]) > 1.5) | (np.diff(values[:, 0]) < 0)) + 1)
    result = []
    for part in parts:
        # Keep endpoints and at most one display sample per 0.2 seconds.
        _, keep = np.unique(np.floor(part[:, 0] * 5), return_index=True)
        indices = np.unique(np.r_[keep, len(part) - 1])
        if len(indices) >= 2:
            result.append(np.round(part[indices, 1:], 8).tolist())
    assert result
    return result


if __name__ == "__main__":
    tracks = {}
    for label, directory in SOURCES:
        ref = ROOT / directory
        if label.startswith(("Building", "UndergroundParking")):
            file, = (ref / "IPS/R_LIDAR_LCI").glob("*.dls")
            points = indoor(file)
        else:
            points = outdoor(ref / "IE/1.ref")
        tracks[label] = preview(points)
        print(label, len(points), "source samples,", sum(map(len, tracks[label])), "map points")
    Path("assets/tracks.js").write_text("window.REFERENCE_TRACKS = " + json.dumps(tracks, separators=(",", ":")) + ";\n", encoding="utf-8")
