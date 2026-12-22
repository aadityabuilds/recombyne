#!/usr/bin/env python3
"""DNA sequence optimization via DNAChisel with strict input validation."""

import json
import re
import sys
import traceback
from typing import Any, Dict, List, Optional, Tuple

DNACHISEL_AVAILABLE = True
try:
    from dnachisel import (
        AvoidChanges,
        AvoidHairpins,
        AvoidMatches,
        AvoidPattern,
        AvoidRareCodons,
        CircularDnaOptimizationProblem,
        CodonOptimize,
        DnaOptimizationProblem,
        EnforceGCContent,
        EnforcePatternOccurence,
        EnforceTerminalGCContent,
        EnforceTranslation,
    )
except ImportError:
    print("WARNING: DNAChisel is not installed; using pass-through fallback.", file=sys.stderr)
    DNACHISEL_AVAILABLE = False

DNA_RE = re.compile(r"^[ATGCN]+$")
PATTERN_RE = re.compile(r"^([A-Za-z0-9]+_site|[ATGCNRYSWKMBDHV]{2,50})$")
SPECIES_RE = re.compile(r"^[a-z0-9_]{2,40}$")
MAX_SEQUENCE_LENGTH = 100_000
MAX_SPECS = 25

VALID_CONSTRAINT_TYPES = {
    "AvoidPattern",
    "EnforceGCContent",
    "EnforceTranslation",
    "AvoidChanges",
    "AvoidMatches",
    "EnforcePatternOccurence",
    "AvoidHairpins",
    "EnforceTerminalGCContent",
    "AvoidRareCodons",
}

VALID_OBJECTIVE_TYPES = {"CodonOptimize"}

CONSTRAINT_TYPES = (
    {
        "AvoidPattern": AvoidPattern,
        "EnforceGCContent": EnforceGCContent,
        "EnforceTranslation": EnforceTranslation,
        "AvoidChanges": AvoidChanges,
        "AvoidMatches": AvoidMatches,
        "EnforcePatternOccurence": EnforcePatternOccurence,
        "AvoidHairpins": AvoidHairpins,
        "EnforceTerminalGCContent": EnforceTerminalGCContent,
        "AvoidRareCodons": AvoidRareCodons,
    }
    if DNACHISEL_AVAILABLE
    else {}
)

OBJECTIVE_TYPES = {"CodonOptimize": CodonOptimize} if DNACHISEL_AVAILABLE else {}


def _to_number(value: Any, kind: type) -> Any:
    if isinstance(value, bool):
        raise ValueError("Boolean is not a valid numeric parameter")
    return kind(value)


def _parse_location(raw: Any, seq_len: int) -> Optional[Tuple[int, int]]:
    if raw is None:
        return None
    if not isinstance(raw, (list, tuple)) or len(raw) != 2:
        raise ValueError("location must be a 2-element [start, end] array")
    start, end = _to_number(raw[0], int), _to_number(raw[1], int)
    if start < 0 or end > seq_len or start >= end:
        raise ValueError(f"Invalid location [{start}, {end}] for sequence of length {seq_len}")
    return (start, end)


def validate_constraint(spec: Dict[str, Any], seq_len: int) -> Tuple[str, Dict[str, Any]]:
    ctype = spec.get("type")
    if not isinstance(ctype, str) or ctype not in VALID_CONSTRAINT_TYPES:
        raise ValueError(f"Unknown constraint type: {ctype}")

    kwargs: Dict[str, Any] = {}
    loc = _parse_location(spec.get("location"), seq_len)
    if loc is not None:
        kwargs["location"] = loc

    if ctype in ("EnforceGCContent", "EnforceTerminalGCContent"):
        mini = _to_number(spec.get("mini", 0.3), float)
        maxi = _to_number(spec.get("maxi", 0.7), float)
        window = _to_number(spec.get("window", 50), int)
        if not (0.0 <= mini <= maxi <= 1.0):
            raise ValueError("GC bounds must satisfy 0 <= mini <= maxi <= 1")
        if not (1 <= window <= 10_000):
            raise ValueError("window must be between 1 and 10000")
        kwargs.update({"mini": mini, "maxi": maxi, "window": window})

    elif ctype in ("AvoidPattern", "EnforcePatternOccurence"):
        pattern = spec.get("pattern")
        if not isinstance(pattern, str) or not PATTERN_RE.match(pattern):
            raise ValueError("Invalid pattern; expected a restriction site name or IUPAC motif")
        kwargs["pattern"] = pattern
        if ctype == "EnforcePatternOccurence" and "occurences" in spec:
            occ = _to_number(spec["occurences"], int)
            if not (0 <= occ <= 100):
                raise ValueError("occurences must be between 0 and 100")
            kwargs["occurences"] = occ

    elif ctype == "AvoidHairpins":
        stem_raw = spec.get("stem_size", spec.get("min_stem_size", 6))
        stem_size = _to_number(stem_raw, int)
        hairpin_window = _to_number(spec.get("hairpin_window", 200), int)
        if not (3 <= stem_size <= 50):
            raise ValueError("stem_size must be between 3 and 50")
        if not (10 <= hairpin_window <= 5000):
            raise ValueError("hairpin_window must be between 10 and 5000")
        kwargs.update({"stem_size": stem_size, "hairpin_window": hairpin_window})

    elif ctype == "AvoidRareCodons":
        species = spec.get("species", "e_coli")
        if not isinstance(species, str) or not SPECIES_RE.match(species):
            raise ValueError("Invalid species identifier")
        threshold = _to_number(spec.get("threshold", 0.1), float)
        if not (0.0 <= threshold <= 1.0):
            raise ValueError("threshold must be between 0 and 1")
        kwargs.update({"species": species, "min_frequency": threshold})

    elif ctype == "AvoidMatches":
        seqs = spec.get("matches_sequences")
        if not isinstance(seqs, list) or len(seqs) > 20 or not all(isinstance(s, str) and DNA_RE.match(s.upper()) for s in seqs):
            raise ValueError("matches_sequences must be a list of up to 20 DNA strings")
        kwargs["matches_sequences"] = [s.upper() for s in seqs]

    elif ctype == "EnforceTranslation":
        if "translation" in spec:
            if not isinstance(spec["translation"], str) or len(spec["translation"]) > MAX_SEQUENCE_LENGTH:
                raise ValueError("Invalid translation string")
            kwargs["translation"] = spec["translation"]

    return ctype, kwargs


