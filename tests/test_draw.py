import math
from collections import Counter

import pytest

from backend.draw import generate_derangement, verify_derangement


def test_derangement_requires_at_least_two():
    with pytest.raises(ValueError):
        generate_derangement([])
    with pytest.raises(ValueError):
        generate_derangement(["solo"])


def test_derangement_rejects_duplicate_ids():
    with pytest.raises(ValueError):
        generate_derangement(["a", "a", "b"])


@pytest.mark.parametrize("n", [2, 3, 4, 5, 8, 12, 25, 50])
def test_derangement_invariants_across_sizes(n):
    ids = [f"p-{i}" for i in range(n)]
    for _ in range(40):
        mapping = generate_derangement(ids)
        verify_derangement(ids, mapping)
        assert set(mapping.keys()) == set(ids)
        assert set(mapping.values()) == set(ids)
        for giver, receiver in mapping.items():
            assert giver != receiver


def test_derangement_distribution_is_roughly_uniform_for_n4():
    # For n=4 there are 9 derangements; verify all 9 occur with balanced frequency.
    ids = ["A", "B", "C", "D"]
    counts = Counter()
    trials = 1800
    for _ in range(trials):
        m = generate_derangement(ids)
        key = tuple(m[x] for x in ids)
        counts[key] += 1
    assert len(counts) == 9
    expected = trials / 9  # 200
    for k, c in counts.items():
        # Loose 4-sigma bounds to avoid flakiness while catching real bias
        sd = math.sqrt(expected * (1 - 1 / 9))
        assert abs(c - expected) < 4.5 * sd
