"""Vercel Schedules Python module entrypoint for periodic Fog Mode risk evaluation."""

from __future__ import annotations

import sys
from pathlib import Path

from vercel.schedules import ScheduleMetadata, schedule

SRC_DIR = Path(__file__).resolve().parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from service import evaluate_all_trips  # noqa: E402
from storage import get_store  # noqa: E402


@schedule(cron="*/15 * * * *", name="evaluate-connections")
def evaluate_connections(metadata: ScheduleMetadata) -> None:
    """Re-evaluate all active trips on schedule and emit deduplicated escalation alerts."""
    store = get_store()
    result = evaluate_all_trips(
        store=store,
        execution_id=metadata.execution_id,
        scheduled_at=metadata.scheduled_at,
    )
    print(f"[FogMode Schedule {metadata.name}] {result}")
