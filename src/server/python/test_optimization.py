#!/usr/bin/env python3
"""Tests for DNA optimization stdin/stdout interface and input validation."""

import json
import os
import subprocess
import sys

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dna_optimization.py")
TEST_SEQUENCE = "ATCCGGATATAAGTTGTGGTGAGCGCCTGATCGACAGGTTTCCCGACTGGAAAGCGGGCAGTGAGCGCAACGCAATTAATGTGAGTTAGCTCACTCATTAGGCACCCC"


def run_optimizer(payload: dict) -> tuple[int, dict]:
    proc = subprocess.run(
        [sys.executable, SCRIPT],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    return proc.returncode, json.loads(proc.stdout)


def main() -> None:
    code, res = run_optimizer(
        {
            "sequence": TEST_SEQUENCE,
            "constraints": [{"type": "EnforceGCContent", "mini": 0.4, "maxi": 0.6, "window": 50}],
            "objectives": [],
            "isCircular": False,
        }
    )
    assert code == 0 and res["success"] is True, f"Valid optimization failed: {res}"
    assert len(res["optimized_sequence"]) == len(TEST_SEQUENCE)

    code, res = run_optimizer({"sequence": "INVALID_DNA_123", "constraints": [], "objectives": []})
    assert code != 0 and res["success"] is False, f"Invalid DNA should fail: {res}"

    code, res = run_optimizer(
        {
            "sequence": TEST_SEQUENCE,
            "constraints": [{"type": "EnforceGCContent", "mini": 0.9, "maxi": 0.7, "window": 50}],
            "objectives": [],
        }
    )
    assert code != 0 and res["success"] is False, f"Invalid GC bounds should fail: {res}"

    code, res = run_optimizer(
        {
            "sequence": TEST_SEQUENCE,
            "constraints": [{"type": "AvoidPattern", "pattern": "(a+)+$"}],
            "objectives": [],
        }
    )
    assert code != 0 and res["success"] is False, f"Invalid regex pattern should fail: {res}"
    print("All DNA optimization checks passed.")


if __name__ == "__main__":
    main()
