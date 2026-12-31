"""Cryptographically secure derangement generator with optional exclusion pairs."""

from __future__ import annotations

import secrets
from typing import Iterable, Optional, Sequence

_CSPRNG = secrets.SystemRandom()


def _normalize_forbidden(
    participant_ids: Sequence[str],
    forbidden_pairs: Optional[Iterable[tuple[str, str]]],
) -> set[tuple[str, str]]:
    id_set = set(participant_ids)
    blocked: set[tuple[str, str]] = set()
    if not forbidden_pairs:
        return blocked
    for a, b in forbidden_pairs:
        if a in id_set and b in id_set and a != b:
            blocked.add((a, b))
            blocked.add((b, a))
    return blocked


def _solve_backtracking(
    givers: Sequence[str],
    blocked: set[tuple[str, str]],
) -> Optional[dict[str, str]]:
    """Find a randomized valid derangement respecting bidirectional exclusion rules."""
    n = len(givers)
    allowed: dict[str, list[str]] = {}
    for g in givers:
        opts = [r for r in givers if r != g and (g, r) not in blocked]
        if not opts:
            return None
        _CSPRNG.shuffle(opts)
        allowed[g] = opts

    used: set[str] = set()
    assignment: dict[str, str] = {}

    def backtrack() -> bool:
        if len(assignment) == n:
            return True
        # Pick unassigned giver with fewest remaining valid recipients (MRV heuristic).
        best_g = None
        best_opts: list[str] = []
        for g in givers:
            if g in assignment:
                continue
            opts = [r for r in allowed[g] if r not in used]
            if not opts:
                return False
            if best_g is None or len(opts) < len(best_opts):
                best_g = g
                best_opts = opts
        _CSPRNG.shuffle(best_opts)
        for r in best_opts:
            assignment[best_g] = r
            used.add(r)
            if backtrack():
                return True
            del assignment[best_g]
            used.remove(r)
        return False

    return assignment if backtrack() else None


def generate_derangement(
    participant_ids: Sequence[str],
    forbidden_pairs: Optional[Iterable[tuple[str, str]]] = None,
) -> dict[str, str]:
    """Return a fair one-to-one mapping with zero self-matches and zero forbidden pairs."""
    unique_ids = list(participant_ids)
    n = len(unique_ids)
    if n < 2:
        raise ValueError("At least 2 participants are required for a Surprise draw.")
    if len(set(unique_ids)) != n:
        raise ValueError("Duplicate participant IDs detected.")

    blocked = _normalize_forbidden(unique_ids, forbidden_pairs)

    if n == 2:
        if (unique_ids[0], unique_ids[1]) in blocked:
            raise ValueError(
                "Exclusion rules make this draw impossible — remove the rule or add more participants."
            )
        mapping = {unique_ids[0]: unique_ids[1], unique_ids[1]: unique_ids[0]}
        verify_derangement(unique_ids, mapping, blocked)
        return mapping

    # Fast uniform rejection sampling first (covers all unconstrained & lightly constrained cases).
    receivers = list(unique_ids)
    max_attempts = 250 if blocked else 5000
    for _ in range(max_attempts):
        _CSPRNG.shuffle(receivers)
        if all(
            giver != receiver and (giver, receiver) not in blocked
            for giver, receiver in zip(unique_ids, receivers)
        ):
            mapping = dict(zip(unique_ids, receivers))
            verify_derangement(unique_ids, mapping, blocked)
            return mapping

    # Randomized MRV backtracking for tightly constrained exclusion graphs.
    if blocked:
        solved = _solve_backtracking(unique_ids, blocked)
        if solved is not None:
            verify_derangement(unique_ids, solved, blocked)
            return solved
        raise ValueError(
            "Exclusion rules make a valid draw impossible. Try removing an exclusion or inviting more friends."
        )

    raise RuntimeError("Could not generate a valid derangement. Please retry.")


def verify_derangement(
    participant_ids: Sequence[str],
    mapping: dict[str, str],
    forbidden_pairs: Optional[Iterable[tuple[str, str]]] = None,
) -> None:
    """Validate bijection, zero-self-match, and exclusion-pair invariants."""
    expected = set(participant_ids)
    if len(expected) < 2:
        raise ValueError("Derangement requires at least 2 participants.")
    if len(mapping) != len(expected):
        raise ValueError("Assignment count does not match participant count.")
    if set(mapping.keys()) != expected:
        raise ValueError("Not every participant is assigned as a giver.")
    if set(mapping.values()) != expected:
        raise ValueError("Recipients are not unique or do not match participant roster.")
    blocked = _normalize_forbidden(participant_ids, forbidden_pairs)
    for giver, receiver in mapping.items():
        if giver == receiver:
            raise ValueError("Self-match detected in Surprise draw.")
        if (giver, receiver) in blocked:
            raise ValueError("Excluded pair detected in Surprise draw.")
