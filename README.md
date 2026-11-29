# LensDesigner: A Self-Improving Agent for Optical Lens Design

Lei Sun, Haoran Liang, Dannong Xu, Yao Gao, Yuyu Geng, Jinjin Gu, Kaiwei Wang, Danda Pani Paudel, Luc Van Gool

**[NeurIPS 2026] Official implementation** · **[Project Page](https://ahupujr.github.io/LensDesigner/)** · **[Paper (arXiv)](https://arxiv.org/abs/2609.30450)** · **[PDF](https://arxiv.org/pdf/2609.30450)**

**Release status:** Code and the [LensLib100K download](https://pan.quark.cn/s/50b50d1ee343) are available. A Google Drive mirror will be announced. The paper's LensArena task file is pending release. Download LensLib100K separately before running the retrieval, design, or benchmark examples below.

## Introduction

Optical lens design depends on expert experience to choose a starting structure and navigate a difficult optimization space. **LensDesigner** automates this workflow: it retrieves physically compatible seeds from **LensLib100K**, coordinates optical tools using simulation feedback, and accumulates reusable design skills from previous attempts. A curriculum agent proposes increasingly challenging tasks, allowing the system to improve its design strategies without updating model weights. We also introduce **LensArena**, a benchmark of 120 optical design tasks covering conventional and extreme specifications. The work focuses on spherical imaging lenses.

<p align="center">
  <img src="figures/teaser.png" alt="LensDesigner mirrors human optical designers through retrieval, simulation, and self-evolution." width="100%">
</p>

*Figure 1 from the paper: from experience-driven manual design to an agent that accumulates optical design skills.*

## News

- **September 24, 2026:** The [arXiv paper](https://arxiv.org/abs/2609.30450) is available.
- **September 2026:** 🎉 Our paper was accepted to **NeurIPS 2026**!

## Installation

The system has a Python client for retrieval and agent orchestration, and a Windows bridge for Zemax optimization and verification. Retrieval and local refinement can run without Zemax or a planner API. Full agent runs require both an LLM endpoint and the OpticStudio bridge.

| Workflow | Required resources |
| --- | --- |
| Retrieve / locally refine a seed | Client dependencies and LensLib |
| Zemax smoke check | Client dependencies, LensLib, and the Windows OpticStudio bridge |
| Agent design / benchmark | All of the above and a planner endpoint |
| Skill distillation | Agent setup and a configured Gemini endpoint |

### Client environment

Use a separate **Python 3.12** environment. The pinned NumPy and SciPy versions require Python 3.12 or newer:

```bash
git clone https://github.com/AHupuJR/LensDesigner.git
cd LensDesigner

conda create -n lensdesigner python=3.12 -y
conda activate lensdesigner
python -m pip install -r requirements-zemax-client.txt
python -m pip check
python eval.py --help
```

The client dependencies include LangChain, NumPy, SciPy, python-dotenv, and Requests. A GPU is needed if you choose to serve the planner locally; an externally hosted model endpoint can also be used.

Download the LensLib prescription library (see [Dataset](#dataset)), then point to its local file:

```bash
export LENS_LIBRARY=/absolute/path/to/LensLib/lenses.pkl
```

For optional semantic retrieval with a compatible prebuilt FAISS index:

```bash
python -m pip install faiss-cpu langchain-community langchain-huggingface
export LENS_FAISS_DIR=/absolute/path/to/faiss_index
export EMB_MODEL=shibing624/text2vec-base-chinese
```

The index directory should contain `index.faiss` and `index.pkl`, built with the same embedding model and aligned to the same prescription library. The numeric `retrieve` example below does not use this semantic index. Load prescription and index files only from trusted sources.

### Planner and distillation models

Set the following variables in your shell. Alternatively, put the same `NAME=value` assignments in a `.env` file at the repository root:

```bash
export LENS_LLM_BASE_URL=http://127.0.0.1:8000/v1
export LENS_LLM_MODEL=Qwen3-32B
export LENS_LLM_API_KEY=EMPTY
export LENS_LLM_DISABLE_THINKING=1
```

The planner expects an OpenAI-compatible endpoint. The paper uses locally served Qwen3-32B with thinking disabled. Set `LENS_LLM_API_KEY` to your provider key when authentication is required. For endpoints that do not support the Qwen chat-template override, set `LENS_LLM_DISABLE_THINKING=0`.

To enable Gemini reranking and trajectory-based skill distillation:

```bash
export GEMINI_API_KEY=your_gemini_api_key
export GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
export GEMINI_MODEL_SELECT=gemini-3-flash-preview
export GEMINI_MODEL_DISTILL=gemini-3-flash-preview
```

These are the model names used in the paper; use an available compatible endpoint for your deployment.

### Windows OpticStudio bridge

On a Windows machine, install **64-bit Python** and a licensed **Ansys Zemax OpticStudio** with ZOS-API and the **CDGM glass catalog**. Copy `zemax_bridge.py` and `requirements-zemax-bridge.txt` to that machine and run in PowerShell:

```powershell
py -m pip install -r requirements-zemax-bridge.txt
$env:ZEMAX_DIR = 'C:\Program Files\Ansys Zemax OpticStudio 2024 R1.00'
py zemax_bridge.py
```

Set `ZEMAX_DIR` to your installation directory containing `ZOSAPI.dll` and `ZOSAPI_Interfaces.dll`. The bridge first attempts a standalone connection, then an Interactive Extension connection if enabled in OpticStudio.

The bridge listens on `127.0.0.1:5000` by default. For a remote Windows host, forward this port over a private connection. On the client:

```bash
export ZEMAX_BRIDGE_URL=http://127.0.0.1:5000
python eval.py check-bridge
```

The bridge shares one OpticStudio session; run one client at a time. See [REPRODUCE.txt](REPRODUCE.txt) for further configuration details.

## Getting Started

### Minimal example: retrieve a starting lens

After installing the client dependencies and setting `LENS_LIBRARY`:

```bash
python eval.py retrieve --query 'FOV=35 F/2.8'
```

This retrieves candidate prescriptions and ranks the shortlist using local ray tracing. It does not require the planner or OpticStudio. If `GEMINI_API_KEY` is configured, retrieval also attempts model-based shortlist selection; otherwise it falls back to numeric selection. The LensLib file is distributed separately and is required for this example.

In the output, `results[].rms` is the library's cached RMS. Use `results[].target_assessment.worst_rms_mm` and its `valid` flag to inspect the local trace at the requested specifications. These local measurements are not final Zemax verification.

To refine a retrieved seed locally and save its prescription and measurements:

```bash
python eval.py local --query 'FOV=35 F/2.8' --output runtime/local.json
```

### Run the design agent

With the planner and OpticStudio bridge configured:

```bash
python eval.py design \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/design.json
```

The agent retrieves a seed, coordinates optical edits and optimization, and reports the final Zemax measurements. The JSON summary is saved to `runtime/design.json`, with session artifacts in `runtime/design/`. Choose a fresh output name for each run.

The numeric query syntax uses the following conventions:

| Query term | Meaning | Unit |
| --- | --- | --- |
| `FOV=35` | Full field of view (the edge field is at 17.5°) | degrees |
| `F/2.8` | Target F-number | dimensionless |
| `EFFL=50` | Optional target effective focal length | mm |
| `RMS<0.05` | Maximum allowed worst-field RMS spot radius | mm (0.05 mm = 50 µm) |

For example, add `EFFL=50` when a specific focal length is required: `FOV=35 F/2.8 EFFL=50 RMS<0.05`.

For a fixed smoke check that prepares a seed, runs five Zemax DLS cycles, and saves a `.zmx` prescription:

```bash
python eval.py smoke \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/smoke.json
```

Use `python eval.py --help` to inspect all commands.

## Method

<p align="center">
  <img src="figures/method.png" alt="LensDesigner pipeline: optics-aware seed retrieval, orchestration of optical tools, and curriculum-guided skill accumulation and reuse." width="100%">
</p>

*Figure 3 from the [paper](https://arxiv.org/abs/2609.30450): overview of LensDesigner.*

- **Optics-Aware Retrieval.** LensLib100K supplies structural seeds matched to the requested optical specifications, giving the agent a physically meaningful starting point.
- **Macro Orchestration and Optical Tools.** The agent aligns focal length, edits lens geometry and materials, and invokes local optimization. Physical checks guide the process, while Zemax provides final verification.
- **Optics-Aware Self-Evolving.** A curriculum agent proposes tasks near the design agent's capability boundary. Design trajectories connect actions to optical feedback; reflection extracts useful strategies and constraints for a persistent skill library.

In this checkout, the local calculator supports inexpensive geometric spot measurements and seed refinement. Final benchmark metrics and pass decisions come from OpticStudio. Implementation and reproduction details are documented in [REPRODUCE.txt](REPRODUCE.txt).

## Results

Visit the **[Results & Downloads page](https://ahupujr.github.io/LensDesigner/downloads.html)** for available files and release status.

| Artifact | Download / status |
| --- | --- |
| Published qualitative lens layouts and spot diagrams | [PNG](https://ahupujr.github.io/LensDesigner/assets/images/qualitative.png) |
| Published self-evolution trajectory | [PNG](https://ahupujr.github.io/LensDesigner/assets/images/trajectory.png) |
| Empty learned-skill baseline for inference | [JSON](examples/skills_before.json) |
| Full LensArena result archive, per-task metrics, and Zemax prescriptions | TODO — pending release |
| Paper's before/after self-evolution skill snapshots | TODO — pending release |

The available images are figures from the paper, not the full per-task result archive. The Quark link in [Dataset](#dataset) is for LensLib100K, separately from these results.

## Dataset

### LensLib100K

LensLib100K is the optical prescription library introduced in the paper. It supplies initial lens structures for retrieval and subsequent optimization.

**Download:** [Quark Drive (夸克云盘)](https://pan.quark.cn/s/50b50d1ee343) · **Google Drive: coming soon**.

After downloading, locate `lenses.pkl`, arrange the local files as follows, and set `LENS_LIBRARY`:

```text
datasets/
└── LensLib100K/
    └── lenses.pkl
```

```bash
export LENS_LIBRARY="$PWD/datasets/LensLib100K/lenses.pkl"
```

### LensArena

LensArena contains **120 design tasks**, including wide-angle and large-aperture cases.

**Download: TODO — the paper's benchmark task file will be added here.**

The repository currently includes [`test json`](test%20json), a **200-task development set**. This file is separate from the paper's 120-task LensArena benchmark. Each entry provides an `id`, a `query`, and optional numeric specifications in `target` or `constraints`; the benchmark runner reads `fov`, `fnum`, `effl`, and `rms_target` when supplied.

The benchmark input is a JSON array. A task with explicit targets has this format:

```json
[
  {
    "id": "example_001",
    "query": "FOV=35 F/2.8 EFFL=50 RMS<0.05",
    "target": {"fov": 35, "fnum": 2.8, "effl": 50, "rms_target": 0.05}
  }
]
```

The current runner does not score development-set fields such as `aper`, `fov_min`, `fov_max`, `fnum_min`, or `fnum_max`. Only 40 of the 200 development tasks explicitly supply `rms_target`; this set should be used for development checks rather than paper-level success-rate comparisons.

## Training and Evaluation

### Training / self-evolution

LensDesigner improves by accumulating skills from design trajectories, without model weight training. With LensLib, the planner, Gemini, and the OpticStudio bridge configured, run the complete automatic curriculum:

```bash
python train.py --episodes 10 --output runtime/self_evolve
```

[`train.py`](train.py) proposes tasks, runs the design agent, feeds outcomes back to the curriculum, and distills eligible trajectories into reusable skills. It saves `skills_before.json`, the evolving `learned_skills.json`, and a final `skills_after.json` for frozen inference comparisons. New runs start with empty learned skills; use `--initial-skills path/to/snapshot.json` to initialize from a saved library. Each run needs a new output directory.

To use the supplied illustrative tasks instead of automatic task generation:

```bash
python train.py --tasks examples/evolution_tasks.json --output runtime/self_evolve_fixed
```

Add `--dry-run` to inspect the setup without model or OpticStudio calls. See [the self-evolution guide](examples/SELF_EVOLUTION.md) for settings, outputs, failure handling, and before/after inference commands.

You can also run individual design tasks with online skill accumulation:

```bash
export LENS_REPRO_DATA_DIR="$PWD/runtime/self_evolve"

python eval.py design \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/self_evolve/task_01.json

python eval.py design \
    --query 'FOV=42 F/1.9 RMS<0.05' \
    --output runtime/self_evolve/task_02.json
```

Eligible trajectories are distilled and deduplicated into `learned_skills.json` under `LENS_REPRO_DATA_DIR`; subsequent sessions reuse this library. Tasks that do not pass the distillation filters may produce no new skill. These individual `eval.py design` commands use manually specified tasks; `train.py` connects the curriculum proposal helper in [`self_evolve.py`](self_evolve.py) to a multi-episode loop.

### Inference before and after self-evolution

Use [`inference.py`](inference.py) to explicitly load a **frozen learned-skill snapshot**. The launcher isolates each run, records the snapshot hash, and disables both skill distillation and best-RMS updates while retaining skill retrieval and reuse.

```bash
# Before: no accumulated learned skills (built-in optical rules remain active)
python inference.py \
    --skills examples/skills_before.json \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/inference_before

# After: use the snapshot created by your self-evolution runs
python inference.py \
    --skills runtime/self_evolve/learned_skills.json \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/inference_after
```

The second command requires that the saved skill file exists. To try the **two bundled example skills** instead, replace `--skills ...` with `--bundled-skills`; those examples are not the paper's full evolved library. Add `--dry-run` to prepare and inspect a snapshot without calling models or OpticStudio. Each output directory must be new.

For batch inference, replace `--query ...` with `--testset 'test json' --limit 1` (omit `--limit` for all tasks). Keep the query, model endpoints, LensLib, and retrieval configuration the same across comparisons. See [examples/README.md](examples/README.md) for setup, snapshot formats, and output files.

### Evaluation

First check the bridge, then run one development task:

```bash
python eval.py check-bridge
python eval.py benchmark \
    --testset 'test json' \
    --limit 1 \
    --output runtime/eval_one.jsonl
```

Evaluate the full development set by omitting `--limit`:

```bash
python eval.py benchmark \
    --testset 'test json' \
    --output runtime/eval_dev.jsonl
```

Once the LensArena task file is released, pass its path to `--testset` to evaluate the paper's benchmark. The runner saves one JSONL record per task and a directory of session artifacts. A `verified` status means Zemax measurements were obtained; inspect `passed` separately to determine whether the requested specifications were met.

The current verification checks explicitly supplied targets with relative tolerances of 2% for EFFL, 10% for working F-number, and 0.1% for full FOV. The worst RMS across the measured fields must be no larger than `rms_target` when specified. Inspect `zemax.checks` to see which targets were checked. Missing targets are not checked, and `verified` alone does not indicate a successful design. The benchmark command's exit status reports measurement completion, not whether every task passed.

Direct `eval.py design` and `eval.py benchmark` runs can update the skill library when distillation is enabled. Use `inference.py` for comparisons with fixed snapshots; report which snapshot and whether online self-evolution were used.

## Citations

If you find this work useful, please cite the arXiv version:

```bibtex
@misc{sun2026lensdesignerselfimprovingagentoptical,
      title={LensDesigner: A Self-Improving Agent for Optical Lens Design},
      author={Lei Sun and Haoran Liang and Dannong Xu and Yao Gao and Yuyu Geng and Jinjin Gu and Kaiwei Wang and Danda Pani Paudel and Luc Van Gool},
      year={2026},
      eprint={2609.30450},
      archivePrefix={arXiv},
      primaryClass={cs.CV},
      url={https://arxiv.org/abs/2609.30450},
}
```

## Contact

Should you have any questions, please feel free to contact [leo_sun@zju.edu.cn](mailto:leo_sun@zju.edu.cn).

## License and Acknowledgement

The [arXiv paper](https://arxiv.org/abs/2609.30450) is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The teaser and method figures above are reproduced from Figures 1 and 3 of that paper, respectively, by Lei Sun et al., without modification.

**Code license: TODO.** A project-level code license has not yet been added to this repository. Third-party material retains its own license; see [`_vendor/LICENSE`](_vendor/LICENSE) for the bundled MIT notice.

As described in the paper, LensLib100K construction builds on QGSO, and the self-evolving mechanism draws inspiration from Voyager. We thank the developers of [LangChain](https://github.com/langchain-ai/langchain), [FAISS](https://github.com/facebookresearch/faiss), [text2vec](https://github.com/shibing624/text2vec), and the other tools used in this work. Optical optimization and final verification use Ansys Zemax OpticStudio through ZOS-API; OpticStudio requires its own license.
