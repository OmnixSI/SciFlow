"""Independently reproduce the Hardanger case's CSV statistics with NumPy."""

import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np


def describe(response):
    q1, median, q3 = np.quantile(response, [0.25, 0.5, 0.75], method="linear")
    return {"count": response.size, "q1": float(q1), "median": float(median), "q3": float(q3)}


def compare(wind, response, tail):
    qlow, qhigh = np.quantile(wind, [tail, 1 - tail], method="linear")
    low = describe(response[wind <= qlow])
    high = describe(response[wind >= qhigh])
    return {"lowCut": float(qlow), "highCut": float(qhigh), "low": low, "high": high,
            "ratio": high["median"] / low["median"], "difference": high["median"] - low["median"]}


def verify(actual, expected, prefix=""):
    for key, value in expected.items():
        field = prefix + key
        if isinstance(value, dict):
            verify(actual[key], value, field + ".")
        elif not math.isclose(actual[key], value, rel_tol=1e-12, abs_tol=1e-12):
            raise ValueError(f"{field}: SciFlow={actual[key]} NumPy={value}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("sciflow_run", type=Path)
    args = parser.parse_args()
    with args.csv.open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    selected = [row for row in rows if row["status"] == "retained"]
    wind = np.array([float(row["mean_u_mps"]) for row in selected])
    response = np.array([float(row["rms_z_mps2"]) for row in selected])
    result = {"paired": len(selected), "omitted": len(rows) - len(selected),
              "primary": compare(wind, response, 1 / 3), "sensitivity": compare(wind, response, 1 / 4)}
    saved = json.loads(args.sciflow_run.read_text(encoding="utf-8"))
    if hashlib.sha256(args.csv.read_bytes()).hexdigest() != saved["inputSha256"]:
        raise ValueError("CSV digest does not match the recorded SciFlow input")
    verify(saved["figure"]["comparison"], result)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