def validate_objective(spec: Dict[str, Any], seq_len: int) -> Optional[Tuple[str, Dict[str, Any]]]:
    otype = spec.get("type")
    if not isinstance(otype, str) or otype not in VALID_OBJECTIVE_TYPES:
        raise ValueError(f"Unknown objective type: {otype}")

    species = spec.get("species", "e_coli")
    if not isinstance(species, str) or not SPECIES_RE.match(species):
        raise ValueError("Invalid species identifier")

    kwargs: Dict[str, Any] = {"species": species}
    loc = _parse_location(spec.get("location"), seq_len)
    if loc is not None:
        start, end = loc
        aligned_end = start + ((end - start) // 3) * 3
        if aligned_end <= start:
            return None
        kwargs["location"] = (start, aligned_end)

    return otype, kwargs


def optimize_sequence(
    sequence: str,
    constraints: List[Dict[str, Any]],
    objectives: List[Dict[str, Any]],
    is_circular: bool = False,
) -> Dict[str, Any]:
    if not isinstance(sequence, str) or not sequence:
        return {"success": False, "error": "Sequence is required."}
    seq = sequence.upper()
    if len(seq) > MAX_SEQUENCE_LENGTH or not DNA_RE.match(seq):
        return {"success": False, "error": "Invalid DNA sequence."}
    if len(constraints) > MAX_SPECS or len(objectives) > MAX_SPECS:
        return {"success": False, "error": f"At most {MAX_SPECS} constraints/objectives allowed."}

    try:
        validated_constraints = [validate_constraint(c, len(seq)) for c in constraints]
        validated_objectives = [
            obj for o in objectives if (obj := validate_objective(o, len(seq))) is not None
        ]

        if any(o.get("type") == "CodonOptimize" for o in objectives) and not validated_objectives:
            return {
                "success": False,
                "error": "Selected region is too short for codon optimization (needs at least 3 bp).",
            }

        if not DNACHISEL_AVAILABLE:
            return {
                "success": True,
                "fallback": True,
                "optimized_sequence": seq,
                "constraints_summary": "DNAChisel not installed - returned original sequence",
                "objectives_summary": "",
                "all_constraints_passing": True,
            }

        constraint_objs = [CONSTRAINT_TYPES[ctype](**kwargs) for ctype, kwargs in validated_constraints]
        objective_objs = [OBJECTIVE_TYPES[otype](**kwargs) for otype, kwargs in validated_objectives]

        problem_cls = CircularDnaOptimizationProblem if is_circular else DnaOptimizationProblem
        problem = problem_cls(sequence=seq, constraints=constraint_objs, objectives=objective_objs)
        problem.resolve_constraints()
        if objective_objs:
            problem.optimize()

        return {
            "success": True,
            "fallback": False,
            "optimized_sequence": problem.sequence,
            "constraints_summary": problem.constraints_text_summary(),
            "objectives_summary": problem.objectives_text_summary() if objective_objs else "",
            "all_constraints_passing": problem.all_constraints_pass(),
        }
    except Exception as exc:
        print(traceback.format_exc(), file=sys.stderr)
        return {"success": False, "error": str(exc)}


def main() -> None:
    try:
        raw = open(sys.argv[1], "r", encoding="utf-8").read() if len(sys.argv) == 3 else sys.stdin.read()
        data = json.loads(raw)
        result = optimize_sequence(
            sequence=data.get("sequence", ""),
            constraints=data.get("constraints", []),
            objectives=data.get("objectives", []),
            is_circular=bool(data.get("isCircular", False)),
        )
    except Exception as exc:
        print(traceback.format_exc(), file=sys.stderr)
        result = {"success": False, "error": str(exc)}

    encoded = json.dumps(result)
    if len(sys.argv) == 3:
        with open(sys.argv[2], "w", encoding="utf-8") as f:
            f.write(encoded)
    else:
        sys.stdout.write(encoded)

    sys.exit(0 if result.get("success") else 1)


if __name__ == "__main__":
    main()
