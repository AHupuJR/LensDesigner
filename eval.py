#!/usr/bin/env python3
"""Run the LensDesigner Zemax reproduction or check its local inputs."""

import argparse
import json
import os
from pathlib import Path
import uuid

import requests

from lensdesigner_config import numeric_targets
from zemax_protocol import assess, verified_metrics

HEADERS = {"ngrok-skip-browser-warning": "true"}


def bridge_request(method, route, *, payload=None, timeout=10):
    host = os.environ.get("ZEMAX_BRIDGE_URL", "http://127.0.0.1:5000").strip().rstrip("/")
    response = requests.request(method, host + route, json=payload, headers=HEADERS, timeout=timeout)
    response.raise_for_status()
    return response


def bridge_ready():
    if bridge_request("GET", "/status").json().get("zemax_ready") is not True:
        raise ValueError("Bridge did not confirm a ready OpticStudio session")


def retrieve(query):
    import agent_zemax as agent

    agent.VS, agent.ALL_LENSES = agent.load_rag()
    result = json.loads(agent.rank_by_rms.invoke(query))
    if not result.get("results"):
        raise ValueError(result.get("error", "No viable LensLib seed found"))
    return agent, result


def prepare_seed(query):
    agent, retrieval = retrieve(query)
    targets = numeric_targets(query)
    candidate = retrieval["results"][0]
    seed_id = candidate["id"]
    if "effl" in targets:
        alignment = agent.align_effl.invoke(f"lens_idx={seed_id}, target_effl={targets['effl']}")
        if not alignment.startswith("✓"):
            raise ValueError(alignment)
        print(alignment)
    local = agent._prepare_local_candidate(
        seed_id, fov=targets.get("fov", candidate["fov"]),
        fnum=targets.get("fnum", candidate["fnum"]),
    )
    return agent, candidate, targets, local


def smoke(query, output):
    bridge_ready()
    agent, candidate, targets, local = prepare_seed(query)
    seed_id = candidate["id"]
    seed = agent.ALL_LENSES[seed_id]
    loaded = bridge_request("POST", "/load_lens", payload={
        "surfaces": agent._sanitize_surfs(agent.lens_to_surfaces(seed)),
        "fov": targets.get("fov", candidate["fov"]),
        "fnum": targets.get("fnum", candidate["fnum"]),
        "stop_surface": seed.get("stop_surface"),
    }).json()
    if loaded.get("ok") is not True:
        raise ValueError(f"OpticStudio did not load LensLib seed {seed_id}")
    before = verified_metrics(bridge_request("GET", "/metrics").json())
    dls = bridge_request("POST", "/zemax_optimize", payload={
        "cycles": 5,
        "target_effl": targets.get("effl", before["effl"]),
        "target_fnum": targets.get("fnum", candidate["fnum"]),
        "rms_target": targets.get("rms_target"),
    }, timeout=180).json()
    final = verified_metrics(dls)
    response = bridge_request("POST", "/save_zmx", payload={"download": True})
    if not response.content or "attachment" not in response.headers.get("Content-Disposition", ""):
        raise ValueError("Bridge did not send a ZMX attachment")
    prescription = output.with_suffix(".zmx")
    prescription.write_bytes(response.content)
    return {"query": query, "seed": candidate, "targets": targets, "before": before,
            "local_preparation": local,
            "final": final, **assess(final, targets), "prescription": str(prescription)}


