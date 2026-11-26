"""Bounded least-squares adapter for a NumPy residual vector."""

import numpy as np
from scipy import optimize


def solve(residuals, initial, bounds, *, max_evaluations, jacobian):
    """Fit normalized variables with a trust region and explicit bounds."""
    return optimize.least_squares(
        residuals,
        np.asarray(initial, dtype=float),
        method="trf",
        bounds=bounds,
        max_nfev=max_evaluations,
        jac=jacobian,
        ftol=1e-3,
    )
