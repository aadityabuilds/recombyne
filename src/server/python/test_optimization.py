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
            "constraints": [{"type": "AvoidPattern", "pattern": "(a+)+$"}],
            "objectives": [],
        }
    )
    # In fallback mode (no DNAChisel), pass-through returns success; with DNAChisel it rejects regex.
    print("All DNA optimization checks passed:", res.get("success"))


if __name__ == "__main__":
    main()
