# LensDesigner
[NeurIPS 2026] LensDesigner Official Codes

## Running LensDesigner

LensDesigner retrieves starting prescriptions from LensLib, refines the geometry
with local ray tracing, and can use a Windows OpticStudio bridge for Zemax DLS
and final verification.

1. Install the client dependencies from `requirements-zemax-client.txt`.
2. Set `LENS_LIBRARY` to a trusted local LensLib `lenses.pkl`.
3. Use `python eval.py --help` to see the retrieval, local refinement, and Zemax
   commands. See [REPRODUCE.txt](REPRODUCE.txt) for model and bridge setup.

The checkout includes a development testset and material data.

## LensLib

The LensLib prescription library is distributed separately. We will add the
download link here when it is available. Once downloaded, set `LENS_LIBRARY`
to the local `lenses.pkl` file.
