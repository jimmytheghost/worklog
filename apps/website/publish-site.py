#!/usr/bin/env python3
"""Publish the Worklog frontend with its own private GitHub rollback."""

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys


HERE = Path(__file__).resolve().parent
TOOLS_DIRECTORY = Path("JimmyWeber.com_5.3-rebuild/scripts")
SIBLING_TOOLS = HERE.parents[2] / TOOLS_DIRECTORY
TOOLS = SIBLING_TOOLS if SIBLING_TOOLS.is_dir() else Path.home() / "Dropbox/_Personal Projects" / TOOLS_DIRECTORY
FILES = (
    "dashboard-panel.css", "projects.js", "projects.css", "project-names.js", "heatmap.js", "heatmap.css", "overview.js", "overview-series.js", "overview.css", "roboto-mono-latin.woff2", "roboto-mono-license.html", "feed-refresh.js", "account-tokens.js", "ai-view.js", "ai-view.css", "device-view.js", "device-view.css", "scope.js", "comparison.js", "work-history.js", "work-history.css", "gta-story.js", "gta-story.css", "gta-report.js", "gta-report.css", "sunset.svg", "usage-remaining.js", "activity.js", "week-recap.js", "date-ranges.js",
    "today-range.js", "github-history.js", "heatmap-metrics.js", "metric-explorer.js",
    "metric-series.js", "metric-explorer.css", "styles.css", "jimmyweber-skull.svg", "preview.png",
    "index.html",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "publish", "rollback"))
    parser.add_argument("--tools", type=Path, default=Path(os.environ.get("JIMMYWEBER_DEPLOY_TOOLS", TOOLS)))
    parser.add_argument("--plan", type=Path, help="The reviewed JSON from prepare")
    args = parser.parse_args()
    publisher = args.tools / "deploy-hosted-app.py"
    if args.action == "rollback":
        subprocess.run([sys.executable, str(publisher), "rollback", "worklog"], check=True)
        return
    spec = importlib.util.spec_from_file_location("hosted_app_deploy", publisher)
    sys.path.insert(0, str(args.tools))
    deploy = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(deploy)
    if args.action == "publish":
        if args.plan is None:
            parser.error("Publish requires the reviewed --plan from prepare")
        plan = json.loads(args.plan.read_text())
        if plan["app"] != "worklog":
            parser.error("Expected a Worklog release plan")
        result = deploy.publish(plan)
    else:
        build = HERE / "dist"
        sources = [f"html/worklog/{name}={build / name}" for name in FILES]
        checks = [{"path": "/worklog/", "contains": "<title>Worklog | Jimmy Weber</title>"}]
        for name in FILES[:-1]:
            digest = hashlib.sha256((build / name).read_bytes()).hexdigest()
            checks.append({"path": f"/worklog/{name}?v={digest[:16]}", "sha256": digest})
        result = deploy.prepare("worklog", sources, checks)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