def design(query, directory, targets=None):
    import agent_zemax as agent

    directory.mkdir(parents=True)
    agent.ALL_LENSES = []
    agent._SESSION_DIR = directory
    agent.ZMX_EXPERIMENT_TAG = f"repro-{uuid.uuid4().hex[:12]}"
    answer = agent.run_agent(query, targets=targets)
    evidence = agent._SESSION_CTX.get("zemax_result")
    return {"query": query, "answer": answer,
            "status": "verified" if evidence else "no_zemax_measurement",
            "passed": evidence.get("passed") if evidence else False,
            "zemax": evidence}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check-bridge")
    for name in ("retrieve", "local", "smoke", "design"):
        command = commands.add_parser(name)
        command.add_argument("--query", required=True)
        command.add_argument("--output", type=Path, required=name != "retrieve")
    campaign = commands.add_parser("converge", help="Use the planner to refine the active Zemax prescription")
    campaign.add_argument("--output", type=Path, required=True)
    campaign.add_argument("--fov", type=float, required=True)
    campaign.add_argument("--fnum", type=float, required=True)
    campaign.add_argument("--effl", type=float, required=True)
    campaign.add_argument("--reference", type=Path, help="Prior report used to verify the active prescription")
    campaign.add_argument("--max-rounds", type=int, choices=range(1, 13), default=8)
    campaign.add_argument("--stall-rounds", type=int, choices=range(1, 5), default=3)
    campaign.add_argument("--min-gain-um", type=float, default=.1)
    campaign.add_argument("--field-slack-percent", type=float, default=10)
    edit = commands.add_parser("argon-edit", help="Apply model-proposed optical surface edits")
    edit.add_argument("--input", type=Path, required=True, help="Prescription with surfaces and targets")
    edit.add_argument("--output", type=Path, required=True)
    edit.add_argument("--backend", choices=("local", "zemax"), default="local")
    edit.add_argument("--cycles", type=int, choices=(5, 10), default=5)
    joint = commands.add_parser("joint-optimize", help="Alternate measured Zemax sensitivity, model edits and DLS")
    joint.add_argument("--input", type=Path, required=True)
    joint.add_argument("--reference", type=Path, required=True, help="Verified prior DLS report beside after.zmx")
    joint.add_argument("--output", type=Path, required=True)
    joint.add_argument("--rounds", type=int, choices=range(1, 5), default=2)
    joint.add_argument("--cycles", type=int, choices=(5, 10), default=5)
    batch = commands.add_parser("benchmark")
    batch.add_argument("--testset", type=Path, required=True)
    batch.add_argument("--limit", type=int)
    batch.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == "check-bridge":
            bridge_ready()
            print("OpticStudio is ready")
            return 0
        if args.output:
            args.output = args.output.resolve()
            args.output.parent.mkdir(parents=True, exist_ok=True)
        if args.command == "joint-optimize":
            from openai import OpenAIError
            from zemax_joint import run_joint

            bridge_ready()
            prescription = json.loads(args.input.read_text(encoding="utf-8"))
            try:
                result = run_joint(bridge_request, prescription, args.output, args.reference,
                                   rounds=args.rounds, cycles=args.cycles)
            except OpenAIError as error:
                raise ValueError(f"Model request failed ({type(error).__name__})") from None
            print(f"Best Zemax RMS {result['best']['worst_rms_mm'] * 1000:.2f} um "
                  f"(round {result['best_round']}); {args.output / 'report.json'}")
            return 0
        if args.command == "argon-edit":
            from argon_optics import compare_in_zemax, refine_with_model
            from openai import OpenAIError

            prescription = json.loads(args.input.read_text(encoding="utf-8"))
            targets = {name: float(prescription["targets"][name]) for name in ("fov", "fnum", "effl")}
            lens = {**prescription, "fov": targets["fov"], "fnum": targets["fnum"]}
            if args.backend == "zemax":
                bridge_ready()
            args.output.mkdir()
            try:
                candidate, report = refine_with_model(lens)
            except OpenAIError as error:
                raise ValueError(f"Model request failed ({type(error).__name__})") from None
            saved = {**prescription, "surfaces": candidate["surfaces"],
                     "offline_reference": report["after"]}
            (args.output / "candidate.json").write_text(
                json.dumps(saved, indent=2, allow_nan=False) + "\n", encoding="utf-8",
            )
            path = args.output / "report.json"
            path.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
            if args.backend == "zemax" and report["accepted"]:
                report["zemax"] = compare_in_zemax(
                    bridge_request, lens, candidate, args.output, targets, cycles=args.cycles,
                )
                path.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
            print(f"Argon candidate accepted locally: {report['accepted']}; report: {path}")
            return 0
        if args.command == "converge":
            from zemax_campaign import converge
            import math

            limits = (args.fov, args.fnum, args.effl, args.min_gain_um, args.field_slack_percent)
            if not all(math.isfinite(value) and value > 0 for value in limits):
                raise ValueError("Targets and convergence limits must be finite and positive")
            reference = None
            if args.reference:
                data = json.loads(args.reference.read_text(encoding="utf-8"))
                reference = data.get("after_dls") or data.get("after") or data.get("best")
                if reference is None:
                    raise ValueError("Reference report has no verified endpoint")
            report = converge(
                bridge_request, args.output, {"fov": args.fov, "fnum": args.fnum, "effl": args.effl},
                max_rounds=args.max_rounds, stall_rounds=args.stall_rounds,
                min_gain_mm=args.min_gain_um / 1000, field_slack=args.field_slack_percent / 100,
                reference=reference,
            )
            print(f"Stopped: {report['stop_reason']}; best round {report['best_round']}; "
                  f"worst RMS {report['best']['worst_rms_mm'] * 1000:.2f} um")
            return 2 if report["stop_reason"] in ("planner_failed", "bridge_or_measurement_failed") else 0
        if args.command == "retrieve":
            _, result = retrieve(args.query)
        elif args.command == "local":
            agent, candidate, targets, local = prepare_seed(args.query)
            seed = agent.ALL_LENSES[candidate["id"]]
            result = {"query": args.query, "seed": candidate, "targets": targets,
                      "local_preparation": local,
                      "surfaces": agent._sanitize_surfs(agent.lens_to_surfaces(seed))}
        elif args.command == "smoke":
            result = smoke(args.query, args.output)
        elif args.command == "design":
            bridge_ready()
            result = design(args.query, args.output.with_suffix(""))
        else:
            bridge_ready()
            if args.limit is not None and args.limit < 1:
                raise ValueError("--limit must be positive")
            cases = json.loads(args.testset.read_text(encoding="utf-8"))
            directory = args.output.with_suffix("")
            directory.mkdir()
            result = []
            with args.output.open("x", encoding="utf-8") as report:
                for index, case in enumerate(cases[:args.limit]):
                    supplied = case.get("target") or case.get("constraints") or {}
                    targets = {
                        name: float(supplied[name])
                        for name in ("fov", "fnum", "effl", "rms_target")
                        if supplied.get(name) is not None
                    }
                    row = design(case["query"], directory / f"{index:04d}", targets)
                    row["id"] = case["id"]
                    report.write(json.dumps(row, ensure_ascii=False) + "\n")
                    report.flush()
                    result.append(row)
            print(f"{sum(row['status'] == 'verified' for row in result)}/{len(result)} cases verified by Zemax")
            return 0 if result and all(row["status"] == "verified" for row in result) else 2
        formatted = json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False)
        if args.output:
            args.output.write_text(formatted + "\n", encoding="utf-8")
        print(formatted)
        return 2 if result.get("status") == "no_zemax_measurement" else 0
    except requests.RequestException as exc:
        status = exc.response.status_code if exc.response is not None else type(exc).__name__
        parser.exit(2, f"{args.command}: bridge request failed ({status})\n")
    except (KeyError, OSError, TypeError, ValueError, RuntimeError) as exc:
        parser.exit(2, f"{args.command}: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())
