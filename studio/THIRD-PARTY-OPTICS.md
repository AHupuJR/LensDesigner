# Optical code provenance

- Optiland 0.6.3, MIT: actual production ray tracing, iterative pupil aiming, RadialAperture clipping, materials, FFT analysis and file writers. https://github.com/optiland/optiland
- DeepLens, Apache-2.0, commit 911bb9d334fce7e20a4407c4506ac683b52ff246: GeoLensOptim.loss_bound sampling adapted into backend/deeplens_clearance.py and used by every physical geometry acceptance check. Original copyright/license and modification notice accompany deployment. https://github.com/vccimaging/DeepLens/blob/911bb9d334fce7e20a4407c4506ac683b52ff246/deeplens/geolens_pkg/optim.py
- AutoLens e58db32f3a0b07f25861b5839a45970f77b5c947: reviewed constraint/optimization organization; its CUDA/PyTorch training pipeline is not deployed.
- os-optics 2ccf0c3e93760f4ba9dfc212312f66f83339eaa9: reviewed physical-aperture interfaces; not added as a second production engine.
- The supplied AHupuJR/LensDesigner GitHub URL returned HTTP 404 during this audit; no code from that URL is claimed as integrated.

This deployment is a bounded, checked design workflow. It is not a full reproduction of any research paper or a manufacturing certification.

Copilot c1 packaging change: Optiland visualization/system/__init__.py loads desktop viewers lazily; system/utils.py imports VTK only inside the two desktop 3D helper functions. Original MIT notices are retained. Ray/geometry/optimization mathematics are unchanged by these packaging edits.
