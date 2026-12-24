import pytest

from reachy_mini_safeshell_live.moves import load_all


@pytest.fixture(scope="session")
def moves():
    return load_all()
