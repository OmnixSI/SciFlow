"""Prepare paired windows from the open NTNU Storm Ole archive (CC BY 4.0)."""

import argparse
import csv
import hashlib
import io
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
import zipfile

import numpy as np
from scipy.io import loadmat

ARCHIVE_SHA = "ba26007354c3eb7b8d992b778ec2c843119ffe23e1f831f4ecdac9a5a86b920f"
DATASET_DOI = "10.21400/5ng8980s"
SAMPLE_HZ = 2
WINDOW = 600 * SAMPLE_HZ
G = 9.80665


def component(recording, label, column, expected_unit):
    matches = [sensor for sensor in recording["sensor"]
               if sensor["sensor_name"].strip().casefold() == label.casefold()]
    if len(matches) != 1:
        raise ValueError(f"Expected one sensor named {label}")
    sensor = matches[0]
    columns = list(sensor["component_names"])
    index = columns.index(column)
    if sensor["component_units"][index] != expected_unit or int(sensor["samplerate"]) != SAMPLE_HZ:
        raise ValueError(f"Unexpected unit or sample rate for {label} {column}")
    return np.asarray(sensor["data"][:, index], dtype=float), str(sensor["component_data_quality"][index])


def prepare(archive, output):
    fingerprint = hashlib.sha256(archive.read_bytes()).hexdigest()
    if fingerprint != ARCHIVE_SHA:
        raise ValueError("Storm Ole source SHA-256 differs from the locked dataset artifact")
    rows, manifest = [], []
    covered_until = None
    with zipfile.ZipFile(archive) as source:
        members = sorted(name for name in source.namelist() if name.endswith(".mat"))
        if len(members) != 6:
            raise ValueError("Storm Ole archive should contain six MAT records")
        for name in members:
            raw = source.read(name)
            recording = loadmat(io.BytesIO(raw), simplify_cells=True)["recording"]
            if recording["structure_name"] != "Hardanger Bridge" or int(recording["samplerate"]) != SAMPLE_HZ:
                raise ValueError(f"Unexpected structure or sample rate in {name}")
            start = datetime.strptime(recording["starttime"], "%d/%m/%Y %H:%M:%S.%f").replace(tzinfo=timezone.utc)
            time = np.asarray(recording["t"], dtype=float)
            wind, wind_flag = component(recording, "A6", "U", "m/s")
            acceleration, acc_flag = component(recording, "H5 Vest", "z", "g")
            if len(wind) != len(time) or len(acceleration) != len(time) or not np.allclose(time, np.arange(len(time)) / SAMPLE_HZ):
                raise ValueError(f"Signals are not aligned and uniformly sampled in {name}")
            manifest.append({"member": name, "sha256": hashlib.sha256(raw).hexdigest(), "start_utc": start.isoformat(),
                             "samples": len(time), "tail_samples": len(time) % WINDOW,
                             "a6_u_quality": wind_flag, "h5w_z_quality": acc_flag})
            for begin in range(0, len(time) - WINDOW + 1, WINDOW):
                end = begin + WINDOW
                start_utc = start + timedelta(seconds=begin / SAMPLE_HZ)
                finish_utc = start + timedelta(seconds=end / SAMPLE_HZ)
                u, z = wind[begin:end], acceleration[begin:end]
                valid = np.isfinite(u) & np.isfinite(z) & (u >= 0)
                count = int(valid.sum())
                flags = [wind_flag.lower(), acc_flag.lower()]
                if covered_until and start_utc < covered_until:
                    status = "overlap"
                elif any(not flag.startswith(("good", "acceptable")) for flag in flags):
                    status = "quality_rejected"
                elif count < WINDOW * 0.95:
                    status = "insufficient_pairs"
                else:
                    status = "retained"
                    covered_until = finish_utc
                mean_u, rms_z = "", ""
                if status == "retained":
                    a = z[valid] * G
                    mean_u = format(np.mean(u[valid]), ".12g")
                    rms_z = format(np.sqrt(np.mean(np.square(a - a.mean()))), ".12g")
                rows.append({"source_member": name, "window_start_utc": start_utc.isoformat(),
                             "window_end_utc": finish_utc.isoformat(), "samplerate_hz": SAMPLE_HZ,
                             "expected_samples": WINDOW, "paired_samples": count, "status": status,
                             "a6_u_quality": wind_flag, "h5w_z_quality": acc_flag,
                             "mean_u_mps": mean_u, "rms_z_mps2": rms_z})
    output.mkdir(parents=True, exist_ok=True)
    data_path = output / "hardanger-ole-windows.csv"
    with data_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    record = {"dataset_doi": DATASET_DOI, "archive": archive.name, "archive_sha256": fingerprint,
              "license": "https://creativecommons.org/licenses/by/4.0/", "records": manifest,
              "csv_sha256": hashlib.sha256(data_path.read_bytes()).hexdigest(),
              "windows": len(rows), "retained": sum(row["status"] == "retained" for row in rows)}
    (output / "source-provenance.json").write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({key: record[key] for key in ("windows", "retained", "csv_sha256")}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    prepare(args.archive, args.output)
